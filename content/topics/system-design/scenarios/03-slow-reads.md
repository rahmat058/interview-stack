---
title: Slow reads
summary: Add a cache with an explicit TTL, invalidation policy, and stampede protection instead of caching blindly.
difficulty: intermediate
topic: slow-reads
catalogTracks: [backend-system-design]
tags: [scenario, caching, redis, cache-aside, invalidation, stampede]
objectives:
  - Confirm that reads are repetitive enough to cache
  - Choose cache-aside, write-through, or write-behind
  - Handle TTL, invalidation, and stampedes
  - Measure hit rate and stale data risk
---

## Overview

Read-heavy endpoints become slow when the same rows are fetched repeatedly. A cache reduces latency and database load, but it introduces staleness and invalidation complexity. Cache only when the read is expensive and the data tolerates a bounded staleness window.

## Symptom

Reads dominate traffic, the database is at high read utilization, and the same keys appear repeatedly. Latency climbs under load even though the queries are indexed.

## Diagnose first

```mermaid title="Cache decision flow"
flowchart TD
  Read[Slow read] --> Repeat{Repeated keys}
  Repeat -->|no| Optimize[Optimize query or payload]
  Repeat -->|yes| Stale{Staleness tolerated}
  Stale -->|no| Live[Strong read from primary]
  Stale -->|yes| Cache[Cache with TTL]
  Cache --> Invalidate{Updates frequent}
  Invalidate -->|yes| ShortTTL[Short TTL or explicit invalidation]
  Invalidate -->|no| LongTTL[Longer TTL]
```

## Evidence to collect

- Hit-rate potential by key distribution.
- Read-to-write ratio per entity.
- Staleness tolerance from product requirements.
- Current p99 read latency and database load.
- Invalidation events per minute.

## Fix

Use cache-aside with a TTL and explicit invalidation on writes. Protect the hot key with request coalescing.

```ts title="express/products.cache.ts"
export async function getProduct(id: string) {
  const key = `product:${id}`;
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached);

  const product = await db.query("SELECT * FROM products WHERE id = $1", [id]);
  if (!product.rows[0]) {
    await redis.set(key, JSON.stringify(null), { EX: 30 });
    return null;
  }

  await redis.set(key, JSON.stringify(product.rows[0]), { EX: 300 });
  return product.rows[0];
}

export async function updateProduct(id: string, input: ProductInput) {
  await db.query("UPDATE products SET ... WHERE id = $1", [id]);
  await redis.del(`product:${id}`);
}
```

For stampedes, use a single-flight map or a short lock:

```ts title="express/single-flight.ts"
const inFlight = new Map<string, Promise<unknown>>();

export function singleFlight<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = load().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}
```

## Cache strategies

| Strategy | Strength | Cost |
| --- | --- | --- |
| Cache-aside | Simple, resilient | Stale data and stampede |
| Write-through | Fresher reads | Writes wait for cache |
| Write-behind | Fast writes | Data-loss window |
| TTL only | No invalidation code | Bounded staleness |
| Explicit invalidation | Fresher data | More write paths to maintain |

## Prevention

- Set a maximum size and an eviction policy.
- Monitor hit rate, latency, and evictions.
- Warm critical keys after deploy.
- Add a jittered TTL to avoid synchronized expiry.
- Never cache personalized data without a user-scoped key.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Redis cache | Fast shared reads | Another dependency |
| In-process LRU | Lowest latency | Per-process inconsistency |
| Longer TTL | Higher hit rate | More staleness |
| Explicit invalidation | Fresher reads | More code paths |
| Single-flight | Prevents stampede | Slight complexity |

## Key takeaways

- Cache only repetitive, expensive reads with tolerated staleness.
- Always define TTL, max size, and invalidation.
- Protect hot keys from stampedes.
- Measure hit rate before claiming a cache is working.

## Next

Read [Slow file loads](/topics/slow-file-loads) when the payload is media rather than rows.
