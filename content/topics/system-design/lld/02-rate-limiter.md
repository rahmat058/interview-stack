---
title: Design a rate limiter
summary: Token bucket and sliding window algorithms wired as Express middleware and a NestJS guard, with Redis atomicity plus PostgreSQL and MongoDB quota persistence.
difficulty: advanced
topic: design-a-rate-limiter
catalogTracks: [backend-system-design]
tags: [system-design, lld, rate-limiting, express, nestjs, redis, postgresql, mongodb]
objectives:
  - Design a limiter interface with interchangeable algorithms and stores
  - Implement a token bucket with atomic Redis operations
  - Wire the limiter as Express middleware and a NestJS guard
  - Persist quota state in PostgreSQL and MongoDB
---

## Overview

A rate limiter answers one question: may this request proceed right now? The interface is small, which makes it a good low-level design exercise. The interesting parts are the algorithm, the atomicity of the counter, and how the limiter composes with a framework.

I separate three roles:

- **Algorithm** — decides allow/deny from a counter snapshot.
- **Store** — reads and writes counters atomically.
- **Integration** — Express middleware or NestJS guard that identifies the key and maps the decision to a response.

## Requirements

- Limit by API key, user id, IP, or route.
- Support token bucket and sliding window.
- Return `429` with `Retry-After` and limit headers.
- Be correct across multiple application instances.
- Allow local fallback when Redis is unavailable.
- Store policy and audit data in PostgreSQL and MongoDB.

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

## Token bucket algorithm

A bucket holds up to `capacity` tokens and refills at `refillPerSecond`. A request costs one token. If the bucket has enough tokens, subtract and allow; otherwise deny and compute the wait time.

The safe implementation performs the refill, check, and decrement in one atomic store operation. Reading the bucket and writing it back in two calls is the classic race.

```ts
export interface Decision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface CounterStore {
  consume(key: string, cost: number, now: number): Promise<Decision>;
}
```

## Express middleware

```ts title="express/rate-limit.middleware.ts"
import type { NextFunction, Request, Response } from "express";
import type { RateLimiter } from "./rate-limiter";

export function rateLimit(limiter: RateLimiter) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = req.apiKey ?? req.ip ?? "anonymous";
    const decision = await limiter.check(key, 1);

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
```

Register it before the route handlers:

```ts title="express/app.ts"
const limiter = new TokenBucketLimiter(new RedisStore(redis), {
  capacity: 1000,
  refillPerSecond: 20,
});

app.use("/api", rateLimit(limiter));
app.use("/api", apiRoutes);
```

## NestJS guard

```ts title="nestjs/rate-limit/rate-limit.guard.ts"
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
      throw new HttpException(
        { error: "rate_limited", retryAfterSeconds: decision.retryAfterSeconds },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    return true;
  }
}
```

```ts title="nestjs/rate-limit/rate-limit.module.ts"
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { RateLimitGuard } from "./rate-limit.guard";
import { RateLimiter } from "./rate-limiter";
import { RedisStore } from "./redis.store";

@Module({
  providers: [
    {
      provide: RateLimiter,
      useFactory: () =>
        new RateLimiter(new RedisStore(), { capacity: 1000, refillPerSecond: 20 }),
    },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
  exports: [RateLimiter],
})
export class RateLimitModule {}
```

Apply it globally with `APP_GUARD`, or per controller with `@UseGuards(RateLimitGuard)`.

## Redis-backed store

The Lua script performs the entire token-bucket update atomically. The TypeScript wrapper only serializes arguments and interprets the result.

```lua title="redis/token_bucket.lua"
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
redis.call("PEXPIRE", KEYS[1], math.ceil(capacity / refill * 1000))

local retry = 0
if not allowed then retry = math.ceil((cost - tokens) / refill) end
return { allowed and 1 or 0, math.floor(tokens), retry }
```

```ts title="express/redis.store.ts"
import type { CounterStore, Decision } from "./rate-limiter";
import { readFile } from "node:fs/promises";
import type { RedisClientType } from "redis";

export class RedisStore implements CounterStore {
  private script?: string;

  constructor(private readonly client: RedisClientType) {}

  async consume(key: string, cost: number, now: number): Promise<Decision> {
    this.script ??= await readFile(new URL("./token_bucket.lua", import.meta.url), "utf8");
    const [allowed, remaining, retry] = (await this.client.eval(this.script, {
      keys: [key],
      arguments: ["1000", "20", String(now), String(cost)],
    })) as [number, number, number];

    return { allowed: allowed === 1, remaining, retryAfterSeconds: retry };
  }
}
```

## PostgreSQL persistence

PostgreSQL is a poor fit for the hot counter because every request would lock a row. Use it for durable policies and for an audit trail.

```sql title="postgres/rate_limits.sql"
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
```

```ts title="express/policy.repository.ts"
export async function loadPolicy(db: Pool, apiKey: string, route: string) {
  const { rows } = await db.query(
    `SELECT capacity, refill_per_sec
       FROM rate_limit_policies
      WHERE api_key = $1 AND route = $2 AND enabled = true`,
    [apiKey, route]
  );
  return rows[0] ?? null;
}
```

If you must keep quota state in PostgreSQL, use an atomic upsert with `tokens = LEAST(capacity, tokens + refill) - cost` and a `WHERE` guard, then check the affected row count. It works, but it serializes writes on each key.

## MongoDB persistence

MongoDB can hold quota documents with a TTL. The atomic `findOneAndUpdate` with `$inc` implements a fixed-window counter cleanly.

```ts title="mongo/rate-limit.model.ts"
import { Schema, model } from "mongoose";

const QuotaSchema = new Schema({
  key: { type: String, required: true },
  windowStart: { type: Date, required: true },
  count: { type: Number, default: 0 },
  limit: { type: Number, required: true },
});
QuotaSchema.index({ key: 1, windowStart: 1 }, { unique: true });
QuotaSchema.index({ windowStart: 1 }, { expireAfterSeconds: 3600 });

export const Quota = model("Quota", QuotaSchema);
```

```ts title="mongo/rate-limit.store.ts"
import { Quota } from "./rate-limit.model";

export async function consumeFixedWindow(key: string, limit: number, windowMs: number) {
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const doc = await Quota.findOneAndUpdate(
    { key, windowStart },
    { $inc: { count: 1 }, $setOnInsert: { limit } },
    { upsert: true, new: true }
  );
  const allowed = doc.count <= limit;
  return { allowed, remaining: Math.max(0, limit - doc.count), retryAfterSeconds: allowed ? 0 : windowMs / 1000 };
}
```

The unique index on `(key, windowStart)` prevents duplicate documents under concurrent upserts. The TTL index removes old windows automatically.

## Concurrency and edge cases

- **Read-then-write races** — solve with a Lua script, `findOneAndUpdate`, or a conditional upsert.
- **Clock skew** — pass timestamps from one trusted source; do not mix Redis and node clocks.
- **Hot keys** — one abusive key can saturate a Redis shard. Add a local pre-check.
- **Store outage** — fall back to a bounded in-memory limiter and mark the response as degraded.
- **Multi-route limits** — check the most restrictive limit first to fail fast.

## Tests

- Unit-test refill math with fake timers.
- Concurrency-test 1,000 parallel requests against a 100-token bucket; assert exactly 100 are allowed.
- Test that `Retry-After` is positive when denied.
- Test fallback behavior when the store throws.
- Test the Postgres policy loader returns only enabled rows.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Token bucket | Allows bursts | More state than a counter |
| Fixed window | Simple and atomic | Edge bursts |
| Redis hot counter | Fast and shared | Critical dependency |
| PostgreSQL counter | Durable | Row-lock contention |
| Mongo fixed window | Simple atomic upsert | Approximate at boundaries |
| Global guard | Consistent policy | Applies to every route |

## Key takeaways

- Separate the algorithm, the store, and the framework integration.
- Atomicity is the core requirement; the algorithm is the easy part.
- Use Redis for the hot path and a relational database for policy and audit.
- Express middleware and a NestJS guard are thin adapters over the same limiter.

## Next

Read [Design a distributed rate limiter](/topics/design-a-distributed-rate-limiter) for regional quotas and failure policy, then [Design a thread-safe LRU cache](/topics/design-a-thread-safe-lru-cache) for another stateful component.
