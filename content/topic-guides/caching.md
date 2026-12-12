---
topic: caching
title: Caching
summary: Cache-aside in production, how invalidation and stampedes break it, and the exact code to add a cache layer in Express and NestJS.
solutions:
  - question: "What is Caching, in one or two sentences?"
    answer: "Caching stores a copy of expensive data closer to the reader so repeated reads avoid the origin. A cache is a latency and load optimization, not a source of truth."
  - question: "Why does Caching exist? What problem does it solve?"
    answer: "The same read often repeats far more than the data changes. Without a cache, every request pays database or compute cost, and a popular row becomes a bottleneck. A cache turns that repeated cost into a cheap lookup and absorbs traffic spikes."
  - question: "How does Caching work internally?"
    answer: "In cache-aside the application checks the cache first, loads from the source on a miss, then writes the value back with a TTL. A write updates the database and invalidates the key. Eviction and TTL keep memory bounded while the refresh policy controls how stale a hit can be."
  - question: "When would you use Caching, and when would you avoid it?"
    answer: "Use it for read-heavy data that tolerates a bounded delay: catalog pages, permissions, reference data, and computed aggregates. Avoid it for strongly consistent balances, one-off reads, or data whose invalidation you cannot define."
  - question: "What trade-offs does Caching introduce in production?"
    answer: "You gain latency and load reduction, but you accept staleness, a new shared dependency, and a coherence problem. A hot key or a synchronized TTL can stampede the origin, and memory pressure causes early evictions that quietly raise the miss rate."
  - question: "What are common mistakes or misconceptions about Caching?"
    answer: "Caching per-user data under a shared key, setting one TTL for everything, invalidating before the write commits, caching errors, and assuming the cache is durable. Another is measuring only the hit ratio and not the latency of misses."
  - question: "Describe a production scenario involving Caching and how you would handle it."
    answer: "A product page hits the database on every request and p95 rises during a sale. Add cache-aside with a 60-second TTL keyed by product and locale, invalidate on write, and add jitter plus request coalescing so an expiry does not send every request to the primary at once."
codeTabs:
  title: Cache-aside in both frameworks
  tabs:
    - label: Express
      language: ts
      code: |
        import type { NextFunction, Request, Response } from "express";

        type Cache = {
          get<T>(key: string): Promise<T | null>;
          set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
        };

        export function cacheAside(cache: Cache, ttlSeconds = 60) {
          return async (req: Request, res: Response, next: NextFunction) => {
            if (req.method !== "GET") return next();

            const key = `product:${req.params.id}`;
            const cached = await cache.get<unknown>(key);
            if (cached) {
              res.setHeader("X-Cache", "HIT");
              return res.json(cached);
            }

            const sendJson = res.json.bind(res);
            res.json = (body: unknown) => {
              // Never cache an error or a partial response.
              if (res.statusCode < 400) {
                void cache.set(key, body, ttlSeconds);
              }
              return sendJson(body);
            };

            res.setHeader("X-Cache", "MISS");
            next();
          };
        }
    - label: NestJS
      language: ts
      code: |
        import {
          CallHandler,
          ExecutionContext,
          Injectable,
          NestInterceptor,
        } from "@nestjs/common";
        import { Observable, of, tap } from "rxjs";

        @Injectable()
        export class CacheAsideInterceptor implements NestInterceptor {
          constructor(private readonly cache: Cache) {}

          async intercept(
            context: ExecutionContext,
            next: CallHandler
          ): Promise<Observable<unknown>> {
            const req = context.switchToHttp().getRequest();
            if (req.method !== "GET") return next.handle();

            const key = `product:${req.params.id}`;
            const cached = await this.cache.get(key);
            if (cached) return of(cached);

            return next.handle().pipe(
              tap((body) => void this.cache.set(key, body, 60))
            );
          }
        }
---

## What caching changes

Caching moves a copy of the answer next to the reader. The database stays authoritative; the cache is a disposable, faster copy. That single sentence explains both its value and its failure mode: every cache hit is a bet that the copy is still acceptable.

## Cache-aside, step by step

1. Read the cache with a key that includes every dimension that changes the result: tenant, locale, and version.
2. On a hit, return the cached value and record the hit.
3. On a miss, load from the source of truth.
4. Populate the cache with a TTL derived from how stale the data may be.
5. On a write, update the database first, then invalidate or update the key.

```mermaid title="Cache-aside read and write path"
flowchart LR
  Client --> App["Application"]
  App --> Cache[(Cache)]
  Cache -->|miss| DB[(Database)]
  DB --> App
  App -->|populate TTL| Cache
  Write["Write path"] --> DB
  Write -->|invalidate| Cache
```

## Invalidation is the hard part

The cache and the database are two copies of the same fact, so a write must repair both. Invalidate after the commit, not before; otherwise a concurrent read can repopulate the old value. If you update the cache instead of deleting it, two writers can race and leave the older value in place. Deleting the key is safer, and the next read rebuilds it.

## Stampedes and hot keys

When a popular key expires, every concurrent request misses at once and hits the database. Production caches add jitter to TTLs, a short lock or request coalescing so one loader runs, and a stale-while-revalidate path that serves the old value while refreshing in the background. A single hot key that exceeds one node's capacity needs replication or local caching in front.

## Trade-offs and bottlenecks

| Choice | Benefit | Cost |
| --- | --- | --- |
| Short TTL | Bounded staleness | More misses and origin load |
| Long TTL | Higher hit ratio | Staler data and harder invalidation |
| Cache at the edge | Lowest latency | Purging and personalization complexity |
| Application cache | Full control of keys | Shared dependency on the read path |

## Common mistakes

- Caching an error response or an empty result for a long TTL.
- One shared key for personalized data, leaking one user's response to another.
- Reading and writing the cache around an uncommitted transaction.
- Measuring hit ratio without measuring miss latency and origin load.
- Assuming the cache survives a restart.

## Production notes

- Emit `X-Cache: HIT|MISS` and track hit ratio by key space.
- Alert on miss latency and origin QPS, not just memory.
- Cap value size and set an eviction policy you understand.
- Warm critical keys after a deploy instead of waiting for traffic.
- Test the write-then-read race with a deliberate invalidation delay.

## Interview framing

Define it as a disposable copy, then walk the cache-aside loop. Name invalidation and stampede as the two hard problems, give the product-page spike example, and finish with the metrics you would watch: hit ratio, miss latency, and origin load.
