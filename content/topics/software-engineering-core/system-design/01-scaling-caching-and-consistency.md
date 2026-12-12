---
title: Scaling, caching, and consistency fundamentals
summary: Scale a Node.js commerce backend from 4k to 40k requests per second — capacity math, load balancing, cache layers and invalidation, read replicas, shard keys, consistent hashing, CAP, PACELC, and the consistency model a product can actually promise.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [system-design, scaling, caching, cdn, sharding, replication, cap, pacelc, consistent-hashing, capacity-planning]
objectives:
  - Explain when to scale up versus scale out, using the numbers that decide it
  - Choose a caching layer, invalidation strategy, TTL, and size bound
  - Reason about replication lag, shard keys, and CAP trade-offs in a concrete failure
  - Place a consistent-hashing ring in a sharded system and size its virtual nodes
---

## Overview

On Black Friday, `shop.example.com` serves 38,000 product reads per second at peak — up from 4,000 on a normal Tuesday. The catalog holds 400,000 SKUs, the `orders` table holds 2.4 million rows and 1.1 TB of history, and one PostgreSQL primary handles every write. At 11:58 the primary saturates: CPU pegged at 100 %, the connection pool hits its 100-connection limit, p99 for `GET /api/v1/products/:id` climbs from 120 ms to 2.4 s, and the mobile app starts showing empty product pages as requests time out.

Nothing in that story is a database bug. It is a capacity story: the read path had no cache tier, every analytics and listing query shared the primary with checkout writes, and the largest table had never been partitioned. The fix arrives in a specific order, because each step changes the numbers for the next:

1. Put products behind Redis and a CDN — 92 % of reads never reach PostgreSQL.
2. Route read-only queries to two replicas and keep the primary for writes.
3. Only then consider sharding, because sharding is the step you cannot undo cheaply.

This lesson is about that ordering, the arithmetic behind it, and the consistency contract you owe the product once a read may come from a cache or a lagging replica.

## What scaling does — and what it does not do

Scaling techniques buy throughput, latency, or availability. Each one also moves a cost somewhere else — usually into consistency, operational surface, or money.

| Technique | What it buys | Where it pays off |
| --- | --- | --- |
| Vertical scaling | Immediate CPU, RAM, and IOPS | Buying time before an architecture change |
| Horizontal scaling | Throughput beyond one machine | Stateless HTTP tiers, workers, consumers |
| Load balancing | Distribution and health-based removal | Any tier with more than one instance |
| CDN and browser cache | Latency and origin offload | Static assets, public product pages |
| Application cache | Sub-millisecond reads, database protection | Hot reads with a tolerable staleness window |
| Read replicas | Read throughput and failover target | Read-heavy workloads, reporting |
| Partitioning | Smaller hot tables, cheaper maintenance | Time-series and append-heavy tables |
| Sharding | Write and storage scale beyond one primary | Multi-tenant data that outgrows one node |
| Consistent hashing | Minimal key movement when nodes change | Caches, sharded stores, sticky routing |

| What it does not do | Use instead |
| --- | --- |
| Make a slow query fast | Indexes, query rewrites, `EXPLAIN ANALYZE` |
| Fix writes to a single hot row | Queue the writes, batch them, or change the data model |
| Give strong consistency from a cache | Read the primary, or use a database with synchronous commit |
| Remove replication lag | Synchronous replication, at the cost of write latency |
| Make cross-shard joins cheap | Denormalized read models or a warehouse |
| Survive a region outage | Multi-region design with explicit failover ownership |
| Replace capacity planning | Load tests at the target rate before the sale |
| Protect against a thundering herd by itself | TTL jitter, request coalescing, circuit breakers |

> [!INFO]
> A read replica does not reduce write load. Every replica still applies the same write stream on its own disk and CPU. If the primary is saturated by writes, adding replicas adds read capacity and *more* replication work, not less write pressure.

## How it works

### Scale up versus scale out

- **Vertical scaling** adds CPU, memory, or disk to one machine. Simple, but has a ceiling and a single point of failure.
- **Horizontal scaling** adds machines behind a load balancer. It requires stateless services, shared storage, and careful session handling.

The decision is arithmetic, not taste. A single 16-vCPU PostgreSQL node with 64 GB of RAM can serve roughly 5,000–10,000 simple indexed reads per second. If the target is 38,000 reads per second, no amount of tuning gets there — you need a cache, replicas, or both. Vertical scaling is right when the bottleneck is one resource, the workload is mostly writes, and the next instance size costs less than a re-architecture.

### Load balancing

Load balancers distribute traffic with round robin, least connections, or hashing. Health checks remove unhealthy nodes. Sticky sessions are a smell; store session state in a shared cache instead.

- **Round robin** is fine for uniform, stateless requests.
- **Least connections** helps when request duration varies widely.
- **Consistent hashing** keeps a key on the same node, which matters for caches and shard routing.
- **L4 versus L7**: L4 balances TCP flows without reading the payload; L7 reads HTTP and can route by path, header, or cookie, and can retry idempotent requests.

### Capacity math before the sale

Run the numbers before touching architecture. This is the table that turned the incident above into a plan:

| Quantity | Value | Consequence |
| --- | --- | --- |
| Peak product reads | 38,000 rps | Far above one primary's read ceiling |
| Catalog size | 400,000 SKUs, ~8 KB each | 3.2 GB hot set, fits comfortably in Redis |
| Cache hit ratio at 5-minute TTL | 92 % | ~3,000 rps still reach PostgreSQL |
| Reads per replica | ~1,500 rps | Two replicas sit at 30 % utilization |
| Order writes at peak | 900 rps | Primary keeps headroom for checkout |
| Session state | 350,000 concurrent | Must live in Redis, not in process memory |
| Log and event volume | 40 GB/day | Retention and disk alerts, not scaling |

If the hit ratio were 60 %, the database would still take 15,000 rps and the plan would fail. Cache efficiency is a capacity input, not an afterthought.

### Caching

Caching trades freshness and memory for latency and load. Common layers:

- **Browser cache** — HTTP headers, ETags.
- **CDN** — static assets and cacheable responses at the edge.
- **Application cache** — Redis or an in-process LRU.
- **Database cache** — buffer pool and materialized views.

Invalidation strategies: TTL, write-through, write-behind, and explicit purge. Cache-aside is the most common: read the cache, load from the database on a miss, then populate. Always set a TTL and a maximum size.

| Layer | Typical TTL | Invalidation | Failure if misconfigured |
| --- | --- | --- | --- |
| Browser | Minutes to a year, fingerprinted assets | Content-hash filenames | Users pin an old bundle |
| CDN | Seconds to hours | Purge API or versioned path | Stale prices for hours |
| Redis | Seconds to minutes | Delete after commit | Stale reads after a write |
| In-process LRU | Milliseconds to seconds | Short TTL only | Per-node divergence |

Every cache needs three numbers written down: TTL, maximum size, and the acceptable staleness window. A cache with no bound is a memory leak with a latency benefit.

### Replication and sharding

- **Replication** copies data to read replicas. It improves read throughput and availability, but adds replication lag. Reads that must be fresh go to the primary.
- **Sharding** splits data across nodes by a shard key. It improves write throughput and storage, but cross-shard joins and transactions become expensive.
- **Partitioning** splits one table by range, list, or hash inside one database.

Choose a shard key with high cardinality and even distribution. A hot key or a monotonically increasing key creates hotspots.

| Key shape | Distribution | Failure |
| --- | --- | --- |
| `user_id` | Even with enough users | Cross-user reports need a read model |
| `order_id` UUID | Even, but no locality | Every user timeline fans out to all shards |
| `created_at` | Range scans are cheap | All writes land on the newest shard |
| `tenant_id` | Even across tenants | One large tenant becomes a hot shard |
| `status` | A handful of values | Guaranteed hotspots |

Replication lag is the tax on read scaling. On a busy primary it is usually 20–200 ms, but a long analytical query, a bulk backfill, or a replica restart can push it past several seconds. Anything a user just wrote must be read from the primary — or from a replica pinned to that user's session.

### Consistent hashing

A consistent-hashing ring maps keys and nodes to the same circular space. Adding or removing a node moves only a fraction of keys, unlike `hash % N`, which remaps almost everything when `N` changes. Virtual nodes improve balance.

With `N` nodes and `V` virtual nodes each, adding one node moves roughly `1/(N+1)` of the keyspace instead of nearly all of it. With 100 virtual nodes per shard, the load imbalance across shards is typically within a few percent; with one point per node, the distribution can be off by 2–3×.

```mermaid title="Scale-out request path"
flowchart TD
  Client[Clients] --> DNS[DNS]
  DNS --> LB[Load balancer]
  LB --> App1[App node 1]
  LB --> App2[App node 2]
  LB --> App3[App node 3]
  App1 --> Cache[(Redis)]
  App2 --> Cache
  App3 --> Cache
  App1 --> Primary[(Primary DB)]
  Primary --> Replica1[(Read replica)]
  Primary --> Replica2[(Read replica)]
```

```mermaid title="Key to ring segment to node"
flowchart LR
  Key[product 42] --> Hash[Hash to 32-bit point]
  Hash --> Ring[Ring of 0 to 2^32]
  Ring --> Seg1[Segment A owns this range]
  Seg1 --> N1[Cache node 1]
  Ring --> Seg2[Other segment]
  Seg2 --> N2[Cache node 2]
  N1 --> VN[100 virtual nodes per node]
  N2 --> VN
```

### CAP and consistency models

CAP says that during a network partition you must choose consistency or availability. PACELC extends it: even without a partition, there is a latency-versus-consistency trade-off.

| Model | Guarantee | Example |
| --- | --- | --- |
| Strong | Reads see the latest committed write | Single-node relational transaction |
| Read-your-writes | A client sees its own writes | Session-pinned replica |
| Eventual | Replicas converge over time | Multi-region cache or DNS |
| Monotonic reads | A client never goes backward in time | Sticky replica |

Name the guarantee the product needs. "Eventually consistent" is not an apology; it is a contract with a convergence window.

In the checkout flow the answer is usually mixed, and that is fine as long as it is explicit: cart contents may be eventually consistent for a second; the stock decrement and the payment authorization must be strongly consistent inside one transaction; the order-confirmation email may lag by minutes.

> [!WARNING]
> Reading from a replica immediately after a write is the most common scaling bug in production. The user updates their shipping address, the next page load hits a replica 80 ms behind, and the old address appears — so the user saves again, and again. Pin the session to the primary for a short window after a write, or return the updated object from the write response and never re-read it.

## Scaling implementation

The ring below is deliberately split into a naive version and an optimized one. Both are correct at small sizes; only one survives a node removal with predictable tail latency.

```ts tab="Naive" group="ring" groupTitle="Consistent hashing: first version and the one that holds up"
import { createHash } from "node:crypto";

function hash(value: string) {
  return parseInt(createHash("md5").update(value).digest("hex").slice(0, 8), 16);
}

export class HashRing {
  private nodes: Array<{ hash: number; name: string }> = [];

  add(name: string, virtualNodes = 100) {
    for (let i = 0; i < virtualNodes; i += 1) {
      this.nodes.push({ hash: hash(`${name}#${i}`), name });
    }
    this.nodes.sort((a, b) => a.hash - b.hash);
  }

  get(key: string): string | undefined {
    const point = hash(key);
    // Linear scan: O(n) in virtual nodes, which is 100 per node by default.
    return this.nodes.find((node) => node.hash >= point)?.name ?? this.nodes[0]?.name;
  }
}
```

```ts tab="Optimized" group="ring"
import { createHash } from "node:crypto";

function hash(value: string) {
  return parseInt(createHash("md5").update(value).digest("hex").slice(0, 8), 16);
}

export class HashRing {
  private ring: Array<{ point: number; node: string }> = [];

  constructor(
    private readonly virtualNodes = 150 // ~1.5% imbalance with 8 nodes
  ) {}

  add(node: string) {
    for (let i = 0; i < this.virtualNodes; i += 1) {
      this.ring.push({ point: hash(`${node}#${i}`), node });
    }
    this.ring.sort((a, b) => a.point - b.point);
  }

  remove(node: string) {
    // Only ~1/(N+1) of keys move; the rest keep their owner.
    this.ring = this.ring.filter((entry) => entry.node !== node);
  }

  get(key: string): string | undefined {
    if (this.ring.length === 0) return undefined;
    const point = hash(key);

    // Binary search for the first clockwise point instead of scanning.
    let low = 0;
    let high = this.ring.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.ring[mid].point < point) low = mid + 1;
      else high = mid;
    }

    // Past the last point, wrap around to the first.
    return this.ring[low].point >= point
      ? this.ring[low].node
      : this.ring[0].node;
  }
}
```

```sql tab="PostgreSQL" group="shard" groupTitle="Where the shard boundary lives"
-- Range partitioning keeps the hot recent window small and cheap to vacuum.
CREATE TABLE orders (
  id          UUID NOT NULL,
  user_id     UUID NOT NULL,
  total_minor BIGINT NOT NULL CHECK (total_minor > 0),
  status      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
) PARTITION BY RANGE (created_at);

CREATE TABLE orders_2026_01 PARTITION OF orders
  FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
CREATE TABLE orders_2026_02 PARTITION OF orders
  FOR VALUES FROM ('2026-02-01') TO ('2026-03-01');

-- Every hot query filters on user_id first, so the index is usable per partition.
CREATE INDEX orders_user_created_idx ON orders (user_id, created_at DESC);

-- Past one primary, shard by user_id with Citus or route in the application.
-- Range partitioning solves table size, not write throughput.
```

```js tab="MongoDB" group="shard"
// A hashed shard key spreads writes evenly across shards.
sh.enableSharding("shop");
sh.shardCollection("shop.orders", { userId: "hashed" });

// A compound key keeps one product's reviews together while still hashing.
sh.shardCollection("shop.reviews", { productId: "hashed", createdAt: 1 });

// The shard key must be in the query, or mongos broadcasts to every shard.
db.orders.createIndex({ userId: 1, createdAt: -1 });

db.orders.find({ userId: "u_42", status: "paid" }).sort({ createdAt: -1 }).limit(20);
```

```ts tab="Express" group="readpath" groupTitle="Routing reads to a replica and writes to the primary"
import express from "express";
import { Pool } from "pg";
import Redis from "ioredis";

const primary = new Pool({ connectionString: process.env.PRIMARY_URL, max: 20 });
const replica = new Pool({ connectionString: process.env.REPLICA_URL, max: 20 });
const redis = new Redis(process.env.REDIS_URL!);

export const app = express();

app.get("/api/v1/products/:id", async (req, res) => {
  const key = `shop:product:${req.params.id}:v3`;

  const cached = await redis.get(key);
  if (cached) {
    // Public catalog pages tolerate a short stale window at the edge.
    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
    return res.type("json").send(cached);
  }

  const { rows } = await replica.query(
    `SELECT id, title, price_minor, stock FROM products WHERE id = $1`,
    [req.params.id]
  );

  if (!rows[0]) return res.status(404).json({ error: "product_not_found" });

  await redis.set(key, JSON.stringify(rows[0]), "EX", 300 + Math.floor(Math.random() * 60));
  res.json(rows[0]);
});

app.patch("/api/v1/products/:id", async (req, res) => {
  // Writes always take the primary, and the response is the fresh row.
  const { rows } = await primary.query(
    `UPDATE products SET title = $2 WHERE id = $1 RETURNING id, title`,
    [req.params.id, req.body.title]
  );
  if (!rows[0]) return res.status(404).json({ error: "product_not_found" });

  // Delete after commit; never before, or a reader repopulates the old row.
  await redis.del(`shop:product:${req.params.id}:v3`);
  res.json(rows[0]);
});
```

```ts tab="NestJS" group="readpath"
import { Inject, Injectable, Module } from "@nestjs/common";
import { Pool } from "pg";

export const PRIMARY_POOL = "PRIMARY_POOL";
export const REPLICA_POOL = "REPLICA_POOL";

@Module({
  providers: [
    {
      provide: PRIMARY_POOL,
      useFactory: () => new Pool({ connectionString: process.env.PRIMARY_URL, max: 20 }),
    },
    {
      provide: REPLICA_POOL,
      useFactory: () => new Pool({ connectionString: process.env.REPLICA_URL, max: 20 }),
    },
  ],
  exports: [PRIMARY_POOL, REPLICA_POOL],
})
export class DatabaseModule {}

@Injectable()
export class ProductsService {
  constructor(
    @Inject(REPLICA_POOL) private readonly replica: Pool,
    @Inject(PRIMARY_POOL) private readonly primary: Pool
  ) {}

  async findOne(id: string) {
    const { rows } = await this.replica.query(
      `SELECT id, title, price_minor, stock FROM products WHERE id = $1`,
      [id]
    );
    return rows[0] ?? null;
  }

  async update(id: string, title: string) {
    const { rows } = await this.primary.query(
      `UPDATE products SET title = $2 WHERE id = $1 RETURNING id, title`,
      [id, title]
    );
    return rows[0] ?? null;
  }
}
```

Two details in that code carry most of the production safety: the TTL is jittered so 400,000 keys do not expire in the same second, and the cache delete happens after the database commit rather than before it.

## Production notes

- **Warm the cache before the event.** A cold 400,000-key catalog at 38,000 rps stampedes the primary in seconds. Run a warm-up job against the top 10 % of SKUs and keep the rest cache-aside.
- **Set cache bounds explicitly.** `maxmemory` plus `allkeys-lru` for a pure cache; `noeviction` for anything coordination-related.
- **Give the connection pool a queue limit.** A 100-connection pool with an unbounded wait queue turns a slow database into an out-of-memory error. Fail fast with a short `connectionTimeoutMillis`.
- **Pin reads to the primary after a write for 1–2 seconds**, or return the written row so the client never re-reads.
- **Use `statement_timeout` on replicas too.** Analytics queries are how replicas fall behind.
- **Run replicas in different availability zones** and test promotion, not just creation.
- **Version your cache keys.** Bumping `v3` to `v4` invalidates everything without a mass delete or a `KEYS` scan.

## Bottlenecks

- **Primary write throughput.** WAL fsync and lock contention cap writes long before CPU looks busy.
- **Replication lag.** A long query or a replica restart turns "read scaling" into stale reads.
- **Cache hit ratio collapse.** A deploy that changes key shapes effectively empties the cache.
- **Connection pool exhaustion.** More app replicas do not help if the database allows 100 connections.
- **Hot shard.** A celebrity user, a single tenant, or a time-based key puts one node at 100 %.
- **Cross-shard fan-out.** A query without the shard key broadcasts to every shard and multiplies latency.
- **Load balancer limits.** New connections per second and TLS handshakes, not bandwidth, are usual ceilings.
- **CDN cache key cardinality.** Cookies or query strings in the cache key destroy the hit ratio.
- **Single-threaded Redis shard.** One big key operation blocks every client on that shard.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Read replicas | Scale reads easily | Replication lag and stale reads |
| Sharding | Scale writes and storage | Cross-shard complexity, hard to reverse |
| Aggressive caching | Very fast reads | Stale data and invalidation work |
| Multi-region | Low latency and resilience | Consistency and cost |
| Consistent hashing | Minimal key movement | Ring management and imbalance risk |
| Vertical scaling | No code change | A ceiling and a bigger single point of failure |
| Sticky sessions | No shared state to build | Uneven load and painful deploys |
| Partitioning | Smaller hot tables | Application must filter on the partition key |

## Common mistakes

- Sharding before adding indexes, replicas, and caching.
- Choosing a low-cardinality shard key.
- Forgetting replication lag when reading immediately after a write.
- Caching without a TTL or size limit.
- Treating CAP as "pick two" without naming the partition scenario.
- Adding replicas to fix write saturation.
- Sizing the cache from the whole dataset instead of the hot set.
- Sharing one Redis instance between cache traffic and job queues.
- Counting on a CDN while cookies or `Vary` headers fragment the cache.

## Metrics to watch

- Cache hit ratio by key family; a 5-point drop is a database incident waiting to happen.
- Database read and write QPS per node, plus connection pool saturation and wait time.
- Replica lag in seconds, and `pg_stat_replication` state.
- p50, p95, and p99 latency split by cache hit, cache miss, and replica read.
- Shard balance: rows, size, and IOPS per shard, with the p99 across shards.
- CDN hit ratio and origin request rate.
- Error budget for `5xx` and timeouts at the load balancer.
- Queue depth on any write-buffering path.

## Key takeaways

- Scale vertically first, then cache and replicate, then shard.
- Cache with an explicit invalidation policy and a bound.
- Replication buys reads; sharding buys writes and storage.
- State the consistency guarantee the product actually needs.
- Do the capacity math from peak rps, hit ratio, and hot-set size before choosing architecture.
- Keep consistent hashing for key placement and virtual nodes for balance.

## Next

Read [Queues, rate limiting, and idempotency](/topics/queues-rate-limiting-and-idempotency) for the asynchronous side of scaling.
