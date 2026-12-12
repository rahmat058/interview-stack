---
title: Design a rate limiter
summary: Token bucket and sliding window algorithms wired as Express middleware and a NestJS guard, with atomic Redis scripts, a degraded in-memory fallback, and PostgreSQL and MongoDB persistence for policy and audit.
difficulty: advanced
topic: design-a-rate-limiter
catalogTracks: [backend-system-design]
tags: [system-design, lld, rate-limiting, express, nestjs, redis, postgresql, mongodb, concurrency]
objectives:
  - Design a limiter interface with interchangeable algorithms and stores
  - Implement a token bucket with atomic Redis operations
  - Wire the limiter as Express middleware and a NestJS guard
  - Persist quota state in PostgreSQL and MongoDB
  - Choose fail-open or fail-closed behaviour and prove it with metrics
---

## Overview

A rate limiter answers one question: may this request proceed right now? The interface is small, which makes it a good low-level design exercise. The interesting parts are the algorithm, the atomicity of the counter, and what happens when the counter's store is not available.

The production case in this lesson is Scorecard, a payments API at `api.payments.example.com`. It serves 40,000 requests per second at peak across 12 API nodes behind Nginx, and every partner gets a quota per API key per route: 1,000 request burst, 20 requests per second sustained. Quotas are contractual — a partner that pays for 50 rps must never be throttled at 40, and a partner that pays for 20 rps must not be allowed to take 60.

The incident that made the design explicit: a partner's client retried on timeout with no backoff. Denied requests returned `429` with no `Retry-After`, so the client retried immediately, and the fixed-window counter in front of the API was read-then-written in two calls. Under contention, three application nodes each read `count = 900`, each wrote `count = 901`, and each answered "allowed". Effective throughput reached roughly 3× the configured limit, PostgreSQL connection pools drained, and p99 for every other tenant went from 40 ms to 9 seconds. The limiter was not too weak; it was not **atomic**, and it did not tell the client how long to wait.

## What a rate limiter does — and what it does not do

| A rate limiter does | Production use |
| --- | --- |
| Reject requests above a quota with a fast, cheap decision | Protect the database from a retry loop or a scraper |
| Keep one shared counter per key across nodes | A quota that means the same thing on all 12 API pods |
| Refill or expire the counter so traffic recovers | Sustained throughput limits, not permanent bans |
| Report `remaining` and `retryAfter` | A well-behaved client backs off instead of hammering |
| Separate quotas by key and route | Different budgets for reads, writes, and login |
| Run as middleware or a guard before the handler | The expensive work never starts for a denied request |

| A rate limiter does not do by itself | Use instead |
| --- | --- |
| Authenticate the caller | The auth layer; the limiter only consumes the identity |
| Know a tenant's plan | A policy store keyed by API key and route |
| Stop a distributed denial of service | Cloud scrubbing, edge limits, and network ACLs |
| Enforce fairness between users of one key | Per-user keys, or a concurrency limit per connection |
| Guarantee exact counts at window boundaries | An accurate algorithm and a single clock source |
| Replace backpressure inside the service | Bounded queues, load shedding, and timeouts |
| Bill for usage | A metering pipeline fed by allowed requests |
| Stay available without a shared store | A degraded local limiter with a documented policy |

> [!INFO]
> A rate limiter is a *policy* decision, not a correctness gate. Denying a request that should have passed is an availability incident; allowing one that should have failed is a cost incident. Choose which one your product prefers per route, write it down, and let it drive the fallback code.

## Requirements

Functional:

- Limit by API key, user id, IP, or route.
- Support token bucket and sliding window.
- Return `429` with `Retry-After` and limit headers.
- Be correct across multiple application instances.
- Allow local fallback when Redis is unavailable.
- Store policy and audit data in PostgreSQL and MongoDB.

Non-functional:

- Decision cost under 2 ms p99 including the Redis round trip.
- The decision must be atomic. Concurrent requests to one key must never exceed the limit by more than the configured burst.
- A Redis shard failure must not take the API down, and must not silently remove all limits either.

## Class design

```mermaid title="Rate limiter class design"
classDiagram
  class RateLimiter {
    +check(key, cost) Decision
  }
  class TokenBucketLimiter {
    -capacity
    -refillPerSecond
    +check(key, cost) Decision
  }
  class SlidingWindowLimiter {
    -limit
    -windowMs
    +check(key, cost) Decision
  }
  class CounterStore {
    <<interface>>
    +consume(key, cost, now) Snapshot
  }
  class RedisStore {
    -client
    +consume(key, cost, now) Snapshot
  }
  class MemoryStore {
    -buckets
    +consume(key, cost, now) Snapshot
  }
  class Decision {
    +allowed
    +remaining
    +retryAfterSeconds
  }
  RateLimiter <|-- TokenBucketLimiter
  RateLimiter <|-- SlidingWindowLimiter
  TokenBucketLimiter --> CounterStore
  SlidingWindowLimiter --> CounterStore
  CounterStore <|.. RedisStore
  CounterStore <|.. MemoryStore
```

I separate three roles:

- **Algorithm** — decides allow/deny from a counter snapshot.
- **Store** — reads and writes counters atomically.
- **Integration** — Express middleware or NestJS guard that identifies the key and maps the decision to a response.

The separation matters because the algorithm is testable arithmetic and the store is where all the failure lives. Swapping Redis for a MongoDB fixed window changes the store, not the handlers.

## How it works

A token bucket holds up to `capacity` tokens and refills at `refillPerSecond`. A request costs one token. If the bucket has enough tokens, subtract and allow; otherwise deny and compute the wait.

The maths, in the form the Lua script uses:

```
elapsed   = max(0, now - updatedAt)
tokens    = min(capacity, tokens + elapsed / 1000 * refillPerSecond)
allowed   = tokens >= cost
tokens    = allowed ? tokens - cost : tokens
retryAfter = allowed ? 0 : ceil((cost - tokens) / refillPerSecond)
```

Three properties follow. Bursts up to `capacity` are allowed instantly, which is what smooths over a client opening ten connections at once. Sustained throughput converges to `refillPerSecond`. And the state per key is two numbers, which is why a million keys fit in a small Redis instance.

The critical detail is **where the update happens**. The refill, the check, and the decrement must be one atomic operation on the store. Reading the bucket into the application, computing, and writing it back is the classic race: two requests read the same `tokens = 3`, both decide "allowed", and both decrement to `2`. The limit is silently doubled per concurrent caller. That is the bug from the incident.

```mermaid title="One decision through the limiter"
sequenceDiagram
  participant C as Client
  participant G as Guard or middleware
  participant L as RateLimiter
  participant R as Redis shard
  C->>G: POST /v1/payments
  G->>L: check key cost
  L->>R: EVALSHA token bucket
  R->>R: Refill check and decrement in one step
  R-->>L: allowed remaining retry
  alt allowed
    L-->>G: allowed with remaining
    G->>G: Handler runs
  else denied
    L-->>G: denied with retryAfter
    G-->>C: 429 with Retry-After
  end
```

The sliding window alternative keeps a sorted set of request timestamps. On each call it drops entries older than `windowMs`, counts what is left, and adds the new entry. It is exact at the boundary and costs O(log n) per request plus memory proportional to the request rate; the token bucket costs O(1) with two fields. Use the bucket for throughput quotas, the sorted-set window when the contract is literally "no more than N per rolling minute".

## Core implementation

```ts tab="Contracts" group="limiter-core" groupTitle="Algorithm and store, from the naive version to the atomic one"
// shared/rate-limiter.ts
export interface Decision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface CounterStore {
  consume(key: string, cost: number, now: number): Promise<Decision>;
}

export interface LimiterOptions {
  capacity: number;
  refillPerSecond: number;
}

// The limiter is a thin façade: it picks the clock and delegates the atomic
// part to the store. Keeping it this small is what makes the guard and the
// middleware identical in behaviour.
export class RateLimiter {
  constructor(
    private readonly store: CounterStore,
    private readonly options: LimiterOptions
  ) {}

  async check(key: string, cost = 1): Promise<Decision> {
    return this.store.consume(key, cost, Date.now());
  }

  // Exposed so adapters can emit a complete set of limit headers.
  get limit(): number {
    return this.options.capacity;
  }
}
```

```ts tab="Naive token bucket" group="limiter-core"
// shared/token-bucket-naive.ts
import type { Decision, LimiterOptions } from "./rate-limiter";

interface Bucket {
  tokens: number;
  updatedAt: number;
}

// Kept in the lesson because it is the version almost everyone writes first.
// Every await between get and set is a window where another request reads the
// same token count and decides it is allowed too.
export class NaiveTokenBucket {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly options: LimiterOptions) {}

  async check(key: string, cost = 1): Promise<Decision> {
    const now = Date.now();
    const bucket = this.buckets.get(key) ?? { tokens: this.options.capacity, updatedAt: now };

    const elapsed = Math.max(0, now - bucket.updatedAt);
    const tokens = Math.min(
      this.options.capacity,
      bucket.tokens + (elapsed / 1000) * this.options.refillPerSecond
    );

    // Simulates the network or cache hop that makes this racy in real code.
    await Promise.resolve();

    const allowed = tokens >= cost;
    const next = allowed ? tokens - cost : tokens;
    this.buckets.set(key, { tokens: next, updatedAt: now });

    return {
      allowed,
      remaining: Math.floor(next),
      retryAfterSeconds: allowed ? 0 : Math.ceil((cost - next) / this.options.refillPerSecond),
    };
  }
}
```

```ts tab="Atomic memory store" group="limiter-core"
// shared/memory.store.ts
import type { CounterStore, Decision, LimiterOptions } from "./rate-limiter";

interface Bucket {
  tokens: number;
  updatedAt: number;
}

// The degraded fallback. It is correct because the whole read-modify-write runs
// in one synchronous block with no await inside; it is only local to one
// process, so N pods allow roughly N times the quota.
export class MemoryStore implements CounterStore {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly options: LimiterOptions,
    private readonly maxKeys = 50_000
  ) {}

  async consume(key: string, cost: number, now: number): Promise<Decision> {
    const bucket = this.buckets.get(key) ?? {
      tokens: this.options.capacity,
      updatedAt: now,
    };

    const elapsed = Math.max(0, now - bucket.updatedAt);
    const refilled = Math.min(
      this.options.capacity,
      bucket.tokens + (elapsed / 1000) * this.options.refillPerSecond
    );

    const allowed = refilled >= cost;
    const tokens = allowed ? refilled - cost : refilled;
    this.buckets.set(key, { tokens, updatedAt: now });

    // Bound the map so an attacker cannot grow it with unique keys.
    if (this.buckets.size > this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest !== undefined) this.buckets.delete(oldest);
    }

    return {
      allowed,
      remaining: Math.floor(tokens),
      retryAfterSeconds: allowed ? 0 : Math.ceil((cost - tokens) / this.options.refillPerSecond),
    };
  }
}
```

```ts tab="Fallback wrapper" group="limiter-core"
// shared/degraded-limiter.ts
import type { CounterStore, Decision } from "./rate-limiter";

// Fail-open or fail-closed is a product decision, so it is explicit here.
// Payment writes fail closed; read-only catalogue routes fail open.
export class DegradedStore implements CounterStore {
  private degraded = false;

  constructor(
    private readonly primary: CounterStore,
    private readonly fallback: CounterStore,
    private readonly policy: "fail-open" | "fail-closed",
    private readonly onDegraded: (error: unknown) => void
  ) {}

  async consume(key: string, cost: number, now: number): Promise<Decision> {
    try {
      const decision = await this.primary.consume(key, cost, now);
      this.degraded = false;
      return decision;
    } catch (error) {
      this.degraded = true;
      this.onDegraded(error);
      if (this.policy === "fail-open") return { allowed: true, remaining: 0, retryAfterSeconds: 0 };
      // Fail closed still uses the local bucket, so a store outage does not
      // hand an attacker unlimited traffic on every pod.
      return this.fallback.consume(key, cost, now);
    }
  }

  isDegraded() {
    return this.degraded;
  }
}
```

## Redis-backed store

The Lua script performs the entire token-bucket update atomically. The TypeScript wrapper only serializes arguments and interprets the result. Redis runs one script to completion without interleaving other commands, which is exactly the critical section the naive version was missing.

```lua tab="Token bucket" group="limiter-redis" groupTitle="Atomic Redis algorithms"
-- redis/token_bucket.lua
-- KEYS[1] bucket key
-- ARGV[1] capacity, ARGV[2] refill/sec, ARGV[3] now ms, ARGV[4] cost
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])

local bucket = redis.call("HMGET", KEYS[1], "tokens", "updated_at")
local tokens = tonumber(bucket[1])
local updated = tonumber(bucket[2])

if tokens == nil then
  tokens = capacity
  updated = now
end

tokens = math.min(capacity, tokens + math.max(0, now - updated) / 1000 * refill)
local allowed = tokens >= cost
if allowed then tokens = tokens - cost end

redis.call("HMSET", KEYS[1], "tokens", tokens, "updated_at", now)
-- Idle buckets expire; a full bucket refills in capacity/refill seconds.
redis.call("PEXPIRE", KEYS[1], math.ceil(capacity / refill * 1000))

local retry = 0
if not allowed then retry = math.ceil((cost - tokens) / refill) end
return { allowed and 1 or 0, math.floor(tokens), retry }
```

```lua tab="Sliding window" group="limiter-redis"
-- redis/sliding_window.lua
-- KEYS[1] window key
-- ARGV[1] now ms, ARGV[2] window ms, ARGV[3] limit, ARGV[4] cost
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])

-- Drop everything that left the rolling window, then count what remains.
redis.call("ZREMRANGEBYSCORE", KEYS[1], 0, now - window)
local used = redis.call("ZCARD", KEYS[1])

if used + cost > limit then
  local oldest = redis.call("ZRANGE", KEYS[1], 0, 0, "WITHSCORES")
  local retry = 0
  if oldest[2] then
    retry = math.ceil((tonumber(oldest[2]) + window - now) / 1000)
  end
  return { 0, math.max(0, limit - used), retry }
end

for i = 1, cost do
  redis.call("ZADD", KEYS[1], now, now .. ":" .. i .. ":" .. math.random())
end
redis.call("PEXPIRE", KEYS[1], window)

return { 1, limit - used - cost, 0 }
```

```ts tab="TypeScript store" group="limiter-redis"
// express/redis.store.ts
import type { CounterStore, Decision, LimiterOptions } from "../../shared/rate-limiter";
import { readFile } from "node:fs/promises";
import type { RedisClientType } from "redis";

export class RedisStore implements CounterStore {
  private script?: string;

  constructor(
    private readonly client: RedisClientType,
    private readonly options: LimiterOptions
  ) {}

  async consume(key: string, cost: number, now: number): Promise<Decision> {
    this.script ??= await readFile(new URL("./token_bucket.lua", import.meta.url), "utf8");
    // SHA1 is computed once per process. eval falls back to sending the source
    // on NOSCRIPT, which is what happens after a Redis restart.
    const [allowed, remaining, retry] = (await this.client.eval(this.script, {
      keys: [key],
      arguments: [
        String(this.options.capacity),
        String(this.options.refillPerSecond),
        String(now),
        String(cost),
      ],
    })) as [number, number, number];

    return { allowed: allowed === 1, remaining, retryAfterSeconds: retry };
  }
}
```

```ts tab="Key design" group="limiter-redis"
// shared/rate-key.ts
export type Scope = "ip" | "api-key" | "user";

// The key encodes scope, identity, and route so one tenant's burst cannot
// consume another tenant's budget on a different endpoint.
export function rateKey(scope: Scope, identity: string, route: string) {
  return `rl:${scope}:${route}:${identity}`;
}

// Route is normalized, not the raw URL: /v1/orders/9f2c and /v1/orders/1a7b
// must share one budget, or every order id becomes a fresh bucket.
export function normalizeRoute(method: string, path: string) {
  const normalized = path.replace(/\/[0-9a-f]{8,}|\/\d+/g, "/:id");
  return `${method.toLowerCase()}:${normalized}`;
}
```

> [!WARNING]
> A limiter keyed on the raw URL is trivially bypassable: `?page=1`, `?page=2`, and a random query string on every call each create a new bucket. Normalize the route, strip unknown query parameters, and key on the authenticated identity — never on a header the client can invent.

## Framework integration

```ts tab="Express" group="limiter-adapters" groupTitle="The same decision as middleware and as a guard"
// express/rate-limit.middleware.ts
import type { NextFunction, Request, Response } from "express";
import type { RateLimiter } from "../../shared/rate-limiter";

export function rateLimit(limiter: RateLimiter) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Order matters: an authenticated key is more accurate than an IP. Behind
    // Nginx, req.ip is only trustworthy with app.set("trust proxy", 1).
    const key = req.apiKey ?? req.ip ?? "anonymous";
    const decision = await limiter.check(key, 1);

    res.setHeader("X-RateLimit-Limit", String(limiter.limit));
    res.setHeader("X-RateLimit-Remaining", decision.remaining);

    if (!decision.allowed) {
      res.setHeader("Retry-After", decision.retryAfterSeconds);
      return res.status(429).json({
        error: "rate_limited",
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }

    next();
  };
}

// express/app.ts
// const limiter = new RateLimiter(new RedisStore(redis, LIMITS), LIMITS);
// app.use("/api", rateLimit(limiter));
// app.use("/api", apiRoutes);
```

```ts tab="NestJS guard" group="limiter-adapters"
// nestjs/rate-limit/rate-limit.guard.ts
import { CanActivate, ExecutionContext, Injectable, HttpException, HttpStatus } from "@nestjs/common";
import type { Request, Response } from "express";
import { RateLimiter } from "./rate-limiter";

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly limiter: RateLimiter) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { apiKey?: string }>();
    const response = http.getResponse<Response>();
    const key = request.apiKey ?? request.ip ?? "anonymous";

    const decision = await this.limiter.check(key, 1);
    response.setHeader("X-RateLimit-Remaining", decision.remaining);

    if (!decision.allowed) {
      response.setHeader("Retry-After", decision.retryAfterSeconds);
      // Throwing keeps the handler from running; the exception filter shapes
      // the body, so the limiter never writes a response itself.
      throw new HttpException(
        { error: "rate_limited", retryAfterSeconds: decision.retryAfterSeconds },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    return true;
  }
}
```

```ts tab="NestJS wiring" group="limiter-adapters"
// nestjs/rate-limit/rate-limit.module.ts
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { RateLimitGuard } from "./rate-limit.guard";
import { RateLimiter } from "./rate-limiter";
import { RedisStore } from "./redis.store";

const LIMITS = { capacity: 1000, refillPerSecond: 20 };

@Module({
  providers: [
    {
      provide: RateLimiter,
      useFactory: (redis: RedisClientType) =>
        new RateLimiter(new RedisStore(redis, LIMITS), LIMITS),
      inject: [REDIS_CLIENT],
    },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
  exports: [RateLimiter],
})
export class RateLimitModule {}
```

Apply it globally with `APP_GUARD`, or per controller with `@UseGuards(RateLimitGuard)` and a route-specific limiter instance. The guard is the better default because it runs before pipes and validation, so a rejected request never pays for parsing a large body.

## Policy and quota persistence

PostgreSQL is a poor fit for the hot counter because every request would lock a row. Use it for durable policies and for an audit trail, and keep the counter in Redis.

```sql tab="PostgreSQL policy" group="limiter-persistence" groupTitle="Durable policy and quota state"
-- postgres/rate_limits.sql
CREATE TABLE rate_limit_policies (
  id             BIGSERIAL PRIMARY KEY,
  api_key        TEXT NOT NULL,
  route          TEXT NOT NULL,
  capacity       INTEGER NOT NULL,
  refill_per_sec NUMERIC(10, 4) NOT NULL,
  enabled        BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (api_key, route)
);

CREATE TABLE rate_limit_events (
  id          BIGSERIAL PRIMARY KEY,
  api_key     TEXT NOT NULL,
  route       TEXT NOT NULL,
  allowed     BOOLEAN NOT NULL,
  remaining   INTEGER NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Audit tables grow fast. Partition or sample; do not index occurrence time
-- and then keep every denial forever.
CREATE INDEX rate_limit_events_denied_idx
  ON rate_limit_events (api_key, occurred_at DESC)
  WHERE allowed = false;
```

```ts tab="Policy loader" group="limiter-persistence"
// express/policy.repository.ts
import { Pool } from "pg";

export async function loadPolicy(db: Pool, apiKey: string, route: string) {
  const { rows } = await db.query(
    `SELECT capacity, refill_per_sec
       FROM rate_limit_policies
      WHERE api_key = $1 AND route = $2 AND enabled = true`,
    [apiKey, route]
  );
  // A missing policy is not "unlimited". Return null and let the caller apply
  // a default or reject, explicitly.
  return rows[0] ?? null;
}
```

```sql tab="PostgreSQL counter" group="limiter-persistence"
-- postgres/quota_upsert.sql
-- Only for low-traffic limits where you accept row-lock serialization.
-- One statement: refill, guard, and decrement. The WHERE clause is what makes
-- concurrent callers see a single winner per row.
INSERT INTO quota_buckets (key, tokens, updated_at, capacity, refill_per_sec)
VALUES ($1, $2, now(), $3, $4)
ON CONFLICT (key) DO UPDATE
   SET tokens = LEAST(
         quota_buckets.capacity,
         quota_buckets.tokens + EXTRACT(EPOCH FROM (now() - quota_buckets.updated_at)) * quota_buckets.refill_per_sec
       ) - $5,
       updated_at = now()
 WHERE LEAST(
         quota_buckets.capacity,
         quota_buckets.tokens + EXTRACT(EPOCH FROM (now() - quota_buckets.updated_at)) * quota_buckets.refill_per_sec
       ) >= $5
RETURNING tokens;
-- Zero returned rows means the caller was over the limit.
```

```ts tab="MongoDB store" group="limiter-persistence"
// mongo/rate-limit.model.ts
import { Schema, model } from "mongoose";

const QuotaSchema = new Schema({
  key: { type: String, required: true },
  windowStart: { type: Date, required: true },
  count: { type: Number, default: 0 },
  limit: { type: Number, required: true },
});
QuotaSchema.index({ key: 1, windowStart: 1 }, { unique: true });
// TTL index removes old windows; expiry runs about once a minute, so the
// documents outlive the window slightly. That is fine for a counter.
QuotaSchema.index({ windowStart: 1 }, { expireAfterSeconds: 3600 });

export const Quota = model("Quota", QuotaSchema);

// mongo/rate-limit.store.ts
export async function consumeFixedWindow(key: string, limit: number, windowMs: number) {
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const doc = await Quota.findOneAndUpdate(
    { key, windowStart },
    { $inc: { count: 1 }, $setOnInsert: { limit } },
    { upsert: true, new: true }
  );
  // The unique index on key plus windowStart is what makes the upsert safe
  // under concurrency; without it, two inserts race and one throws.
  const allowed = doc.count <= limit;
  return {
    allowed,
    remaining: Math.max(0, limit - doc.count),
    retryAfterSeconds: allowed ? 0 : windowMs / 1000,
  };
}
```

If you must keep quota state in PostgreSQL, use the atomic upsert above and check the affected row count. It works, but it serializes writes on each key, so it belongs behind a low-traffic route or a batch pre-check, not in front of 40k requests per second.

## Production notes

- **One clock.** Take `now` from the Redis server clock, or from the API node but never from both in the same bucket. Mixing clocks produces negative elapsed time and either an instant refill or a bucket that never recovers.
- **Preload the script.** Use `client.scriptLoad(script)` at boot and `client.evalSha(sha, ...)` on the hot path; keep `eval` as the NOSCRIPT fallback after a Redis restart.
- **Reuse the client.** One Redis connection per process, not per request. Run the limiter on a dedicated Redis instance or database index so cache evictions never delete live quota buckets.
- **Set a decision budget.** Wrap the store call in a 5–10 ms timeout. A slow limiter is worse than no limiter because it adds latency to every request, allowed or not.
- **Staged rollout of a new limit.** Lower a quota in two steps and watch the 429 rate between them, or every client that was behaving at the old limit breaks at once.
- **Document the fallback per route.** `POST /v1/payments` fails closed, `GET /v1/products` fails open. Encode that in the route configuration, not in a comment.
- **Edge and application limits are different layers.** Nginx limits per IP per node; this limiter enforces per API key across nodes. Do not try to make Nginx count per tenant.

## Bottlenecks

- **One hot Redis key.** A single abusive key is one shard's problem: that shard's event loop serializes every script. Detect it with `--hotkeys` and add a per-node pre-check or a local token allowance before hitting Redis.
- **Script CPU per call.** Lua is fast but not free; a sliding window with a large `cost` loop can push a script into the slow log.
- **Network round trip.** At 40k rps a 1 ms round trip is the whole budget. Batch or pre-check locally when the limiter itself becomes the latency source.
- **Memory from keys.** Token buckets are tiny; sliding windows grow with request rate. A rolling window at 5,000 rps for 60 seconds is 300,000 sorted-set members per key.
- **Key cardinality attacks.** Randomised keys fill Redis and evict live buckets. Bound the key space with route normalization and a maximum key length.
- **PostgreSQL row locks** on a counter table serialize one key per row and hold the lock across the transaction.
- **MongoDB upsert contention** on a single `(key, windowStart)` document behaves like a row lock, with retries on duplicate-key errors.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Token bucket | Allows bursts, O(1) state | More state than a counter |
| Fixed window | Simple and atomic | Edge bursts up to 2× at the boundary |
| Sliding window log | Exact rolling limit | Memory grows with request rate |
| Redis hot counter | Fast and shared | Critical dependency in the request path |
| PostgreSQL counter | Durable | Row-lock contention |
| Mongo fixed window | Simple atomic upsert | Approximate at boundaries |
| Global guard | Consistent policy | Applies to every route, including health checks |
| Fail open | Availability during a store outage | Unlimited traffic exactly when you are weakest |
| Fail closed | Protects the backend | Denies legitimate traffic during a store outage |
| Per-route limits | Matches the cost of each endpoint | More configuration to keep correct |

## Common mistakes

- Reading the counter, deciding in application code, and writing it back — the race that produced 3× the limit in the incident.
- Returning `429` without `Retry-After`, which trains clients to retry immediately.
- Keying on the raw URL or a client-supplied header, so a new query string is a new bucket.
- Using `req.ip` behind a proxy without `trust proxy`, so every user shares the load balancer's IP and one bucket.
- Counting only successful requests, so failed logins and 404 scans are free.
- Applying one global limit to cheap reads and expensive writes alike.
- Making the limiter fail open on a payment route because "availability first".
- Letting a Redis restart reset every bucket at once, so all clients regain full burst simultaneously.
- Storing quota state in the same Redis instance as the cache, then losing it to `allkeys-lru`.
- Assuming a per-node in-memory limiter enforces a global quota.
- Forgetting that a global NestJS guard also runs for health and metrics endpoints.

## Metrics to watch

- **429 rate by key, route, and reason.** The top offender is usually one client, not the aggregate.
- **Decision latency p50, p95, p99**, split into application time and the store round trip.
- **Store error rate and fallback activations.** Any nonzero rate is an incident, not a warning, because it changes the effective limit.
- **Effective limit drift.** Compare `allowed` count in the audit table with the configured `capacity` refill for the same key and minute; a sustained gap means the atomic path is broken.
- **Bucket key count and Redis memory per shard**, plus eviction count on the limiter instance. Evictions here mean lost quotas.
- **Observed maximum requests in any one-second window per key**, divided by the configured limit. This is the number that proves the algorithm and the atomicity together.
- **PostgreSQL lock wait and deadlock count** if any counter lives in a relational table.
- **Client behaviour after 429**: retries per second with the same `Retry-After` value. Rising retries means the header is not being honoured and you need a longer window.

## Verification

- Unit-test refill math with fake timers: capacity 10, refill 1/s, 5 seconds later exactly 5 tokens exist.
- Assert `retryAfterSeconds` is positive and never zero on a denial.
- Concurrency-test 1,000 parallel requests against a 100-token bucket; assert exactly 100 are allowed.
- Test the sliding window boundary: limit 3 per 1,000 ms accepts 3, rejects the fourth, accepts again after the window slides.
- Test that a denial leaves the bucket unchanged, so retries do not drain it further.
- Test the fallback: a store that throws with `fail-closed` still denies a thousand requests; with `fail-open` it allows them and reports degraded.
- Test the PostgreSQL policy loader returns only enabled rows.

```ts tab="Refill math" group="limiter-tests" groupTitle="Proving the algorithm and the concurrency"
// tests/token-bucket.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../shared/memory.store";

const options = { capacity: 10, refillPerSecond: 1 };

test("allows a burst up to capacity and then denies", async () => {
  const store = new MemoryStore(options);
  const now = 1_000_000;

  for (let i = 0; i < 10; i += 1) {
    const decision = await store.consume("k", 1, now);
    assert.equal(decision.allowed, true);
  }

  const denied = await store.consume("k", 1, now);
  assert.equal(denied.allowed, false);
  assert.equal(denied.remaining, 0);
  assert.ok(denied.retryAfterSeconds > 0);
});

test("refills at the configured rate", async () => {
  const store = new MemoryStore(options);
  await Promise.all(Array.from({ length: 10 }, () => store.consume("k", 1, 0)));

  const after = await store.consume("k", 1, 5_000);
  assert.equal(after.allowed, true);
  assert.equal(after.remaining, 4);
});
```

```ts tab="Redis concurrency" group="limiter-tests"
// tests/redis-store.concurrency.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "redis";
import { RedisStore } from "../express/redis.store";

test("1000 parallel requests against a 100 token bucket allow exactly 100", async () => {
  const client = createClient({ url: process.env.REDIS_URL });
  await client.connect();

  const store = new RedisStore(client, { capacity: 100, refillPerSecond: 0.001 });
  const now = Date.now();

  const decisions = await Promise.all(
    Array.from({ length: 1000 }, () => store.consume("rl:test:concurrency", 1, now))
  );
  const allowed = decisions.filter((decision) => decision.allowed).length;

  // Exactly 100. A non-atomic implementation would let more through, and the
  // failure is not flaky: it appears on every run under this concurrency.
  assert.equal(allowed, 100);

  await client.del("rl:test:concurrency");
  await client.quit();
});
```

```ts tab="Fallback policy" group="limiter-tests"
// tests/degraded.store.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { DegradedStore } from "../shared/degraded-limiter";
import { MemoryStore } from "../shared/memory.store";

const options = { capacity: 2, refillPerSecond: 0 };
const broken = { consume: async () => { throw new Error("redis down"); } };

test("fail-closed keeps limiting during an outage", async () => {
  let reported = 0;
  const store = new DegradedStore(broken, new MemoryStore(options), "fail-closed", () => {
    reported += 1;
  });

  // The local bucket allows exactly capacity requests, then denies, even though
  // the primary store is unusable.
  const decisions = [
    await store.consume("k", 1, 0),
    await store.consume("k", 1, 0),
    await store.consume("k", 1, 0),
  ];

  assert.deepEqual(decisions.map((decision) => decision.allowed), [true, true, false]);
  assert.equal(store.isDegraded(), true);
  assert.equal(reported, 3);
});
```

## Key takeaways

- Separate the algorithm, the store, and the framework integration; only the store has to be atomic.
- Atomicity is the core requirement — one Lua script, one conditional upsert, never a read-then-write across an `await`.
- Use Redis for the hot path and a relational database for policy and audit.
- Always answer a denial with `Retry-After`; a rate limiter without backoff information just amplifies retries.
- Decide fail-open or fail-closed per route, and keep the local fallback bucket so an outage does not remove every limit.
- Express middleware and a NestJS guard are thin adapters over the same limiter.

## Next

Read [Design a distributed rate limiter](/topics/design-a-distributed-rate-limiter) for regional quotas and failure policy, then [Design a thread-safe LRU cache](/topics/design-a-thread-safe-lru-cache) for another stateful component.
