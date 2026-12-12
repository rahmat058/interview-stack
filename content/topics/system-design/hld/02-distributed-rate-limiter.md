---
title: Design a distributed rate limiter
summary: Algorithm trade-offs, an atomic Redis token bucket, Express middleware and a NestJS guard, regional quota sharing, fail-open versus fail-closed, and PostgreSQL plus MongoDB policy and audit models.
difficulty: advanced
topic: design-a-distributed-rate-limiter
catalogTracks: [backend-system-design]
tags: [system-design, hld, rate-limiting, redis, lua, postgresql, mongodb, express, nestjs]
objectives:
  - Compare fixed window, sliding window, token bucket, and leaky bucket
  - Implement an atomic distributed token bucket with Redis and Lua
  - Decide between fail-open and fail-closed behavior per route
  - Persist policies and audit events in PostgreSQL and MongoDB
  - Recognize hot-key, clock-skew, and key-eviction failure modes
  - Instrument decisions so a limiter incident is diagnosable from metrics alone
---

## Overview

A distributed rate limiter decides whether a request is allowed, given a key such as a user, API key, IP address, or route. Each decision must be fast, atomic, and consistent enough that many API nodes sharing one quota cannot collectively exceed it.

The hard parts are not the counter. They are quota sharing across regions, clock and network failures, hot keys, and choosing whether to reject traffic or admit it when the limiter itself is unhealthy.

The production scenario in this lesson is the public API of a payments platform at `api.pay.example.com`. Roughly 40 gateway instances across three regions call the limiter for every request. Normal traffic is 30,000 decisions per second; a partner integration with a runaway retry loop once produced 400,000 decisions per second for eleven minutes against a single API key. The limiter must return a decision in under 5 ms at p99, share one quota across every gateway and region, and never become the reason the payment API is down.

The interview version of that incident is the design question: how do you keep one abusive key from taking out one Redis shard, and what do you return when Redis itself is unreachable?

## What a distributed rate limiter does — and what it does not do

A limiter is a shared, fast accounting service with a policy attached. It answers one question per request: does this key still have budget on this route, and if not, when does it get more?

| A rate limiter does | Why it matters in production |
| --- | --- |
| Enforce a per-key budget over a time window | Stops one caller from consuming the capacity of everyone else |
| Share that budget across stateless API nodes | Ten pods with a local counter allow ten times the limit |
| Return `429` with `Retry-After` and budget headers | Well-behaved clients back off instead of retrying blindly |
| Allow controlled bursts | Interactive traffic is bursty; a strict per-second cap rejects legitimate work |
| Read policy from durable storage | Operators change limits without a deploy |
| Record decisions for audit | You can prove why a partner was throttled |
| Protect a specific downstream dependency | Shed load before the database, not after |

| A rate limiter does not do by itself | Use instead |
| --- | --- |
| Prove who the caller is | Authentication and API keys; an unauthenticated key is spoofable |
| Replace input validation or authorization | Schema validation and per-route authorization |
| Stop a distributed denial of service | Edge scrubbing, CDN, and infrastructure-level filtering |
| Enforce billing or plan entitlements | Billing service plus durable usage records |
| Guarantee exact counts under failure | A database ledger, or accept approximation during degradation |
| Shape long-running queue drain | A leaky bucket or queue with worker concurrency limits |
| Survive a Redis data loss without overshoot | Durable counters or a deliberate fail-closed policy |
| Protect every dependency with one limit | Per-route policy, because each dependency has its own capacity |

> [!INFO]
> A limiter is a load-shedding tool, not a security boundary. If an attacker can mint a new key per request, a per-key limit is free to bypass. Pair per-key limits with a per-IP edge limit and authentication, and keep the two in different layers so one failure does not disable both.

## Functional requirements

- Enforce limits per API key and per route.
- Support multiple windows, such as 100 requests per minute and 10,000 per day.
- Return standard rate-limit headers and a `429` response with `Retry-After`.
- Allow operators to change policies without redeploying.
- Record enough events to explain why a request was rejected.

## Non-functional targets

| Property | Target | Consequence |
| --- | --- | --- |
| Decision latency | p99 < 5 ms | Keep the counter in memory, not in a relational database |
| Accuracy | No more than a small overshoot | Use atomic operations, not read-modify-write races |
| Availability | Limiter failure must not take down the API | Choose fail-open for most read APIs, fail-closed for payments |
| Scale | 100k decisions/s at peak | Shard keys across a Redis cluster |

## Algorithm choices

| Algorithm | How it works | Strength | Weakness |
| --- | --- | --- | --- |
| Fixed window | Count per fixed interval | Tiny state, trivial | Burst at window edges |
| Sliding log | Store timestamps per key | Exact | Memory grows with request volume |
| Sliding window counter | Weighted current and previous window | Smooth and cheap | Approximate |
| Token bucket | Refill tokens at a steady rate | Allows controlled bursts | Needs atomic refill |
| Leaky bucket | Queue drains at a fixed rate | Smooth output | Adds queueing latency |

A good default is **token bucket** for public APIs because it allows short bursts while enforcing a long-term average. Use sliding-window counters when you need a strict count per interval and can accept approximation.

The fixed-window boundary problem is worth stating numerically, because it is the most common wrong answer in interviews. With a 100-per-minute limit, a client can send 100 requests at `12:00:59` and 100 more at `12:01:00`: 200 requests in one second, with nobody exceeding the configured limit.

```mermaid title="Choose a limiter algorithm"
flowchart TD
  Start[Need a limit] --> Burst{Allow bursts}
  Burst -->|yes| TB[Token bucket]
  Burst -->|no| Smooth[Leaky bucket or sliding window]
  TB --> Shared{Shared across nodes}
  Smooth --> Shared
  Shared -->|yes| Redis[Atomic Redis store]
  Shared -->|no| Local[Local in-process store]
```

## How it works

A decision is a short pipeline, and every stage must be cheap because it runs on the request path:

1. **Derive the key.** `scope + identity + route`, for example `key:apikey_9f2:POST /v1/orders`. The key must be stable across nodes and bounded in cardinality.
2. **Resolve the policy.** Look up `{ capacity, refillPerSecond, windowSeconds }` from a local cache keyed by route and plan. Refresh on a version bump or a short TTL.
3. **Execute the counter atomically.** One Lua script reads the bucket, refills it by elapsed time, subtracts the requested tokens, writes it back, and returns the decision plus the remaining budget.
4. **Attach headers and audit.** `X-RateLimit-*` and `Retry-After` come from the same atomic result, so a client never sees a budget that disagrees with the decision.
5. **Record the event asynchronously.** A denial is a fact worth keeping; a Kafka or queue publish must never delay the `429`.

Token bucket math, with `capacity` the burst size and `refill` the steady rate:

```
elapsed_ms = max(0, now - updated_at)
tokens     = min(capacity, tokens + elapsed_ms / 1000 * refill)
allowed    = tokens >= requested
tokens     = tokens - requested   (only when allowed)
```

The crucial detail is that `now`, `tokens`, and `updated_at` are read and written inside one script execution. Two gateway nodes evaluating the same key are serialized on the Redis shard, so the budget cannot be double-spent.

## Architecture

```mermaid title="Distributed limiter architecture"
flowchart TD
  Client[Clients] --> Gateway[API gateway]
  Gateway --> Limiter[Rate limiter service]
  Limiter --> Redis[(Redis cluster)]
  Limiter --> Policy[(PostgreSQL policies)]
  Limiter --> Audit[Audit queue]
  Audit --> Events[(Event store)]
  Gateway --> API[Application services]
```

The gateway calls the limiter before routing. The limiter reads a policy, executes an atomic Redis script, and returns an allow/deny decision. Policy changes are cached locally and refreshed through a versioned watch or short TTL. Audit events go to a queue; they must never block the decision.

The limiter is usually a library inside the gateway rather than a network hop. A separate limiter service adds a round trip and a new failure domain to every request; only pay that cost when multiple languages or teams need one implementation.

## Request flow

```mermaid title="One rate-limited request"
sequenceDiagram
  participant C as Client
  participant G as Gateway
  participant L as Limiter
  participant R as Redis
  participant A as API
  C->>G: POST /v1/orders
  G->>L: check key user:42 route orders
  L->>L: load cached policy
  L->>R: EVAL token_bucket.lua
  R-->>L: allowed and remaining
  alt allowed
    L-->>G: allow with headers
    G->>A: forward request
    A-->>C: 200 OK
  else denied
    L-->>G: deny with retryAfter
    G-->>C: 429 Too Many Requests
  end
```

## API and response contract

```http title="Rate-limit response headers"
HTTP/1.1 429 Too Many Requests
Retry-After: 12
X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1735689600
Content-Type: application/json

{ "error": "rate_limited", "retryAfterSeconds": 12 }
```

Policies can be represented as `{ keyType, route, capacity, refillPerSecond, windowSeconds }`. Returning `Remaining` is useful for clients; make sure it comes from the same atomic operation as the decision.

`Retry-After` is part of the contract, not a nicety. Without it, a well-written client falls back to immediate retries, which is exactly the traffic shape the limiter is trying to remove. Compute it from the refill rate: `ceil((requested - tokens) / refillPerSecond)`.

## The atomic counter

The counter must be read and written in one atomic step. A naïve `GET` then `SET` lets two nodes both observe an old token count and both allow a request.

```ts tab="Naive" group="bucket-script" groupTitle="Why the bucket must be refilled inside one script"
// Broken: the read, the decision, and the write are three round trips.
// Two gateway pods in the window between GET and SET both see the same
// token count and both admit the request, so the quota is double-spent.
async function naiveCheck(key: string, capacity: number, refill: number) {
  const raw = await redis.hGetAll(key);
  const tokens = Number(raw.tokens ?? capacity);
  const updated = Number(raw.updated_at ?? Date.now());

  const elapsed = Math.max(0, Date.now() - updated);
  const refilled = Math.min(capacity, tokens + (elapsed / 1000) * refill);
  if (refilled < 1) return false;

  await redis.hSet(key, { tokens: refilled - 1, updated_at: Date.now() });
  return true;
}
```

```lua tab="Token bucket Lua" group="bucket-script"
-- KEYS[1] = bucket key
-- ARGV[1] = capacity
-- ARGV[2] = refill tokens per second
-- ARGV[3] = now in milliseconds
-- ARGV[4] = requested tokens
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])

local data = redis.call("HMGET", KEYS[1], "tokens", "updated_at")
local tokens = tonumber(data[1])
local updated = tonumber(data[2])

if tokens == nil then
  tokens = capacity
  updated = now
end

local elapsed = math.max(0, now - updated)
tokens = math.min(capacity, tokens + (elapsed / 1000) * refill)

local allowed = tokens >= requested
if allowed then
  tokens = tokens - requested
end

redis.call("HMSET", KEYS[1], "tokens", tokens, "updated_at", now)
redis.call("PEXPIRE", KEYS[1], math.ceil((capacity / refill) * 1000))

return { allowed and 1 or 0, math.floor(tokens) }
```

Always pass timestamps from the caller rather than trusting Redis time, or use a single clock source. If clocks across nodes drift, the bucket refills inconsistently.

> [!WARNING]
> The bucket key must never be evicted or expire early. If a `volatile-lru` policy drops the key mid-window, the next request recreates a full bucket and the client gets a free reset. Use a `noeviction` instance or a dedicated logical database for counters, and alert on `evicted_keys` on that instance.

The script is atomic but not free. Keep it to a single hash key, avoid scanning, and pin the key with a hash tag if the policy needs a second key (for example a daily total plus a per-second bucket).

## Enforcement code

The limiter client wraps the script. The framework integrations differ: Express uses middleware with a per-route policy map, NestJS uses a guard with metadata and an injected policy service.

```ts tab="Express" group="limiter-middleware" groupTitle="Enforcing the decision in Express and NestJS"
import type { RequestHandler } from "express";
import { createClient } from "redis";
import { readFile } from "node:fs/promises";

const redis = createClient({ url: process.env.REDIS_URL });
await redis.connect();

const script = await readFile(new URL("./token_bucket.lua", import.meta.url), "utf8");

export async function checkBucket(
  key: string,
  capacity: number,
  refillPerSecond: number,
  requested = 1
) {
  const result = (await redis.eval(script, {
    keys: [key],
    arguments: [
      String(capacity),
      String(refillPerSecond),
      String(Date.now()),
      String(requested),
    ],
  })) as [number, number];

  return { allowed: result[0] === 1, remaining: result[1] };
}

const POLICIES: Record<string, { capacity: number; refill: number }> = {
  "POST /v1/orders": { capacity: 100, refill: 100 / 60 },
  "GET /v1/products": { capacity: 1000, refill: 1000 / 60 },
};

export const rateLimit: RequestHandler = async (request, response, next) => {
  const route = `${request.method} ${request.baseUrl}${request.path}`;
  const policy = POLICIES[route];
  if (!policy) return next();

  const key = `rl:${request.apiKey}:${route}`;
  const { allowed, remaining } = await checkBucket(
    key,
    policy.capacity,
    policy.refill
  );

  response.setHeader("X-RateLimit-Limit", policy.capacity);
  response.setHeader("X-RateLimit-Remaining", remaining);
  response.setHeader("X-RateLimit-Reset", Math.ceil(Date.now() / 1000) + 60);

  if (!allowed) {
    // Same numbers the decision used, so clients can schedule the retry.
    response.setHeader("Retry-After", "1");
    return response.status(429).json({ error: "rate_limited" });
  }

  return next();
};
```

```ts tab="NestJS" group="limiter-middleware"
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

export const LIMIT = "limit";
export const Limit = (capacity: number, refillPerSecond: number) =>
  SetMetadata(LIMIT, { capacity, refillPerSecond });

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly buckets: BucketService // wraps the same Lua script
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const policy = this.reflector.get<{ capacity: number; refillPerSecond: number }>(
      LIMIT,
      context.getHandler()
    );
    if (!policy) return true;

    const request = context.switchToHttp().getRequest();
    const route = `${request.method} ${request.route?.path ?? request.path}`;
    const key = `rl:${request.apiKey}:${route}`;

    const { allowed, remaining } = await this.buckets.take(
      key,
      policy.capacity,
      policy.refillPerSecond
    );

    const response = context.switchToHttp().getResponse();
    response.setHeader("X-RateLimit-Limit", policy.capacity);
    response.setHeader("X-RateLimit-Remaining", remaining);

    if (!allowed) {
      response.setHeader("Retry-After", "1");
      throw new HttpException(
        { error: "rate_limited" },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    return true;
  }
}
```

In both frameworks the policy must come from one source of truth. A hardcoded map in the gateway and a database table that operators edit will drift, and the drift is invisible until an incident review compares the two.

## Data model

Policies and audit events are durable; counters are not. Keeping them in different stores is the whole design.

```sql tab="PostgreSQL" group="limiter-model" groupTitle="Policies and audit events in both databases"
CREATE TABLE rate_limit_policies (
  id             BIGSERIAL PRIMARY KEY,
  scope          TEXT NOT NULL,
  route          TEXT NOT NULL,
  capacity       INTEGER NOT NULL CHECK (capacity > 0),
  refill_per_sec NUMERIC(10, 4) NOT NULL CHECK (refill_per_sec > 0),
  enabled        BOOLEAN NOT NULL DEFAULT true,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (scope, route)
);

CREATE TABLE rate_limit_events (
  id          BIGSERIAL PRIMARY KEY,
  scope_key   TEXT NOT NULL,
  route       TEXT NOT NULL,
  allowed     BOOLEAN NOT NULL,
  remaining   INTEGER NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
) PARTITION BY RANGE (occurred_at);

CREATE INDEX rate_limit_events_key_idx
  ON rate_limit_events (scope_key, occurred_at DESC);
```

```ts tab="MongoDB" group="limiter-model"
import { Schema, model } from "mongoose";

const RateLimitEventSchema = new Schema(
  {
    scopeKey: { type: String, required: true, index: true },
    route: { type: String, required: true },
    allowed: { type: Boolean, required: true },
    remaining: { type: Number, required: true },
    occurredAt: { type: Date, default: Date.now },
  },
  { collection: "rate_limit_events" }
);

// Keep 30 days of events without a cron job.
RateLimitEventSchema.index({ occurredAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export const RateLimitEvent = model("RateLimitEvent", RateLimitEventSchema);
```

Use PostgreSQL for the durable policy definition and for audit queries. Do not put the hot counter in PostgreSQL; the row lock would serialize every decision.

MongoDB's TTL index is convenient for a short-lived audit stream. If you need joins against users or organizations, prefer PostgreSQL.

| Data | Store | Reason |
| --- | --- | --- |
| Bucket state | Redis, `noeviction` | Single-threaded atomic script, microsecond updates |
| Policy definition | PostgreSQL | Transactions, constraints, easy rollback of a bad limit |
| Policy cache | Process memory, versioned | Avoid a database read per request |
| Deny events | Queue to partitioned table or collection | Explain incidents after the fact |
| Usage billing | Separate durable ledger | Never derive money from an evictable counter |

## Regional quotas and consistency

- **Global quota** — one Redis key per logical limit. Simple, but every region pays cross-region latency unless the key is replicated.
- **Regional quota** — split the global limit into regional budgets, for example 60% US, 30% EU, 10% APAC. Decisions are local; a region can run out early.
- **Lease or token grants** — a coordinator issues token blocks to each region, and regions refill from the coordinator. This is the best balance for high scale, at the cost of a second layer.

Be explicit about the trade-off: a perfectly global limit needs coordination and latency; a regional limit is fast but can overshoot during uneven traffic.

```mermaid title="Lease grants across regions"
sequenceDiagram
  participant U as US gateway
  participant E as EU gateway
  participant C as Quota coordinator
  participant R as Regional Redis
  C->>U: grant 6000 tokens for this minute
  C->>E: grant 3000 tokens for this minute
  U->>R: spend from local bucket
  E->>R: spend from local bucket
  U->>C: request refill at 25 percent left
  C-->>U: grant remaining global budget
```

A lease design has one subtle rule: a region must ask for a refill **before** its local budget reaches zero, or a coordinator hiccup turns into a burst of denials. Request at 25% remaining and treat a failed refill as fail-open within the already-granted budget.

## Failure handling

- **Redis unavailable** — fall back to a local in-process bucket. For read APIs, fail-open is usually better than an outage. For payments or login, fail-closed may be required.
- **Hot key** — a single abusive key can overload one Redis shard. Add a per-key local pre-check, or shard a single key's budget across N sub-keys.
- **Clock skew** — pass a timestamp from one trusted source and keep node clocks synchronized.
- **Policy refresh failure** — keep the last known good policy; never reject all traffic because the policy service is down.
- **Retry storms** — return `Retry-After` and use jittered client backoff.

```mermaid title="Failover to the local bucket"
sequenceDiagram
  participant G as Gateway
  participant L as Limiter
  participant R as Redis
  participant F as Local bucket
  G->>L: check key
  L->>R: EVAL token bucket
  R--xL: timeout after 20 ms
  L->>L: open circuit breaker for 5 s
  L->>F: take from process budget
  F-->>L: allowed or denied
  L-->>G: decision plus degraded flag
```

Write the fail mode down per route, because "fail-open everywhere" quietly removes the limit that protects the payment provider, and "fail-closed everywhere" turns a Redis blip into a full outage:

| Route class | Redis unavailable | Reason |
| --- | --- | --- |
| Public read API | Fail-open with a local bucket | Availability beats an approximate cap |
| Login and password reset | Fail-closed per IP | Credential stuffing is worse than a short outage |
| Payment authorization | Fail-closed | Provider-side limits and duplicate charges are expensive |
| Internal batch API | Fail-closed with backoff | Batch callers can retry cheaply |
| Webhooks received | Fail-open | Dropping inbound events loses money |

## Production notes

- **Pin the counter to one Redis instance type.** Counters share an instance with nothing else. Cache eviction policy and counter durability have opposite requirements.
- **Cap key cardinality.** A key per IP per route per second at 100k requests per second is millions of keys. Bound the key with a coarse bucket (`route:ip:minute`) and let the TTL clean up.
- **Set TTLs from the refill math.** A full bucket takes `capacity / refill` seconds to refill, so the TTL equals that. A shorter TTL grants a free burst; a longer one wastes memory.
- **Warm policy at boot.** Starting with an empty policy cache turns a deploy into a database read storm. Fetch and verify a policy version before reporting readiness.
- **Ship policy changes with a version.** A monotonic `policy_version` in the database lets gateways detect a change without polling every policy row.
- **Test failover deliberately.** Kill Redis in staging and confirm the gateway opens the circuit, uses local buckets, and recovers without a retry burst.
- **Do not log every allow.** Allow events are the request log. Log denials with the key, route, remaining budget, and policy version.

## Bottlenecks

- **One hot key.** A single API key at 400k requests per second maps to one Redis shard and one script queue. Recognize it as rising script latency for one key and flat CPU elsewhere; mitigate with a local pre-check, key sharding (`rl:key:0..9`), or an edge rule for that caller.
- **Redis script throughput.** Every decision is a Lua execution on one thread per shard. Watch `instantaneous_ops_per_sec` and command latency; a chatty policy that reads two keys per decision doubles the cost.
- **Cross-region round trips.** A global key in one region adds 80–150 ms to every decision for the other regions. That is a design error, not a tuning problem.
- **Gateway fan-in.** If the limiter is a separate service, its connection pool and thread count become the ceiling. Co-locate it.
- **Key cardinality.** Millions of live bucket keys consume memory and make eviction catastrophic. Bound, TTL, and monitor `used_memory` on the counter instance.
- **Policy cache stampede.** A version bump that expires every entry at once sends every gateway to the database in the same second. Jitter the refresh.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Token bucket | Bursts allowed, smooth average | Slightly more state than a counter |
| Fixed window | Trivial and cheap | Edge bursts |
| Sliding log | Exact per-window count | Memory grows with traffic |
| Redis counters | Fast and shared | Another critical dependency |
| Local fallback | Survives Redis outages | Approximate limits during failure |
| Fail-open | Protects availability | Abuse can slip through |
| Fail-closed | Protects downstream systems | Legitimate users are blocked |
| Global key | One exact quota | Cross-region latency |
| Regional lease | Local latency at scale | Second layer and uneven exhaustion |
| Limiter in the gateway | No extra hop | Coupled to each language runtime |

## Common mistakes

- Reading and writing the counter in separate Redis calls.
- Storing the hot counter in PostgreSQL and taking a row lock per request.
- Forgetting to make the decision and the headers come from the same atomic step.
- Treating a rate limiter as a security boundary without also validating input and authenticating callers.
- Returning `429` without `Retry-After`.
- Leaving the counter keys on a `volatile-lru` instance and handing out free quota resets.
- Keying on a raw client IP behind a load balancer, so every user shares one bucket.
- Using a global limit with a cross-region database read on the request path.
- Rejecting all traffic when the policy service is unavailable.
- Emitting audit events synchronously and adding latency to every denial.

## Metrics to watch

| Metric | Why it matters |
| --- | --- |
| Decision p50, p95, p99 by route | The latency SLO, split so one hot route is visible |
| Lua script duration and error rate | Redis-side cost of a decision |
| Allow versus deny ratio per key and route | Distinguishes an attack from a misconfigured client |
| `429` rate and top denied keys | The first dashboard in a throttling incident |
| Local fallback rate and circuit state | Tells you the limiter is degraded before users complain |
| Counter instance memory and `evicted_keys` | Eviction resets budgets and is silent otherwise |
| Overshoot estimate | Compare admitted requests with the configured budget |
| Policy version age | Detects a gateway stuck on stale limits |
| Redis shard CPU and hot-key concentration | Which mitigation to apply during an incident |

Alert on decision p99 above budget, fallback rate above a floor, eviction above zero on the counter instance, and a denial ratio that moves more than a few standard deviations from its weekly baseline.

## Key takeaways

- The counter belongs in memory; the policy and audit trail belong in durable storage.
- Atomicity is the difference between a limiter and a suggestion.
- Decide fail-open versus fail-closed per route and document it.
- Regional quotas are a latency choice, not a correctness failure.
- One hot key can saturate one shard; local pre-checks and key sharding are the mitigations.
- The `429` response, its headers, and the audit event are part of the API contract, not logging.

## Next

Read [Design a rate limiter](/topics/design-a-rate-limiter) for the framework-level implementation in Express and NestJS, then [Design a URL shortener](/topics/design-a-url-shortener) for another read-heavy system. For the Redis mechanics behind the atomic script, read [Redis in production](/topics/redis).
