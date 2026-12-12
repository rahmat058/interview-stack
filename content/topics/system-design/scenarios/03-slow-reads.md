---
title: Slow reads
summary: Add a cache with an explicit TTL, an invalidation policy, and stampede protection — and know which reads must never be cached or served stale.
difficulty: intermediate
topic: slow-reads
catalogTracks: [backend-system-design]
tags: [scenario, caching, redis, cache-aside, invalidation, stampede, postgresql, mongodb]
objectives:
  - Confirm that reads are repetitive enough to cache, and compute the hit ratio before building
  - Choose cache-aside, write-through, or write-behind
  - Handle TTL, invalidation, stampedes, and negative caching
  - Measure hit rate, stale-serve rate, and stale data risk
  - Keep price and inventory reads out of caches and replicas that can be stale
---

## Overview

Threadline's product detail page is the hottest read in the system. During a Thursday drop it serves about 1,900 req/s across 1,200 product slugs, and the featured item alone takes 41 percent of that traffic. The page needs the product row, its variant price matrix, and its review summary — three queries that were, before this incident, running on every request against the PostgreSQL primary and a read replica.

On 2026-04-02 the platform did something reasonable and broke the drop. A cache warm job was added to the deploy: at 11:58 it read all 1,200 product rows and wrote them to Redis with a flat `EX 300`. At 12:05, ninety seconds into the drop, all 1,200 keys expired within the same window. Every request that had been a cache hit became a database read at once. The read replica went from 22 percent CPU to 100 percent in under a minute, replica lag climbed to 11 seconds, and product detail p99 went from 41 ms to 1.9 s.

Two smaller mistakes turned a cache-miss storm into a correctness problem. The key was `product:${slug}`, which the currency rollout had quietly changed to `product:${slug}:${currency}` — the warm job only ever wrote the `USD` variant, so 11 of 12 keyspaces had never been warm at all. And because every read went to the replica, an 11-second lag meant the page served 11-second-old prices during a drop where prices change at the top of the hour.

The cache was not the wrong idea. The TTL policy, the key design, the warming strategy, and the stampede guard were all missing. This lesson is what a read cache needs before it is allowed to sit in front of a revenue path.

## What a cache solves — and what it does not solve

A cache is a bet that the same value will be asked for again soon, and that a slightly old answer is acceptable. Both halves of that bet have to be true.

| A cache solves | Why it matters in production |
| --- | --- |
| Repeated reads of the same value | Turn a 12 ms indexed query into a 0.4 ms Redis get |
| Database load from hot keys | The featured product stops being 800 queries per second |
| Latency for geographically spread users | A cache near the request beats a database in one region |
| Traffic spikes and bursts | Absorbs a drop's first sixty seconds without scaling the database |
| Expensive aggregate reads | Review summaries and price matrices stop being recomputed |
| Read/write ratio asymmetry | One write invalidates one key and thousands of reads get cheaper |
| Availability during a slow database | A cached response keeps serving while the primary is busy |

| A cache does not solve | What to reach for instead |
| --- | --- |
| A slow query on a cold key | An index, a rewritten query, or a projection |
| Correctness for money or stock | Read-through with a short lease, or read the primary for the decision |
| Invalidation you never designed | Explicit invalidation after commit, or versioned keys |
| Staleness during a failover | Read-your-writes routing to the primary for post-write reads |
| Unbounded key growth | `maxmemory`, an eviction policy, and TTLs on everything |
| A stampede at TTL expiry | Jitter, request coalescing, and stale-while-revalidate |
| Personalized data | User-scoped keys, or no cache at all |
| Cold-start behavior after a deploy | Controlled warming, or a cache that is allowed to be cold |
| Consistency across services | One owner of the key, and an invalidation event |

> [!INFO]
> Compute the ceiling before you build the cache. If a key is requested 900 times per second from 6 processes, the best case is 900 hits per second and at most 1 miss per process per TTL. The interesting number is not the hit ratio at steady state; it is the miss rate at the moment a popular key expires, because that miss rate is what the database sees.

## Symptom

Reads dominate traffic, the database is at high read utilization, and the same keys appear repeatedly. Latency climbs under load even though the queries are indexed.

The Threadline incident had three distinct phases, and it is worth learning to tell them apart because each has a different fix:

| Phase | Signal | Cause |
| --- | --- | --- |
| Silent cold keyspace | Hit ratio 94 percent overall, 61 percent on the price matrix | Key included `currency`, only one variant was warmed |
| Miss storm | 1,200 keys expired in a 90-second window, replica CPU 22 → 100 percent | Flat TTL with no jitter, synchronized by the warm job |
| Serving stale money | p99 1.9 s, replica lag 11 s, support tickets about wrong prices | Reads for price went to a lagging replica instead of the primary |

None of those three is a "cache is slow" problem. The cache was fast the entire time.

## How it works

Cache-aside is the default pattern and the one worth understanding first. The application reads the cache, falls back to the database on a miss, then writes the result back with a TTL. The database remains the source of truth, and the cache is allowed to be wrong for at most the TTL.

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

Three mechanics decide whether that pattern holds under load:

- **Hit ratio.** `hits / (hits + misses)`. It is only meaningful per key family. A 94 percent global ratio hid a 61 percent ratio on the price matrix, and the price matrix was the expensive query.
- **Expiry synchronization.** Keys written at the same time with the same TTL expire at the same time. A warm job, a deploy, or a batch import is a TTL alignment machine. The fix is jitter on every write, not a longer TTL.
- **Miss amplification.** One expired key is one miss per request. Without coalescing, 400 concurrent requests for the featured product become 400 identical database queries. The database behaves as if the cache did not exist at exactly the moment it matters most.

A fourth mechanic matters for correctness: **where the read goes**. A cache in front of a replica can serve stale data for two independent reasons — the TTL and the replication lag. During the incident the two added up to 11 seconds.

```mermaid title="Miss storm and stale while revalidate"
sequenceDiagram
  participant C as Clients
  participant A as Product handler
  participant R as Redis
  participant D as PostgreSQL
  Note over R: 1200 keys expire in the same 90 seconds
  C->>A: 400 requests for the featured product
  A->>R: GET product key
  R-->>A: miss on every request
  A->>D: 400 identical SELECT queries
  D-->>D: Replica CPU 100 percent
  Note over A: Without coalescing the cache does nothing here
  A->>R: SET with TTL plus jitter
  C->>A: Next request arrives 200 ms later
  A->>R: GET stale value inside the grace window
  R-->>A: Returns stale and marks refresh
  A->>D: One background refresh only
```

## Diagnose first

Answer four questions with data before writing cache code:

1. **Is the read repeated?** Measure distinct keys over a five-minute window. If 1,900 requests touch 1,190 distinct keys, a cache buys almost nothing.
2. **Is the read expensive?** A 0.4 ms primary-key lookup does not need a cache; a 12 ms three-table join does.
3. **What staleness is acceptable, in seconds, per field?** Price, stock, and delivery estimate answer differently, and they must be allowed to answer differently.
4. **What happens at expiry?** Compute the concurrent miss rate for the hottest key. That number, not the hit ratio, sizes the database you need.

## Evidence to collect

- Hit-rate potential by key distribution, and the hit ratio per key family, not in aggregate.
- Read-to-write ratio per entity.
- Staleness tolerance from product requirements, per field.
- Current p99 read latency and database load.
- Invalidation events per minute, and how long after the write they arrive.
- TTL distribution across live keys: if most keys share one TTL, you have a pending stampede.
- Replica lag at the p99, and which reads go to replicas.

## Fix

Use cache-aside with a TTL and explicit invalidation on writes. Protect the hot key with request coalescing. The tabs below show the same pattern over PostgreSQL and over MongoDB, because the shape of the fix is identical while the failure modes differ.

```ts tab="PostgreSQL + Express" group="slowreads-cache" groupTitle="Cache-aside across both stores"
export async function getProduct(id: string) {
  const key = `product:${id}`;
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached);

  const product = await db.query("SELECT * FROM products WHERE id = $1", [id]);
  if (!product.rows[0]) {
    // Negative cache: a 404 that is not cached is a database query forever.
    await redis.set(key, JSON.stringify(null), { EX: 30 });
    return null;
  }

  // jitter(0, 60) is the one-line fix for synchronized expiry. Without it every
  // key written by the 11:58 warm job expired in the same 90-second window.
  await redis.set(key, JSON.stringify(product.rows[0]), { EX: 300 + jitter(60) });
  return product.rows[0];
}

export async function updateProduct(id: string, input: ProductInput) {
  await db.query("UPDATE products SET ... WHERE id = $1", [id]);
  // Delete after the commit, not before: a reader between the delete and the
  // commit would repopulate the cache with the row that is about to change.
  await redis.del(`product:${id}`);
}

function jitter(maxSeconds: number) {
  return Math.floor(Math.random() * maxSeconds);
}
```

```ts tab="MongoDB + NestJS" group="slowreads-cache"
@Injectable()
export class ProductCacheService {
  constructor(
    @InjectModel("Product") private readonly products: Model<Product>,
    @Inject("REDIS") private readonly redis: Redis
  ) {}

  async getBySlug(slug: string, currency: string) {
    // Currency is part of the key only because the price is localized. That
    // decision multiplies the keyspace, so it has to be deliberate.
    const key = `product:${slug}:${currency}:v4`;
    const cached = await this.redis.get(key);
    if (cached) return JSON.parse(cached);

    const doc = await this.products
      .findOne({ slug }, { title: 1, description: 1, priceMinor: 1, media: 1 })
      .lean();

    if (!doc) {
      await this.redis.set(key, JSON.stringify(null), { EX: 30 });
      return null;
    }

    // Same helper as the PostgreSQL tab: the TTL is never a fixed number.
    await this.redis.set(key, JSON.stringify(doc), { EX: 120 + jitter(30) });
    return doc;
  }

  async invalidate(slug: string) {
    // Version-prefixed keys make the sweep trivial: bump the version and let
    // the old generation expire instead of deleting an unknown key set.
    const pattern = `product:${slug}:*`;
    for await (const batch of this.redis.scanIterator({ MATCH: pattern, COUNT: 500 })) {
      if (batch.length > 0) await this.redis.unlink(batch);
    }
  }
}
```

For stampedes, use a single-flight map or a short lock. Single-flight removes duplicate *in-process* work, which is enough for a hot key. A Redis lock is what protects the database when the miss is cold and every process misses at once.

```ts tab="Single flight" group="slowreads-stampede" groupTitle="Three ways to survive a miss storm"
const inFlight = new Map<string, Promise<unknown>>();

export function singleFlight<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = load().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}
```

```ts tab="Redis lock" group="slowreads-stampede"
const RELEASE = `
  if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
  end
  return 0
`;

export async function loadOnce<T>(
  key: string,
  load: () => Promise<T>,
  ttlMs = 5_000
): Promise<T | null> {
  const lockKey = `lock:${key}`;
  const token = crypto.randomUUID();

  const acquired = await redis.set(lockKey, token, "PX", ttlMs, "NX");
  if (!acquired) return null; // Someone else is loading. Serve stale or wait.

  try {
    return await load();
  } finally {
    await redis.eval(RELEASE, 1, lockKey, token);
  }
}
```

```ts tab="Stale while revalidate" group="slowreads-stampede"
// Two TTLs per value: fresh and grace. Inside the grace window the reader gets
// the old value immediately and exactly one refresher is started.
export async function getProductWithGrace(id: string) {
  const key = `product:${id}`;
  const raw = await redis.get(key);
  if (raw) {
    const entry = JSON.parse(raw) as { value: unknown; freshUntil: number };
    if (Date.now() > entry.freshUntil) {
      // Fire and forget. The request returns the stale value immediately and
      // exactly one process wins the lock and refreshes in the background.
      void loadOnce(`${key}:refresh`, () => refresh(id)).catch(() => {});
    }
    return entry.value;
  }

  return refresh(id);
}

async function refresh(id: string) {
  const { rows } = await db.query("SELECT * FROM products WHERE id = $1", [id]);
  const entry = { value: rows[0] ?? null, freshUntil: Date.now() + 300_000 };
  await redis.set(`product:${id}`, JSON.stringify(entry), { EX: 360 });
  return entry.value;
}
```

Keep TTLs short for anything a buyer might act on and long for anything editorial. At Threadline that meant 30 seconds for price and stock on a drop day, 15 minutes for the description and media, and 60 seconds of negative caching for deleted products.

## Production notes

- **Two SLOs, not one.** Track hit ratio and stale-serve rate. A cache with a 99 percent hit ratio that is 11 seconds stale is a correctness incident, not a performance win.
- **Never cache money or stock without a lease.** Price and availability checks that lead to a charge read the primary, or use a short lease with a version so a stale read cannot authorize a sale.
- **Invalidate after the commit, never before.** Publish invalidation through an outbox if the delete must not be missed; a `DEL` that fails silently leaves a stale key until TTL.
- **Version the key, not the payload.** `product:8842:v4` makes a schema change or a bad cache generation a one-line deploy.
- **Warm deliberately, or not at all.** A warm job with a flat TTL is a stampede generator. Warm with jitter, or warm the top 100 keys only and let the long tail be cold.
- **Size memory and set a policy.** `maxmemory` with `allkeys-lru` for a pure cache instance; `noeviction` and an alert for anything that must not disappear.
- **Cap the payload.** A cached 400 KB product blob multiplies Redis bandwidth by request rate; project the fields the page actually needs.
- **Do not cache behind an auth boundary by accident.** Keys must include the scope that made the response different, or a shared cache will serve one user's data to another.

> [!WARNING]
> A per-process single-flight map is not stampede protection for a fleet. Six Node processes each coalesce their own requests, so a cold key still produces six database loads — fine at Threadline's size, catastrophic if the key is a 900 ms report and the process count is forty. Use the in-process map for hot keys and a Redis lock for expensive cold ones. And never let a lock's TTL exceed the request budget: a lock that outlives its worker blocks everyone behind it.

## Bottlenecks

- **Synchronized expiry.** The tell is a periodic latency and database-load spike at a fixed interval that matches your TTL.
- **Miss amplification.** The tell is hundreds of identical queries for one key within a second.
- **Hot key on Redis.** The tell is one shard's CPU and network far above its peers, and `--hotkeys` naming the same key.
- **Large values.** The tell is Redis egress, not ops per second, tracking request rate.
- **Memory eviction.** The tell is `evicted_keys` climbing while hit ratio falls; the cache is now a random subset.
- **Replica lag.** The tell is read p99 rising while the primary is healthy and `pg_last_wal_replay_lsn` trails.
- **Invalidation churn.** The tell is writes that delete the same keys faster than they can be repopulated, so the cache never gets warm.
- **Cold start after deploy.** The tell is a latency spike immediately after every rollout.

## Prevention

- Set a maximum size and an eviction policy.
- Monitor hit rate, latency, and evictions.
- Warm critical keys after deploy, with jitter.
- Add a jittered TTL to avoid synchronized expiry.
- Never cache personalized data without a user-scoped key.
- Route price, stock, and authorization reads to the primary; cache only what a stale answer cannot break.
- Load-test the expiry moment, not the steady state: expire the top ten keys on purpose and watch the database.
- Keep a cache-hit dashboard per key family, and retire keys nobody hits.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Redis cache | Fast shared reads | Another dependency on the read path |
| In-process LRU | Lowest latency | Per-process inconsistency |
| Longer TTL | Higher hit rate | More staleness |
| Explicit invalidation | Fresher reads | More code paths to maintain |
| Single-flight | Prevents stampede | Slight complexity, and it hides errors poorly |
| Stale-while-revalidate | No latency cliff at expiry | A bounded window of stale reads |
| Negative caching | Stops repeated misses on missing rows | Newly created rows stay invisible until TTL |
| Per-currency keys | Correct localized prices | Keyspace multiplied by the currency count |
| Warming on deploy | No cold start | A warm job with a flat TTL creates the stampede it prevents |

## Common mistakes

- Measuring hit ratio globally instead of per key family, so the expensive query hides inside a healthy average.
- Giving every key the same TTL, then warming them all at once.
- Keying a cache without the field that made the response different, such as currency, locale, or tenant.
- Deleting the cache before the database commit and letting a concurrent reader repopulate the old value.
- Treating a per-process `Map` as fleet-wide stampede protection.
- Caching price or stock without a lease and then authorizing a charge from the cached value.
- Reading everything from a replica and calling the resulting staleness a cache problem.
- Leaving `maxmemory` unset so the cache either OOMs or evicts a random subset.
- Negative-caching a miss with a long TTL, so a newly created product is invisible for an hour.
- Caching a 400 KB object because the response happened to be that big.
- Building the cache before confirming the read is repetitive.

## Metrics to watch

- Hit ratio and miss rate per key family, plus distinct keys per minute.
- Misses per second for the top ten keys; this is the stampede detector.
- Stale-serve rate and the age distribution of served values.
- Read latency p50, p95, and p99 split by hit and miss.
- Database queries per second and pool wait, split into cache-driven and write-driven load.
- Replica lag in seconds, and the count of reads served above the lag budget.
- Redis memory, `evicted_keys`, and `expired_keys`.
- Cache warm coverage after each deploy, and the latency curve of the first minute.

## Key takeaways

- Cache only repetitive, expensive reads with tolerated staleness.
- Always define TTL, max size, and invalidation.
- Jitter every TTL; synchronized expiry is the most common self-inflicted cache outage.
- Protect hot keys with request coalescing, and expensive cold keys with a short lock.
- Key the cache by everything that made the response different, and version the key.
- Price, stock, and authorization reads go to the primary, not to a cache or a lagging replica.
- Measure hit rate before claiming a cache is working, and measure stale-serve rate before claiming it is safe.

## Next

Read [Slow file loads](/topics/slow-file-loads) when the payload is media rather than rows, and [Redis in production](/topics/redis) for the eviction, replication, and failover behavior behind this cache.
