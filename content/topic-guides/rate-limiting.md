---
topic: rate-limiting
title: Rate Limiting
summary: Protect a service from abuse and overload with a distributed token bucket, including the atomic Redis script and the Express and NestJS wiring.
solutions:
  - question: "What is Rate Limiting, in one or two sentences?"
    answer: "Rate limiting caps how many requests a caller may make in a window so one client cannot exhaust a shared service. It protects availability and cost, and it turns abuse into a predictable 429 response."
  - question: "Why does Rate Limiting exist? What problem does it solve?"
    answer: "Without a limit, one retry loop, scraper, or compromised token can saturate the database and degrade every other user. A limit keeps latency predictable, enforces fair use across tenants, and gives abuse controls a place to act."
  - question: "How does Rate Limiting work internally?"
    answer: "A counter or token bucket is stored per key, usually in Redis. Each request atomically checks and decrements the allowance; when it is exhausted the server returns 429 with a retry hint. The check must be one atomic operation, or two concurrent requests both spend the same token."
  - question: "When would you use Rate Limiting, and when would you avoid it?"
    answer: "Use it on login, password reset, search, write endpoints, and per-tenant APIs. Avoid hard per-request limits on long-lived streaming connections, and do not use a rate limit as a substitute for authorization or capacity planning."
  - question: "What trade-offs does Rate Limiting introduce in production?"
    answer: "Every request now does a shared-state check, which adds latency and a dependency. Limits that are too tight break legitimate bursts; limits that are too loose do not protect anything. Distributed counters also create hot keys and need a fallback when Redis is unavailable."
  - question: "What are common mistakes or misconceptions about Rate Limiting?"
    answer: "Reading and writing the counter in two steps, limiting globally instead of per tenant or IP, returning 500 instead of 429, forgetting a Retry-After hint, and counting only requests that succeed so failed retries escape the limit."
  - question: "Describe a production scenario involving Rate Limiting and how you would handle it."
    answer: "A retry storm after a deploy sends ten times normal traffic to login. A per-IP and per-account token bucket in Redis rejects excess requests with 429 and Retry-After, the dashboard shows blocked requests by key, and the client honors backoff. Legitimate users see one delayed retry, not an outage."
codeTabs:
  title: A distributed token bucket in both frameworks
  tabs:
    - label: Express
      language: ts
      code: |
        import type { NextFunction, Request, Response } from "express";
        import type { Redis } from "ioredis";

        // Atomic: refill, check, and spend in one round trip.
        const BUCKET = `
          local capacity = tonumber(ARGV[1])
          local refill = tonumber(ARGV[2])
          local now = tonumber(ARGV[3])
          local tokens = tonumber(redis.call("HGET", KEYS[1], "tokens") or capacity)
          local ts = tonumber(redis.call("HGET", KEYS[1], "ts") or now)
          tokens = math.min(capacity, tokens + (now - ts) / 1000 * refill)
          if tokens < 1 then
            redis.call("HSET", KEYS[1], "tokens", tokens, "ts", now)
            return 0
          end
          redis.call("HSET", KEYS[1], "tokens", tokens - 1, "ts", now)
          redis.call("EXPIRE", KEYS[1], 3600)
          return 1
        `;

        export function rateLimit(
          redis: Redis,
          capacity = 20,
          refillPerSecond = 2
        ) {
          return async (req: Request, res: Response, next: NextFunction) => {
            const key = `rl:${req.user?.id ?? req.ip}`;
            const allowed = await redis.eval(
              BUCKET,
              1,
              key,
              capacity,
              refillPerSecond,
              Date.now()
            );

            if (allowed === 0) {
              res.setHeader("Retry-After", "1");
              return res.status(429).json({ error: "Rate limit exceeded" });
            }

            next();
          };
        }
    - label: NestJS
      language: ts
      code: |
        import {
          CanActivate,
          ExecutionContext,
          HttpException,
          HttpStatus,
          Injectable,
        } from "@nestjs/common";

        @Injectable()
        export class RateLimitGuard implements CanActivate {
          constructor(
            private readonly redis: Redis,
            private readonly capacity = 20,
            private readonly refillPerSecond = 2
          ) {}

          async canActivate(context: ExecutionContext): Promise<boolean> {
            const req = context.switchToHttp().getRequest();
            const key = `rl:${req.user?.id ?? req.ip}`;

            const allowed = await this.redis.eval(
              BUCKET,
              1,
              key,
              this.capacity,
              this.refillPerSecond,
              Date.now()
            );

            if (allowed === 0) {
              throw new HttpException(
                "Rate limit exceeded",
                HttpStatus.TOO_MANY_REQUESTS
              );
            }

            return true;
          }
        }
---

## What a rate limiter is for

A rate limiter protects a shared resource from a single caller. It is not a queue, and it is not authorization: it does not decide what a caller may do, only how fast. The right question is "what happens to everyone else if this caller sends ten times more traffic", and the limiter is the answer.

## Algorithms and what they allow

| Algorithm | Burst behavior | State | Use when |
| --- | --- | --- | --- |
| Fixed window | Double burst at the boundary | One counter per window | Simple quotas, tolerant of spikes |
| Sliding window | Smoother, no boundary double burst | Counter plus timestamps | Fairer per-minute limits |
| Token bucket | Allows a burst up to capacity, then a steady rate | Tokens plus refill time | APIs with legitimate bursts |
| Leaky bucket | Smooths to a constant output rate | Queue depth | Protecting a downstream service |

Token bucket is the usual default because real clients are bursty but average out.

## The atomic check

The limiter must read the current allowance, refill it, decide, and write the new value in one operation. Two separate round trips let two concurrent requests both see "allowed" and both pass. A Redis Lua script or a single atomic command closes that race; the script above also sets a TTL so idle keys disappear.

```mermaid title="Token bucket decision per request"
flowchart LR
  Req["Request"] --> Key["Key: tenant or IP"]
  Key --> Lua["Atomic Lua: refill + spend"]
  Lua -->|token available| Allow["Continue to handler"]
  Lua -->|empty| Reject["429 + Retry-After"]
  Allow --> Handler["Business logic"]
  Reject --> Client["Client backs off"]
```

## Where to enforce it

- At the edge for coarse per-IP abuse control.
- At the gateway or service for per-tenant and per-route quotas.
- In the handler for expensive operations such as search or exports.

Apply the limit before the expensive work, and count failed attempts too; otherwise a retry storm of failures is invisible to the limiter.

## Trade-offs and bottlenecks

- The limiter is on the hot path; a slow Redis raises latency for every request.
- A single key for a large tenant becomes a hot shard; shard by route or use local pre-checks.
- Tight limits break legitimate bursts and retries; loosen with capacity rather than removing the limit.
- If the limiter store is down, decide explicitly whether to fail open (availability) or fail closed (protection).

## Common mistakes

- Incrementing and checking in two separate calls.
- Limiting by IP only, which punishes users behind a shared NAT.
- Returning 500 or closing the connection instead of 429 with `Retry-After`.
- Not counting authentication failures, so credential stuffing is unlimited.
- Hard-coding limits without a per-plan or per-tenant configuration.

## Production notes

- Emit blocked-request counts by key and route; alert on sudden changes.
- Include `RateLimit-Limit`, `RateLimit-Remaining`, and `Retry-After` headers.
- Test the limiter under concurrency, not with sequential requests.
- Keep a local fallback so a Redis outage degrades rather than cascades.
- Review limits after major traffic changes; a launch can invalidate them.

## Interview framing

Name the algorithm, then the atomic check and the shared store. Explain the burst-versus-average distinction, the 429 contract, and the fail-open/fail-closed decision. Close with the retry-storm scenario and the metrics you would watch.
