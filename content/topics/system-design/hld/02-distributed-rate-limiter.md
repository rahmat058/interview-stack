---
title: Design a distributed rate limiter
summary: Algorithm trade-offs, an atomic Redis token bucket, regional quota sharing, failure behavior, and PostgreSQL plus MongoDB audit models.
difficulty: advanced
topic: design-a-distributed-rate-limiter
catalogTracks: [backend-system-design]
tags: [system-design, hld, rate-limiting, redis, lua, postgresql, mongodb]
objectives:
  - Compare fixed window, sliding window, token bucket, and leaky bucket
  - Implement an atomic distributed token bucket with Redis and Lua
  - Decide between fail-open and fail-closed behavior
  - Persist policies and audit events in PostgreSQL and MongoDB
---

## Overview

A distributed rate limiter decides whether a request is allowed, given a key such as a user, API key, IP address, or route. Each decision must be fast, atomic, and consistent enough that many API nodes sharing one quota cannot collectively exceed it.

The hard parts are not the counter. They are quota sharing across regions, clock and network failures, hot keys, and choosing whether to reject traffic or admit it when the limiter itself is unhealthy.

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

## Redis key and Lua script

The counter must be read and written in one atomic step. A naïve `GET` then `SET` lets two nodes both observe an old token count and both allow a request.

```lua title="redis/token_bucket.lua"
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

```ts title="express/rate-limit-store.ts"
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
```

## Data model

### PostgreSQL

```sql title="postgres/rate_limits.sql"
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

Use PostgreSQL for the durable policy definition and for audit queries. Do not put the hot counter in PostgreSQL; the row lock would serialize every decision.

### MongoDB

```ts title="mongo/rate-limit-event.model.ts"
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

MongoDB's TTL index is convenient for a short-lived audit stream. If you need joins against users or organizations, prefer PostgreSQL.

## Regional quotas and consistency

- **Global quota** — one Redis key per logical limit. Simple, but every region pays cross-region latency unless the key is replicated.
- **Regional quota** — split the global limit into regional budgets, for example 60% US, 30% EU, 10% APAC. Decisions are local; a region can run out early.
- **Lease or token grants** — a coordinator issues token blocks to each region, and regions refill from the coordinator. This is the best balance for high scale, at the cost of a second layer.

Be explicit about the trade-off: a perfectly global limit needs coordination and latency; a regional limit is fast but can overshoot during uneven traffic.

## Failure handling

- **Redis unavailable** — fall back to a local in-process bucket. For read APIs, fail-open is usually better than an outage. For payments or login, fail-closed may be required.
- **Hot key** — a single abusive key can overload one Redis shard. Add a per-key local pre-check, or shard a single key's budget across N sub-keys.
- **Clock skew** — pass a timestamp from one trusted source and keep node clocks synchronized.
- **Policy refresh failure** — keep the last known good policy; never reject all traffic because the policy service is down.
- **Retry storms** — return `Retry-After` and use jittered client backoff.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Token bucket | Bursts allowed, smooth average | Slightly more state than a counter |
| Fixed window | Trivial and cheap | Edge bursts |
| Redis counters | Fast and shared | Another critical dependency |
| Local fallback | Survives Redis outages | Approximate limits during failure |
| Fail-open | Protects availability | Abuse can slip through |
| Fail-closed | Protects downstream systems | Legitimate users are blocked |

## Common mistakes

- Reading and writing the counter in separate Redis calls.
- Storing the hot counter in PostgreSQL and taking a row lock per request.
- Forgetting to make the decision and the headers come from the same atomic step.
- Treating a rate limiter as a security boundary without also validating input and authenticating callers.
- Returning `429` without `Retry-After`.

## Key takeaways

- The counter belongs in memory; the policy and audit trail belong in durable storage.
- Atomicity is the difference between a limiter and a suggestion.
- Decide fail-open versus fail-closed per route and document it.
- Regional quotas are a latency choice, not a correctness failure.

## Next

Read [Design a rate limiter](/topics/design-a-rate-limiter) for the framework-level implementation in Express and NestJS, then [Design a URL shortener](/topics/design-a-url-shortener) for another read-heavy system.
