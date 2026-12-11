---
title: Design a thread-safe LRU cache
summary: O(1) map plus doubly linked list, TTL eviction, an Express cache-aside layer, a NestJS provider, and PostgreSQL/MongoDB L2 persistence.
difficulty: advanced
topic: design-a-thread-safe-lru-cache
catalogTracks: [backend-system-design]
tags: [system-design, lld, lru-cache, concurrency, express, nestjs, postgresql, mongodb]
objectives:
  - Implement O(1) get and put with a hash map and doubly linked list
  - Add TTL and eviction policy without breaking recency order
  - Wrap the cache as Express middleware and a NestJS provider
  - Use PostgreSQL and MongoDB as a second-level cache
---

## Overview

An LRU cache evicts the least recently used entry when it reaches capacity. The classic interview answer is a hash map from key to node plus a doubly linked list ordered by recency: `get` moves a node to the front, `put` inserts or updates at the front, and eviction removes the tail.

"Thread-safe" in Node.js means something specific. JavaScript execution is single-threaded, so a synchronous `Map` operation cannot interleave. The concurrency problems appear when you add `await`, worker threads, or a shared external cache. Design the class with a synchronous critical section, and document the boundary where real concurrency begins.

## Requirements

- `get(key)` returns the value and marks it most recently used, O(1).
- `put(key, value)` inserts or updates, O(1).
- Evict the least recently used entry when capacity is exceeded.
- Support a per-entry TTL.
- Expose hit/miss/eviction metrics.
- Provide a cache-aside integration for HTTP handlers.
- Persist cold entries to PostgreSQL and MongoDB where useful.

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

The sentinel `head` and `tail` nodes remove edge cases: insertion and removal always operate on non-null neighbors.

## O(1) implementation

```ts title="shared/lru-cache.ts"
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
    node.prev!.next = node.next;
    node.next!.prev = node.prev;
  }

  private remove(node: Node<K, V>) {
    this.detach(node);
    this.map.delete(node.key);
  }
}
```

The critical section is synchronous. Do not `await` between reading a node and moving it; another request could interleave and corrupt the list.

## Express cache-aside layer

```ts title="express/cache.middleware.ts"
import type { Request, Response, NextFunction } from "express";
import type { LRUCache } from "../shared/lru-cache";

export function cacheGet(cache: LRUCache<string, unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = `GET:${req.originalUrl}`;
    const hit = cache.get(key);
    if (hit !== undefined) {
      res.setHeader("X-Cache", "HIT");
      return res.json(hit);
    }

    res.setHeader("X-Cache", "MISS");
    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      cache.put(key, body, 30_000);
      return originalJson(body);
    };
    next();
  };
}
```

```ts title="express/app.ts"
const cache = new LRUCache<string, unknown>(5_000);
app.get("/api/products/:id", cacheGet(cache), productHandler);
```

This wrapper assumes a successful, cacheable response. In production, skip caching errors, non-`GET` methods, and responses with `Cache-Control: no-store`.

## NestJS provider

```ts title="nestjs/cache/cache.module.ts"
import { Module, Global } from "@nestjs/common";
import { LRUCache } from "../../shared/lru-cache";

export const PRODUCT_CACHE = Symbol("PRODUCT_CACHE");

@Global()
@Module({
  providers: [
    {
      provide: PRODUCT_CACHE,
      useFactory: () => new LRUCache<string, unknown>(5_000),
    },
  ],
  exports: [PRODUCT_CACHE],
})
export class CacheModule {}
```

```ts title="nestjs/products/products.service.ts"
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

    const product = await this.repository.findById(id);
    if (product) this.cache.put(key, product, 30_000);
    return product;
  }
}
```

For cross-cutting cache behavior, a NestJS interceptor can implement the same cache-aside pattern around controller methods. Keep the cache key explicit; do not derive it from arbitrary request bodies without normalization.

## PostgreSQL persistence

PostgreSQL can act as an L2 cache for entries that are expensive to recompute but must survive process restarts. The table is a cache, not the source of truth.

```sql title="postgres/cache_entries.sql"
CREATE TABLE cache_entries (
  cache_key  TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX cache_entries_expiry_idx ON cache_entries (expires_at);
```

```ts title="express/postgres-cache.ts"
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

Use a short TTL and a periodic `DELETE FROM cache_entries WHERE expires_at < now()` job. Never let a cache table grow without expiry.

## MongoDB persistence

MongoDB's TTL index is a natural fit for an L2 cache: write documents with `expiresAt`, and let MongoDB remove them.

```ts title="mongo/cache-entry.model.ts"
import { Schema, model } from "mongoose";

const CacheEntrySchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: "cache_entries", timestamps: true }
);

CacheEntrySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CacheEntry = model("CacheEntry", CacheEntrySchema);
```

```ts title="mongo/cache.repository.ts"
import { CacheEntry } from "./cache-entry.model";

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

## Concurrency and TTL

- **Node.js single thread** — synchronous methods are safe; `await` between list operations is not.
- **Worker threads** — each worker gets its own cache, or use a shared external cache. Do not share a mutable JavaScript object across workers.
- **Cluster mode** — multiple processes have independent caches. Use Redis if a coherent view is required.
- **TTL** — check expiry on read; a background sweeper can remove expired nodes to keep memory bounded.
- **Cache stampede** — when a hot key expires, many requests may call the loader. Use a single-flight promise map keyed by cache key.
- **Negative caching** — cache misses briefly, but not for security-sensitive lookups.

## Tests

- `get` moves an entry to the front; the next eviction removes a different key.
- `put` beyond capacity evicts exactly the least recently used entry.
- Updating an existing key does not change capacity.
- TTL expiry returns `undefined` and removes the node.
- Concurrent `get`/`put` from synchronous code preserves list integrity.
- Single-flight test: 100 parallel misses call the loader once.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Map + linked list | True O(1) | More code than a `Map` |
| `Map` re-insertion trick | Short implementation | Relies on JS iteration order |
| In-process cache | Fastest | Not shared across processes |
| Redis cache | Shared and durable | Network hop |
| PostgreSQL L2 | Durable, queryable | Slower than memory |
| Mongo TTL L2 | Automatic expiry | Eventual cleanup |

## Key takeaways

- The LRU invariant is "hash map plus recency list"; both operations must be O(1).
- Do not `await` inside the list manipulation critical section.
- TTL and eviction are separate concerns: recency decides what to evict, TTL decides what is stale.
- The same cache-aside shape works in Express middleware, a NestJS provider, and an L2 database.

## Next

Read [Design a rate limiter](/topics/design-a-rate-limiter) for another stateful component, and [MongoDB aggregation pipelines](/topics/what-is-the-aggregation-pipeline) for the query side of a cache-backed service.
