---
title: Too many requests
summary: Apply rate limiting at the edge with a shared atomic counter, return clear retry headers, and protect the origin from bursts and abuse.
difficulty: intermediate
topic: too-many-requests
catalogTracks: [backend-system-design]
tags: [scenario, rate-limiting, redis, gateway, 429, abuse]
objectives:
  - Place rate limits at the edge before the application
  - Use an atomic shared counter
  - Return 429 with Retry-After and limit headers
  - Choose limits per key and route without breaking legitimate clients
---

## Overview

Too many requests usually means abuse, a runaway client, or a retry storm. Rate limiting protects availability by rejecting excess traffic early and cheaply. The limit must be enforced atomically across all application nodes.

## Symptom

A single API key, IP, or endpoint dominates traffic. The database or a downstream provider is saturated. Legitimate users see timeouts. Client retries amplify the spike.

## Diagnose first

```mermaid title="Rate-limit placement"
flowchart LR
  Client[Clients] --> Edge[CDN or API gateway]
  Edge -->|allowed| App[Application]
  Edge -->|429| Reject[Reject with Retry-After]
  App --> Redis[(Shared counter)]
  Edge --> Redis
```

Identify the top keys by request volume, the response status distribution, and whether retries are multiplying the load. Add the limiter before the application, not inside the query path.

## Fix

Use a token bucket or sliding window in Redis. The check and decrement must be atomic.

```lua title="redis/rate_limit.lua"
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

```ts title="express/rate-limit.ts"
export function rateLimit(limiter: RateLimiter) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const decision = await limiter.check(req.apiKey ?? req.ip ?? "anonymous");
    res.setHeader("X-RateLimit-Remaining", decision.remaining);
    if (!decision.allowed) {
      res.setHeader("Retry-After", decision.retryAfterSeconds);
      return res.status(429).json({ error: "rate_limited" });
    }
    next();
  };
}
```

## Limit design

- Limit per API key and per route, not just per IP.
- Use stricter limits for expensive endpoints such as search and exports.
- Allow bursts with a token bucket so normal clients are not punished.
- Exempt health checks and internal traffic explicitly.
- Return `Retry-After` and limit headers so clients can back off.

## Prevention

- Add client-side backoff with jitter.
- Alert on 429 rate and on top offenders.
- Keep limits in configuration, not code.
- Review limits after product launches.
- Use a WAF for malicious patterns beyond simple rate limits.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Edge limiter | Protects origin | Another dependency |
| Redis counter | Shared and atomic | Redis availability |
| Local fallback | Survives Redis outage | Approximate limits |
| Strict limits | Strong protection | False positives |
| Per-IP limit | Simple | NAT and shared IP issues |

## Key takeaways

- Enforce limits early and atomically.
- Return actionable 429 responses.
- Limit by key and route, not only by IP.
- Prevent retry storms from clients.

## Next

Read [Read-heavy database](/topics/read-heavy-db) when reads, not abuse, dominate.
