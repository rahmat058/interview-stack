---
title: Design a thread-safe LRU cache
summary: O(1) map plus doubly linked list, TTL eviction, single-flight loading, an Express cache-aside layer, a NestJS provider, and PostgreSQL/MongoDB L2 persistence — with the cold-start stampede and cache-poisoning failures that decide whether it helps.
difficulty: advanced
topic: design-a-thread-safe-lru-cache
catalogTracks: [backend-system-design]
tags: [system-design, lld, lru-cache, concurrency, caching, express, nestjs, postgresql, mongodb]
objectives:
  - Implement O(1) get and put with a hash map and doubly linked list
  - Add TTL and eviction policy without breaking recency order
  - Wrap the cache as Express middleware and a NestJS provider
  - Use PostgreSQL and MongoDB as a second-level cache
  - Recognise stampede, poisoning, and cold-start behaviour in production
---

## Overview

An LRU cache evicts the least recently used entry when it reaches capacity. The classic interview answer is a hash map from key to node plus a doubly linked list ordered by recency: `get` moves a node to the front, `put` inserts or updates at the front, and eviction removes the tail.

The production case in this lesson is the catalogue read path for a checkout service. Product rows live in PostgreSQL: 480,000 SKUs, but a marketing campaign concentrates 70 percent of reads on 400 of them. Twelve API pods each hold a 5,000-entry in-process LRU in front of a Redis cache. At 4,100 requests per second the process-local cache absorbs about 92 percent of reads, and a PostgreSQL query that takes 4 ms never happens.

Two incidents made the difference between "a cache" and "a cache that survives production". The first was a cold start: a rolling deploy replaced all twelve pods within ninety seconds, every local cache was empty, all traffic fell through to Redis and then to PostgreSQL, and the connection pool saturated at 100 of 100 for eleven minutes. The second was quieter and worse: the cache-aside middleware wrapped `res.json` without checking the status code or `Cache-Control`, so a `401` body produced by an expired session was cached for thirty seconds and served, as a `200`, to the next twelve callers of that URL.

Both are design problems you are expected to name in the interview, and both are fixed in the code below.

## What an LRU cache does — and what it does not do

| An LRU cache does | Production use |
| --- | --- |
| Bound memory to a fixed number of entries | A per-process hot set instead of an unbounded `Map` |
| Evict by recency in O(1) | The 400 hot SKUs stay, the long tail churns |
| Serve repeated reads without a network hop | Remove 4 ms of latency from the common path |
| Drop stale entries through a TTL | Product edits become visible without a restart |
| Coalesce concurrent misses | One loader call instead of 200 at cold start |
| Expose hit, miss, and eviction counts | You can prove the cache is doing something |

| An LRU cache does not do by itself | Use instead |
| --- | --- |
| Give every pod a consistent view | Redis or another shared cache |
| Invalidate on a write from another process | Pub/Sub invalidation, a versioned key, or a short TTL |
| Survive a restart | An L2 cache in PostgreSQL or MongoDB |
| Decide what is safe to cache | Explicit per-route policy: no auth, no `no-store`, 2xx only |
| Prevent a stampede when a hot key expires | Single-flight loading and TTL jitter |
| Keep sensitive data out of memory | Redaction before the value reaches the cache |
| Replace a CDN for public assets | A shared edge cache closer to the user |

> [!INFO]
> An LRU cache optimises for *recency*, not for *value*. A 4 KB scan result that is read once displaces eight hot product entries. If your access pattern has heavy-tailed popularity, a segmented or LFU policy keeps the truly hot set and cuts eviction churn; the list mechanics below are the same, only the eviction victim changes.

## Requirements

- `get(key)` returns the value and marks it most recently used, O(1).
- `put(key, value)` inserts or updates, O(1).
- Evict the least recently used entry when capacity is exceeded.
- Support a per-entry TTL.
- Expose hit/miss/eviction metrics.
- Provide a cache-aside integration for HTTP handlers.
- Persist cold entries to PostgreSQL and MongoDB where useful.
- Coalesce concurrent misses for the same key so a cold start does not become a database outage.

## Class design

```mermaid title="LRU cache class design"
classDiagram
  class LRUCache~K,V~ {
    -capacity
    -map
    -head
    -tail
    +get(key) V
    +put(key, value) void
    +delete(key) boolean
    -moveToFront(node) void
    -evict() void
  }
  class Node~K,V~ {
    +key
    +value
    +expiresAt
    +prev
    +next
  }
  class CacheStats {
    +hits
    +misses
    +evictions
  }
  LRUCache --> Node
  LRUCache --> CacheStats
```

The sentinel `head` and `tail` nodes remove edge cases: insertion and removal always operate on non-null neighbors. Without them every `add` and `remove` needs a branch for "the list is empty" or "this is the last node", and those branches are exactly where hand-written LRU code corrupts the list.

## How it works

Two structures are kept in lockstep. The `Map` answers "does this key exist and where is its node" in O(1). The list answers "what was used least recently" by construction: the node after `head` is most recent, the node before `tail` is the eviction victim. Every operation must update both, in the same synchronous block.

```mermaid title="get and put across the map and the recency list"
flowchart TD
  Get[get key] --> Lookup{Map lookup}
  Lookup -->|miss| Miss[Count miss and return undefined]
  Lookup -->|hit| Expired{TTL passed}
  Expired -->|yes| Unlink[Unlink node and delete from map]
  Unlink --> Miss
  Expired -->|no| Front[Detach node and insert after head]
  Front --> Hit[Count hit and return value]
  Put[put key value ttl] --> Exists{Key present}
  Exists -->|yes| Update[Update value and TTL then move to front]
  Exists -->|no| Insert[Insert after head and add to map]
  Insert --> Over{Size above capacity}
  Over -->|yes| Evict[Unlink node before tail and delete from map]
  Over -->|no| Done[Return]
  Evict --> Done
  Update --> Done
```

TTL is a separate concern from recency. Recency decides **what to evict when full**; TTL decides **what is stale**. A cache that conflates them either serves expired values until memory pressure removes them, or evicts fresh entries because a sweeper touched them.

"Thread-safe" in Node.js means something specific. JavaScript execution is single-threaded, so a synchronous `Map` operation cannot interleave. The concurrency problems appear when you add `await`, worker threads, or a shared external cache. Design the class with a synchronous critical section, and document the boundary where real concurrency begins: worker threads get their own cache, and pods get their own cache, so a coherent view requires a shared store.

## Core implementation

```ts tab="Full implementation" group="lru-core" groupTitle="The cache, the stampede guard, and the version people write first"
// shared/lru-cache.ts
interface Node<K, V> {
  key: K;
  value: V;
  expiresAt: number | null;
  prev: Node<K, V> | null;
  next: Node<K, V> | null;
}

export class LRUCache<K, V> {
  private readonly map = new Map<K, Node<K, V>>();
  private readonly head: Node<K, V>;
  private readonly tail: Node<K, V>;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(private readonly capacity: number) {
    if (capacity <= 0) throw new Error("capacity must be positive");
    this.head = { key: null as K, value: null as V, expiresAt: null, prev: null, next: null };
    this.tail = { key: null as K, value: null as V, expiresAt: null, prev: null, next: null };
    this.head.next = this.tail;
    this.tail.prev = this.head;
  }

  get(key: K): V | undefined {
    const node = this.map.get(key);
    if (!node) {
      this.misses += 1;
      return undefined;
    }
    if (node.expiresAt !== null && node.expiresAt <= Date.now()) {
      // Expired is a miss, and the node must leave the list as well as the map.
      this.remove(node);
      this.misses += 1;
      return undefined;
    }
    this.moveToFront(node);
    this.hits += 1;
    return node.value;
  }

  put(key: K, value: V, ttlMs?: number): void {
    const existing = this.map.get(key);
    if (existing) {
      // An update is a use: the refreshed entry must not stay near the tail.
      existing.value = value;
      existing.expiresAt = ttlMs ? Date.now() + ttlMs : null;
      this.moveToFront(existing);
      return;
    }

    const node: Node<K, V> = {
      key,
      value,
      expiresAt: ttlMs ? Date.now() + ttlMs : null,
      prev: null,
      next: null,
    };

    this.map.set(key, node);
    this.addAfterHead(node);

    if (this.map.size > this.capacity) {
      const lru = this.tail.prev;
      if (lru && lru !== this.head) {
        this.remove(lru);
        this.evictions += 1;
      }
    }
  }

  delete(key: K): boolean {
    const node = this.map.get(key);
    if (!node) return false;
    this.remove(node);
    return true;
  }

  stats() {
    return { size: this.map.size, hits: this.hits, misses: this.misses, evictions: this.evictions };
  }

  private moveToFront(node: Node<K, V>) {
    this.detach(node);
    this.addAfterHead(node);
  }

  private addAfterHead(node: Node<K, V>) {
    node.prev = this.head;
    node.next = this.head.next;
    this.head.next!.prev = node;
    this.head.next = node;
  }

  private detach(node: Node<K, V>) {
    // Sentinels guarantee both neighbours exist for any real node.
    node.prev!.next = node.next;
    node.next!.prev = node.prev;
  }

  private remove(node: Node<K, V>) {
    this.detach(node);
    this.map.delete(node.key);
  }
}
```

```ts tab="Single-flight loader" group="lru-core"
// shared/single-flight.ts
// The stampede guard. Without it, 200 concurrent misses on a cold pod call the
// loader 200 times, which is how a rolling deploy becomes a database incident.
export class SingleFlight<V> {
  private readonly inflight = new Map<string, Promise<V>>();

  run(key: string, load: () => Promise<V>): Promise<V> {
    const existing = this.inflight.get(key);
    if (existing) return existing;

    const promise = load().finally(() => {
      // Delete in finally: a rejected load must not pin the key forever.
      this.inflight.delete(key);
    });

    this.inflight.set(key, promise);
    return promise;
  }

  get inFlightKeys() {
    return this.inflight.size;
  }
}
```

```ts tab="Cache-aside loader" group="lru-core"
// shared/read-through.ts
import type { LRUCache } from "./lru-cache";
import type { SingleFlight } from "./single-flight";

export async function readThrough<V>(
  cache: LRUCache<string, V>,
  flight: SingleFlight<V>,
  key: string,
  load: () => Promise<V>,
  ttlMs = 30_000
): Promise<V> {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  // A missing cache entry and an in-flight load are different states. Only the
  // first caller runs load; the rest await the same promise.
  return flight.run(key, async () => {
    const value = await load();
    // TTL jitter: without it, every key written in the same second expires in
    // the same second and the next stampede is perfectly synchronized.
    const jittered = ttlMs + Math.floor(Math.random() * (ttlMs * 0.1));
    cache.put(key, value, jittered);
    return value;
  });
}
```

```ts tab="The version people write first" group="lru-core"
// shared/naive-cache.ts
// Not bounded, not expiring, not coalescing. It looks correct in a unit test
// and becomes a memory leak plus a stampede in production.
const memo = new Map<string, unknown>();

export function naiveGet<T>(key: string): T | undefined {
  return memo.get(key) as T | undefined;
}

export async function naiveLoad<T>(key: string, load: () => Promise<T>): Promise<T> {
  const cached = memo.get(key);
  if (cached !== undefined) return cached as T;

  // Every concurrent caller misses here, so N callers run N loads. And nothing
  // ever removes an entry: the map grows until the pod is OOM-killed.
  const value = await load();
  memo.set(key, value);
  return value;
}
```

> [!WARNING]
> Do not `await` between reading a node and moving it. The whole point of the synchronous critical section is that no other request can observe half-updated list pointers. An `await` inside `get` or `put` can interleave two `put` calls on the same node and produce a cycle in the list, after which every `get` for that key hangs the process in an infinite loop. Keep the cache methods synchronous, and put all I/O outside them.

## Framework integration

The Express layer is the place the poisoning incident happened, so the guard rails are explicit: only `GET`, only anonymous requests, only 2xx responses, and never a response marked `no-store`.

```ts tab="Express" group="lru-integration" groupTitle="Cache-aside in Express and NestJS"
// express/cache.middleware.ts
import type { Request, Response, NextFunction } from "express";
import type { LRUCache } from "../shared/lru-cache";

export function cacheGet(cache: LRUCache<string, unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Never cache a request whose response depends on the caller.
    if (req.method !== "GET" || req.headers.authorization) {
      res.setHeader("X-Cache", "BYPASS");
      return next();
    }

    const key = `GET:${req.originalUrl}`;
    const hit = cache.get(key);
    if (hit !== undefined) {
      res.setHeader("X-Cache", "HIT");
      return res.json(hit);
    }

    res.setHeader("X-Cache", "MISS");

    // Wrap res.json but inspect the outcome before storing it. Caching a 401
    // body or an empty error object is the cheapest way to poison a cache.
    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      const cacheable =
        res.statusCode >= 200 &&
        res.statusCode < 300 &&
        !res.headersSent &&
        res.getHeader("Cache-Control") !== "no-store";

      if (cacheable) cache.put(key, body, 30_000);
      return originalJson(body);
    };

    next();
  };
}

// express/app.ts
// const cache = new LRUCache<string, unknown>(5_000);
// app.get("/api/products/:id", cacheGet(cache), productHandler);
```

```ts tab="NestJS provider" group="lru-integration"
// nestjs/cache/cache.module.ts
import { Module, Global } from "@nestjs/common";
import { LRUCache } from "../../shared/lru-cache";

export const PRODUCT_CACHE = Symbol("PRODUCT_CACHE");

@Global()
@Module({
  providers: [
    {
      provide: PRODUCT_CACHE,
      // One cache per process. A bigger number is not free: 5,000 entries of a
      // few kilobytes is tens of megabytes of heap that the GC must scan.
      useFactory: () => new LRUCache<string, unknown>(5_000),
    },
  ],
  exports: [PRODUCT_CACHE],
})
export class CacheModule {}
```

```ts tab="NestJS service" group="lru-integration"
// nestjs/products/products.service.ts
import { Inject, Injectable } from "@nestjs/common";
import { PRODUCT_CACHE } from "../cache/cache.module";
import type { LRUCache } from "../../shared/lru-cache";
import { ProductsRepository } from "./products.repository";

@Injectable()
export class ProductsService {
  constructor(
    @Inject(PRODUCT_CACHE) private readonly cache: LRUCache<string, unknown>,
    private readonly repository: ProductsRepository
  ) {}

  async findById(id: string) {
    const key = `product:${id}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;

    // Not found responses are not cached here. Negative caching a product that
    // is created a minute later produces a support ticket, not a faster read.
    const product = await this.repository.findById(id);
    if (product) this.cache.put(key, product, 30_000);
    return product;
  }
}
```

For cross-cutting cache behavior, a NestJS interceptor can implement the same cache-aside pattern around controller methods. Keep the cache key explicit; do not derive it from arbitrary request bodies without normalization.

## Second-level persistence

A process-local cache dies with the pod. An L2 cache in PostgreSQL or MongoDB survives a restart and lets a warmed pod skip the origin. The table or collection is a cache, not the source of truth: it can be dropped and rebuilt at any time.

```sql tab="PostgreSQL L2" group="lru-l2" groupTitle="Durable second-level cache"
-- postgres/cache_entries.sql
CREATE TABLE cache_entries (
  cache_key  TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX cache_entries_expiry_idx ON cache_entries (expires_at);
```

```ts tab="PostgreSQL read-through" group="lru-l2"
// express/postgres-cache.ts
import { Pool } from "pg";
import type { LRUCache } from "../shared/lru-cache";

export async function readThrough<T>(
  db: Pool,
  lru: LRUCache<string, T>,
  key: string,
  load: () => Promise<T>,
  ttlSeconds = 30
): Promise<T> {
  const hot = lru.get(key);
  if (hot !== undefined) return hot;

  const { rows } = await db.query(
    `SELECT value FROM cache_entries WHERE cache_key = $1 AND expires_at > now()`,
    [key]
  );
  if (rows[0]) {
    lru.put(key, rows[0].value, ttlSeconds * 1000);
    return rows[0].value;
  }

  const value = await load();
  // Upsert, not insert: two pods computing the same key must not collide.
  await db.query(
    `INSERT INTO cache_entries (cache_key, value, expires_at)
     VALUES ($1, $2, now() + ($3 || ' seconds')::interval)
     ON CONFLICT (cache_key) DO UPDATE
       SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = now()`,
    [key, value, ttlSeconds]
  );
  lru.put(key, value, ttlSeconds * 1000);
  return value;
}
```

```ts tab="MongoDB L2" group="lru-l2"
// mongo/cache-entry.model.ts
import { Schema, model } from "mongoose";

const CacheEntrySchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: "cache_entries", timestamps: true }
);

// TTL index: MongoDB deletes documents once expiresAt has passed. The sweep
// runs about once a minute, so an expired document can still be read unless the
// query also filters on expiresAt.
CacheEntrySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CacheEntry = model("CacheEntry", CacheEntrySchema);

// mongo/cache.repository.ts
export async function readThrough<T>(key: string, load: () => Promise<T>, ttlSeconds = 30) {
  const hit = await CacheEntry.findOne({ key, expiresAt: { $gt: new Date() } }).lean();
  if (hit) return hit.value as T;

  const value = await load();
  await CacheEntry.updateOne(
    { key },
    { $set: { value, expiresAt: new Date(Date.now() + ttlSeconds * 1000) } },
    { upsert: true }
  );
  return value;
}
```

Use a short TTL and a periodic `DELETE FROM cache_entries WHERE expires_at < now()` job. Never let a cache table grow without expiry, and remember that a TTL index on the Mongo side is best-effort: the `$gt: new Date()` filter in the query is what actually stops you serving an expired document.

## Concurrency and production notes

- **Node.js single thread** — synchronous methods are safe; an `await` between list operations is not.
- **Worker threads** — each worker gets its own cache, or use a shared external cache. Do not share a mutable JavaScript object across workers.
- **Cluster mode and pods** — multiple processes have independent caches. Use Redis if a coherent view is required, and expect up to N× the origin load during a rolling deploy.
- **TTL** — check expiry on read; a background sweeper can remove expired nodes to keep memory bounded. The read-time check is what makes correctness independent of the sweeper.
- **Cache stampede** — when a hot key expires, many requests may call the loader. Use a single-flight promise map keyed by cache key.
- **Negative caching** — cache misses briefly, but not for security-sensitive lookups, and never cache a `401`.
- **Warm before traffic.** Load the top N keys at boot behind the readiness probe so a new pod does not accept traffic with an empty cache.
- **Size the cache in bytes, not entries.** Measure the mean serialized value size and set capacity so the heap stays under about 20 percent of the container limit.
- **Invalidate on write.** Delete the key after the database commit and publish an invalidation event so other pods drop their local copy; a TTL alone leaves up to 30 seconds of stale reads.

## Bottlenecks

- **Heap pressure and GC pauses.** A 5,000-entry cache of large objects turns into a major GC every few seconds. Watch heap used, GC pause time, and RSS against the container limit.
- **Cache churn.** If the working set is much larger than capacity, hit ratio collapses and every request pays an eviction. A rising eviction count with a flat hit ratio means the capacity is wrong.
- **Synchronous `res.json` wrapper cost.** Serialization happens once either way, but a cache hit still pays JSON serialization per request; cache the serialized string when values are large and immutable.
- **Single-flight contention.** One slow loader makes every waiter slow. Bound the load with a timeout and fall back rather than accumulating waiters.
- **L2 write amplification.** Every miss writes to PostgreSQL; a million unique keys per hour is a million upserts. Batch, or only write keys above a hit threshold.
- **Redis L2 saturation.** The 400 hot keys map to one Redis shard. A local cache is the fix, and the local cache plus Redis is what the two layers are for.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Map + linked list | True O(1) | More code than a `Map` |
| `Map` re-insertion trick | Short implementation | Relies on JS iteration order and hides the policy |
| In-process cache | Fastest, no network | Not shared across processes |
| Redis cache | Shared and durable | Network hop and a new failure mode |
| PostgreSQL L2 | Durable, queryable | Slower than memory |
| Mongo TTL L2 | Automatic expiry | Eventual cleanup |
| Single flight | One load per key | Waiter latency equals the slowest load |
| Aggressive TTL | Fresh data | More misses and more origin load |
| Long TTL with invalidation | High hit ratio | Needs a reliable invalidation channel |

## Common mistakes

- Caching every `res.json` regardless of status code, so an error body is served as a success.
- Keying on the URL for an authenticated route, which serves one user's data to another.
- Caching a response that carried `Cache-Control: no-store`.
- Using an unbounded `Map` as a cache and calling it an LRU.
- Forgetting to move an updated entry to the front, so a hot key is evicted while cold keys survive.
- Deleting from the `Map` but not unlinking the node, which leaks memory and breaks the list.
- Checking TTL only in a sweeper, so expired values are served between sweeps.
- Skipping single flight, then blaming the database for a cold-start stampede.
- Giving every key the same TTL, so an entire population expires in the same second.
- Deriving the cache key from a request body or a query string without normalization.
- Sizing by entry count while ignoring the mean value size and the container memory limit.
- Sharing one cache object across worker threads.

## Metrics to watch

- **Hit ratio by route and by key family.** A drop after a deploy is a cold-start signal.
- **Evictions per second.** Evictions without a hit-ratio gain mean capacity is below the working set.
- **Heap used, GC pause p99, and RSS against the container limit.** A cache is the most common cause of a memory alert in a Node service.
- **Origin requests per second per key.** The inverse of the hit ratio, and the number the database actually feels.
- **Single-flight waiters and load duration.** Waiters above a few hundred on one key means the loader or the key granularity is wrong.
- **`X-Cache` distribution at the edge and in the app.** HIT, MISS, and BYPASS should all be present; a cache that never reports BYPASS is probably caching auth routes.
- **Stale-read window.** Time between a write and the last pod observing it, measured with a canary key.
- **L2 rows written and expired per minute**, plus table or collection size.

## Verification

- `get` moves an entry to the front; the next eviction removes a different key.
- `put` beyond capacity evicts exactly the least recently used entry.
- Updating an existing key does not change capacity.
- TTL expiry returns `undefined` and removes the node.
- Concurrent `get`/`put` from synchronous code preserves list integrity.
- Single-flight test: 100 parallel misses call the loader once.
- Middleware test: a `401` response is not cached and the next request reaches the handler.

```ts tab="Eviction and TTL" group="lru-tests" groupTitle="Tests that pin down the invariants"
// tests/lru-cache.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { LRUCache } from "../shared/lru-cache";

test("evicts the least recently used key", () => {
  const cache = new LRUCache<string, number>(2);
  cache.put("a", 1);
  cache.put("b", 2);
  cache.get("a");        // a is now most recent, b is the victim
  cache.put("c", 3);

  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.get("a"), 1);
  assert.equal(cache.get("c"), 3);
  assert.equal(cache.stats().evictions, 1);
});

test("an update does not consume capacity", () => {
  const cache = new LRUCache<string, number>(2);
  cache.put("a", 1);
  cache.put("a", 2);
  cache.put("b", 3);

  assert.equal(cache.stats().size, 2);
  assert.equal(cache.get("a"), 2);
});

test("an expired entry is a miss and leaves the list", () => {
  const cache = new LRUCache<string, number>(2);
  cache.put("a", 1, -1); // already expired
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.stats().size, 0);
});
```

```ts tab="Single flight" group="lru-tests"
// tests/read-through.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { LRUCache } from "../shared/lru-cache";
import { SingleFlight } from "../shared/single-flight";
import { readThrough } from "../shared/read-through";

test("100 concurrent misses call the loader once", async () => {
  const cache = new LRUCache<string, string>(100);
  const flight = new SingleFlight<string>();
  let loads = 0;

  const load = async () => {
    loads += 1;
    // Simulate a 20 ms database read so all 100 callers overlap.
    await new Promise((resolve) => setTimeout(resolve, 20));
    return "value";
  };

  const results = await Promise.all(
    Array.from({ length: 100 }, () => readThrough(cache, flight, "product:42", load))
  );

  assert.equal(loads, 1);
  assert.deepEqual(new Set(results), new Set(["value"]));
  assert.equal(flight.inFlightKeys, 0);
});
```

```ts tab="Middleware safety" group="lru-tests"
// tests/cache.middleware.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { LRUCache } from "../shared/lru-cache";
import { cacheGet } from "../express/cache.middleware";

test("an error response is never cached", async () => {
  const cache = new LRUCache<string, unknown>(10);
  const app = express();
  let handlerCalls = 0;

  app.get("/secret", cacheGet(cache), (req, res) => {
    handlerCalls += 1;
    if (req.headers.authorization) return res.status(401).json({ error: "unauthorized" });
    return res.json({ ok: true });
  });

  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const url = `http://127.0.0.1:${port}/secret`;

  const unauthorized = await fetch(url, { headers: { authorization: "Bearer x" } });
  assert.equal(unauthorized.status, 401);

  const publicCall = await fetch(url);
  assert.equal(publicCall.status, 200);
  // The authenticated 401 must not have been replayed as a cached 200.
  assert.equal(handlerCalls, 2);

  server.close();
});
```

## Key takeaways

- The LRU invariant is "hash map plus recency list"; both operations must be O(1).
- Do not `await` inside the list manipulation critical section.
- TTL and eviction are separate concerns: recency decides what to evict, TTL decides what is stale.
- The same cache-aside shape works in Express middleware, a NestJS provider, and an L2 database.
- Cache only what is safe: anonymous, `GET`, 2xx, and not `no-store`.
- Single flight plus TTL jitter is what keeps a cold start from becoming a database outage.

## Next

Read [Design a rate limiter](/topics/design-a-rate-limiter) for another stateful component, and [MongoDB aggregation pipelines](/topics/what-is-the-aggregation-pipeline) for the query side of a cache-backed service.
