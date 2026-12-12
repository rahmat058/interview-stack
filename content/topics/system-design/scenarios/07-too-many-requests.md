---
title: Too many requests
summary: Enforce rate limits at the edge with a shared atomic counter, key them by identity and route rather than IP, return actionable 429 responses, and keep a bounded fallback so a limiter outage does not become an origin outage.
difficulty: intermediate
topic: too-many-requests
catalogTracks: [backend-system-design]
tags: [scenario, rate-limiting, redis, gateway, 429, abuse, token-bucket, backpressure]
objectives:
  - Place rate limits before the work they protect, at the right identity
  - Use an atomic shared counter so every node enforces the same limit
  - Return 429 with Retry-After and limit headers that clients can act on
  - Choose limits per key and per route without breaking legitimate clients
---

## Overview

`api.shop.example.com/v1` is a partner API: 120 business integrations, about 900 requests per second at baseline, 5% of it on `GET /v1/orders?updated_since=`. That endpoint runs three queries — a range scan over `orders`, a join to `order_items`, and a count — at roughly 18 ms of database time per call. With a 60-connection pool, that is a hard ceiling near 1,100 requests per second for this route alone.

At 02:14 one partner shipped a client that retried every 200 ms with no backoff and no jitter. Three attempts per logical request turned an intended 1,350 requests per second into 5,000 observed requests per second, all on the expensive route. The only limit in place was Nginx `limit_req` at 20 r/s per IP — and the partner egressed through 12 addresses, each comfortably under 20. The pool saturated in 40 seconds. From 02:15 to 02:41, p99 for every partner on the platform was over 14 seconds, and 22 unrelated integrations broke their own retry budgets and joined the storm.

The recovery was not a bigger pool. It was a limit keyed on the authenticated partner and the route, enforced atomically in one shared store, answered with a correct `429` and `Retry-After` so well-behaved clients could back off, and a documented policy for what happens when the limiter itself is unavailable.

## Symptom

- One API key, IP, or endpoint dominates traffic while the rest of the platform is quiet.
- The database or a downstream provider is saturated, and the top offender is not a "user" but a single integration.
- p99 rises for innocent tenants before any 5xx appears; then everything fails at once.
- 429 counts are zero during the incident, because nothing was limiting.
- Error rate and request rate rise together: retries are multiplying load rather than recovering from it.
- Limit headers, if present, contradict the observed behavior — for example `X-RateLimit-Remaining` stuck at a healthy value while the origin dies.

## Diagnose first

Identify *who* is sending, *what* they are calling, and *why* the volume is higher than the logical request count.

```mermaid title="Two-tier limiting for the partner API"
flowchart TD
  P[Partner client retrying every 200 ms] --> N[Nginx edge per IP at 20 rps]
  N -->|12 IPs each under the IP limit| G[API key bucket in Redis]
  N -->|over the IP limit| R429[429 with Retry-After]
  G -->|tokens available| C{Route cost}
  G -->|bucket empty| R429
  C -->|read costs 1 token| R[Read replica pool]
  C -->|export costs 10 tokens| W[Export worker queue]
  G -.->|Redis timeout or error| F[Local per node bucket]
  F -->|fail open for reads| R
  F -->|fail closed for exports| R503[503 with Retry-After]
```

Evidence to collect:

- Top N keys by request count, split by API key, IP, route, and response status.
- Retry signature: identical query strings repeated within a few hundred milliseconds, correlated `User-Agent`, or a burst of `If-None-Match`/`updated_since` calls with the same cursor.
- Per-node request counts. If they differ from the fleet total by the number of nodes, the limiter is in-process.
- Pool saturation and query time for the hot endpoint, to convert request rate into "how far over capacity".
- The current limit configuration, plus where it is enforced (edge, gateway, application) and by which key.
- Legitimate client behavior: what a healthy integration does per minute, so a new limit does not throttle the 119 good integrations.

Rate limits are capacity math, not vibes. In the incident, the endpoint's cost was 18 ms of database time and the pool held 60 connections, so ~1,100 requests per second was the ceiling: `60 / 0.018 ≈ 3333` query-seconds, and 3 queries per request. A limit of 100 r/s per partner and 10 r/s on the export route would have kept the platform inside capacity with 119 partners active.

## What rate limiting does — and what it does not do

Rate limiting is admission control. It decides whether a request may consume work *now*, before that work becomes expensive.

| Rate limiting does | Why it belongs at the front |
| --- | --- |
| Caps requests per key per window | Stops one client from consuming shared capacity |
| Distinguishes routes and costs | An export is not the same work as a read |
| Absorbs bursts with a token bucket | Normal clients can spike briefly without failing |
| Returns actionable 429 responses | Well-behaved clients back off instead of retrying harder |
| Protects the database and paid downstreams | Failures stay at the edge instead of cascading |
| Produces per-key usage telemetry | The input to plan limits and detect abuse |
| Enables fair use across tenants | One noisy tenant cannot starve the rest |

| Rate limiting does not do by itself | Use instead |
| --- | --- |
| Authenticate or authorize a caller | Token verification and permission checks before the limiter |
| Stop a volumetric or DDoS attack | A scrubbing provider, CDN, and network-level controls |
| Identify abuse by a legitimate credential | Anomaly detection, per-route budgets, and account review |
| Make a slow endpoint fast | Query and index work; rate limiting only caps the damage rate |
| Provide exactly-once delivery for retried writes | Idempotency keys stored with the side effect |
| Guarantee fairness between heavy and light requests | Cost-weighted limits, concurrency limits, and queues |
| Replace capacity planning | Headroom, autoscaling, and load tests |
| Survive its own dependency failing | A bounded local fallback and a documented failure policy |

> [!INFO]
> Rate and concurrency are different controls. A rate limit allows 100 requests per second even if each takes 2 seconds, so 200 requests can be in flight at once. A concurrency limit caps how much work is in flight, which is what actually protects a small database pool. Production systems usually need both: a token bucket per key, plus a semaphore or `limit_conn` per route.

## How it works

### The four common algorithms

| Algorithm | Behavior | Trade-off |
| --- | --- | --- |
| Fixed window | `INCR` a counter per minute bucket | One-line implementation, allows a 2x burst at the boundary |
| Sliding window log | Store each request timestamp, count the last N ms | Exact, but memory grows with request rate |
| Sliding window counter | Weight the previous window by overlap | Close to exact, O(1) memory, small approximation |
| Token bucket | Refill at a steady rate, spend per request, cap at capacity | Allows bursts, smooths sustained rate, needs two fields |
| Leaky bucket as a queue | Drain at a fixed rate | Smooth output, adds latency |

Token bucket is the usual choice for APIs because it expresses both intent and reality: capacity is the burst you tolerate, refill is the sustained rate you allow. It also makes route cost natural — an export spends 10 tokens, a read spends 1.

### Atomicity is the whole point

A limiter implemented as `GET`, compare in application code, then `SET` is wrong under concurrency. Two nodes read 9 remaining tokens, both allow the request, and the counter never goes below 8. Writes are lost in exactly the situation the limiter exists to handle.

The check-and-decrement must be one atomic operation. In Redis that means a single Lua script — Redis executes scripts atomically on the shard, so no other client interleaves — or `INCR` plus `EXPIRE` in a pipeline where the counter is the authority and the TTL is set on first increment.

```mermaid title="Atomic check and decrement in one round trip"
sequenceDiagram
  participant A as API node 1
  participant B as API node 2
  participant R as Redis shard
  A->>R: EVAL script with key partner:42:orders
  R->>R: Read tokens and updated, refill, decrement
  R-->>A: allowed 1 and 87 tokens
  B->>R: EVAL script with the same key
  R->>R: Read, refill, decrement
  R-->>B: allowed 1 and 86 tokens
  Note over R: No interleaving between read and write
```

### Where the limit lives

- **Edge (Nginx, CDN, gateway):** cheapest rejection, protects everything behind it, but per-IP only in open-source Nginx and per node in its shared memory zone.
- **Gateway or application after authentication:** can key by tenant or API key, apply per-route cost, and read plan limits from the database.
- **Both:** a coarse per-IP limit to blunt floods, and an authenticated per-key limit for fairness.

The incident had the first layer only. A per-IP limit alone cannot distinguish 12 addresses belonging to one tenant from 12 unrelated customers.

### What a correct 429 looks like

- Status `429 Too Many Requests`.
- `Retry-After` in seconds, computed from the refill rate: `ceil((cost - tokens) / refillPerSecond)`.
- `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` so clients can self-pace before they are blocked.
- A small JSON body with a stable error code, not a stack trace.
- For queue-full or overloaded states, prefer `503` with `Retry-After` — the request was not rejected for rate, the service cannot take it at all.

## Fix

Start from the naive limiter to see why it fails, then use the atomic shared limiter, then decide what happens when Redis is unreachable.

```ts tab="Naive" group="limiter" groupTitle="One limiter, three levels of correctness"
// Broken: the counter lives in one process.
// Three API nodes means the effective limit is three times the configured one,
// and the map grows forever because nothing expires.
const counts = new Map<string, number>();

export function allow(key: string, limit = 100, windowMs = 60_000) {
  const used = counts.get(key) ?? 0;
  if (used >= limit) return false;
  counts.set(key, used + 1);
  return true;
}
```

```lua tab="Redis Lua" group="limiter"
-- KEYS[1] key, ARGV[1] capacity, ARGV[2] refill per second, ARGV[3] now ms, ARGV[4] cost
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])

local data = redis.call("HMGET", KEYS[1], "tokens", "updated")
local tokens = tonumber(data[1])
local updated = tonumber(data[2])
if tokens == nil then tokens = capacity; updated = now end

tokens = math.min(capacity, tokens + math.max(0, now - updated) / 1000 * refill)
local allowed = tokens >= cost
if allowed then tokens = tokens - cost end

redis.call("HMSET", KEYS[1], "tokens", tokens, "updated", now)
redis.call("PEXPIRE", KEYS[1], math.ceil(capacity / refill * 1000))
return { allowed and 1 or 0, math.floor(tokens) }
```

```ts tab="Local fallback" group="limiter"
// Used only when Redis is slow or unreachable: bounded, approximate,
// and per node. The point is to stay up and stay bounded, not to be exact.
type Bucket = { tokens: number; updatedAt: number };

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;

export function allowLocally(
  key: string,
  capacity = 100,
  refillPerSecond = 100
): boolean {
  const now = Date.now();
  const bucket = buckets.get(key) ?? { tokens: capacity, updatedAt: now };
  const elapsedSeconds = Math.max(0, now - bucket.updatedAt) / 1000;

  bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSeconds * refillPerSecond);
  bucket.updatedAt = now;

  const allowed = bucket.tokens >= 1;
  if (allowed) bucket.tokens -= 1;

  // Bound the map so a flood of distinct keys cannot exhaust memory.
  if (!buckets.has(key) && buckets.size >= MAX_KEYS) {
    const oldest = buckets.keys().next().value;
    if (oldest !== undefined) buckets.delete(oldest);
  }
  buckets.set(key, bucket);

  return allowed;
}
```

The middleware is where the key choice, the cost, and the response headers come together. Both frameworks below do the same thing, and the third tab shows the wiring that decides what happens when Redis itself is the failing dependency.

```ts tab="Express" group="middleware" groupTitle="Enforcing the limit in both frameworks"
import type { NextFunction, Request, Response } from "express";

// Route cost in tokens. Exports are expensive, reads are not.
const COST_BY_ROUTE: Record<string, number> = {
  "GET /v1/orders": 1,
  "GET /v1/orders/export": 10,
};

export function rateLimit(limiter: RateLimiter) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Key by authenticated identity first; IP is only a fallback.
    const identity = req.apiKey ?? req.ip ?? "anonymous";
    const route = `${req.method} ${req.route?.path ?? req.path}`;
    const cost = COST_BY_ROUTE[route] ?? 1;
    const key = `rate:${identity}:${route}`;

    const decision = await limiter.check(key, cost);

    res.setHeader("X-RateLimit-Limit", decision.limit);
    res.setHeader("X-RateLimit-Remaining", decision.remaining);
    res.setHeader("X-RateLimit-Reset", decision.resetSeconds);

    if (!decision.allowed) {
      res.setHeader("Retry-After", decision.retryAfterSeconds);
      return res.status(429).json({ error: "rate_limited" });
    }

    next();
  };
}
```

```ts tab="NestJS" group="middleware"
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from "@nestjs/common";
import type { Request, Response } from "express";

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly limiter: RateLimiter) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const identity = request.apiKey ?? request.ip ?? "anonymous";
    const route = `${request.method} ${request.route?.path ?? request.path}`;
    const cost = route === "GET /v1/orders/export" ? 10 : 1;

    const decision = await this.limiter.check(`rate:${identity}:${route}`, cost);

    response.setHeader("X-RateLimit-Limit", decision.limit);
    response.setHeader("X-RateLimit-Remaining", decision.remaining);
    response.setHeader("X-RateLimit-Reset", decision.resetSeconds);

    if (!decision.allowed) {
      response.setHeader("Retry-After", decision.retryAfterSeconds);
      // 429 with the same body shape as the Express middleware.
      throw new HttpException({ error: "rate_limited" }, HttpStatus.TOO_MANY_REQUESTS);
    }

    return true;
  }
}
```

```ts tab="Limiter wiring" group="middleware"
import Redis from "ioredis";

const redis = new Redis(process.env.REDIS_URL!, {
  connectTimeout: 50,
  commandTimeout: 50,
  maxRetriesPerRequest: 1,
});

export async function check(key: string, cost = 1) {
  try {
    const [allowed, tokens] = (await redis.eval(
      RATE_LIMIT_SCRIPT,
      1,
      key,
      100, // capacity: burst of 100
      100, // refill per second: sustained 100
      Date.now(),
      cost
    )) as [number, number];

    return {
      allowed: allowed === 1,
      limit: 100,
      remaining: tokens,
      resetSeconds: 1,
      retryAfterSeconds: allowed === 1 ? 0 : Math.max(1, Math.ceil(cost / 100)),
    };
  } catch {
    // Redis is a shared dependency; when it is unavailable, fall back to a
    // bounded per-node bucket. Cheap reads fail open, expensive routes do not.
    const allowed = allowLocally(key, 100, 100);
    return {
      allowed,
      limit: 100,
      remaining: 0,
      resetSeconds: 1,
      retryAfterSeconds: allowed ? 0 : 1,
    };
  }
}
```

> [!WARNING]
> A limiter that fails closed on every route turns a Redis blip into a full outage; a limiter that fails open on every route turns a Redis blip into an unprotected origin. Pick per route: fail open for cheap reads and fail closed for exports, writes, and anything that spends money. Write the policy down, because during the incident nobody will invent it.

## Production notes

- Key on identity, not address. `req.apiKey ?? req.ip` with a trusted-proxy configuration, and remember that a shared NAT means one IP can be a hundred customers.
- Never limit `/health/*`, metrics, or internal service traffic with the same bucket as public traffic; a probe that burns a tenant's tokens removes the node from the balancer.
- Keep limits in configuration or the database, versioned with the code, so a hotfix does not require a redeploy.
- Set the Redis client timeout short (tens of milliseconds) and cap retries. A limiter that queues for 2 seconds protects nothing and adds 2 seconds of latency.
- Give Redis its own connection pool or client instance for limiting. Sharing with cache traffic means a cache flush or a big `HGETALL` also delays limit checks.
- Prefer `PEXPIRE` computed from capacity and refill so idle keys clean themselves up; a limiter that leaks keys becomes a memory incident.
- Log the decision, not just the rejection: key hash, route, cost, allowed, remaining, and decision latency. Hash or truncate the key so logs are not a credential store.
- Publish the limit in documentation and headers before enabling it. Silent limits generate support tickets and client-side retry loops.
- Roll out new limits in observe-only mode for a week, then enforce. Almost every limit set by guesswork breaks one legitimate heavy integration.
- Coordinate with clients: exponential backoff with jitter, honoring `Retry-After`, and an idempotency key for retried writes.

## Bottlenecks

- **Limiter round trips.** One extra network hop per request. At 5k rps a 1 ms limiter adds real CPU to the API tier; keep it to a single atomic call.
- **A hot Redis shard.** Per-key limits concentrate on one slot per key, so a single whale tenant's bucket becomes one hot shard.
- **Script complexity.** Long Lua scripts block the shard's event loop. Keep the token bucket to a handful of commands.
- **Limiter inside the database.** Counting requests in the same database that is overloaded makes the outage worse.
- **Log and metrics volume.** One log line per rejected request at 5k rps can swamp the logging pipeline.
- **NAT aggregation.** Per-IP limits punish shared egress; per-key limits need authentication to run first, which means auth becomes the hot path.
- **Retry storms.** A limiter without `Retry-After` invites clients to retry immediately, which raises request rate while the allowed rate stays flat.

## Prevention

- Add client-side backoff with jitter, and honor `Retry-After` in every SDK you publish.
- Alert on 429 rate, on limiter decision latency, and on the top five offenders by key.
- Alert on "origin capacity consumed by one key" rather than only on total traffic.
- Review limits at every product launch, pricing change, and new integration onboarding.
- Load-test the limiter itself at peak rate plus a 50% margin, including the Redis-unavailable path.
- Use a WAF or bot management for patterns that per-key limits cannot express, such as credential stuffing or scraping across many keys.
- Keep a manual override to raise or block one key during an incident, and audit its use.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Edge limiter | Cheapest rejection, protects everything behind it | Per-IP granularity, no identity |
| Application limiter after auth | Per-key, per-route, cost-aware | Later in the path, costs application capacity |
| Redis counter | Shared and atomic across nodes | One more dependency on the request path |
| Local fallback | Survives a Redis outage | Approximate limits, per-node drift |
| Token bucket | Bursts allowed, sustained rate capped | Two fields to store, refill math to get right |
| Fixed window | Trivial to implement | 2x burst at the window boundary |
| Strict limits | Strong protection | False positives and support load |
| Generous limits | Fewer false positives | Less protection exactly where you need it |
| Fail closed | Never unprotected | Redis blip becomes an outage |
| Fail open | Never an outage from the limiter | Abuse window during a Redis blip |

## Common mistakes

- Enforcing the limit in process memory and multiplying the effective limit by the node count.
- Reading the counter, comparing in application code, then writing it back — a race that loses writes under load.
- Limiting by IP behind a proxy without a trusted `real_ip` configuration, so every client shares one bucket.
- Limiting by IP only, which fails against a tenant with a large egress range.
- Returning `429` without `Retry-After`, so clients retry immediately and amplify the storm.
- Counting only successful requests, so a client that fails every call is never limited.
- Giving every route the same cost, so a 2-second export costs the same as a 5 ms read.
- Leaving the map of counters unbounded and discovering it during an incident as a memory leak.
- Setting the limiter timeout to the client default of several seconds, adding latency to every request.
- Failing closed on health checks and removing the whole fleet from the balancer.
- Shipping limits without telling clients, then treating the support tickets as a bug in the limiter.
- Treating a rate limit as protection for a pool whose real constraint is concurrency.

## Metrics to watch

- 429 rate by key, route, and status, plus the ratio of allowed to blocked requests.
- Limiter decision latency p50/p95/p99, and limiter errors or timeouts per minute.
- Distribution of `X-RateLimit-Remaining` at request time; healthy traffic rarely sits near zero.
- Top offenders by key with their share of total origin capacity.
- Origin request rate and database pool saturation, split by key.
- Retry rate inferred from repeated identical requests within a short window.
- Count of clients receiving `Retry-After` and whether subsequent traffic drops.
- Redis limiter key count, memory, evictions, and hot shard CPU.
- Behaviour during a Redis failover: fallback activation count and allowed rate drift per node.

## Key takeaways

- Enforce limits before the expensive work, ideally at the edge for floods and after authentication for fairness.
- Key on identity and route, with a cost per route; an IP is a fallback, not a policy.
- The check and decrement must be atomic — one Lua script, or `INCR` as the authority.
- Return `429` with `Retry-After` and limit headers; a rejection without guidance becomes a retry storm.
- Rate limiting caps how fast damage happens, not how much work each request costs; pair it with concurrency limits.
- Decide explicitly what happens when the limiter is unavailable, and make that decision per route.

## Next

Read [Read-heavy database](/topics/read-heavy-db) when reads, not abuse, dominate the load, then [Redis in production](/topics/redis) for the atomic counter and its failure modes. For the algorithm in depth, continue with [Distributed rate limiter](/topics/design-a-distributed-rate-limiter).
