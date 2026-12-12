---
title: Redis in production
summary: Operate Redis as the fast path for a Node.js commerce system — what Redis does and does not do, data structures, cache-aside and invalidation, sessions, carts, rate limits, locks, Streams, persistence, replication, Sentinel, Cluster, eviction, and the metrics that explain latency and memory pressure.
difficulty: advanced
topic: redis
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [redis, caching, sessions, rate-limiting, distributed-locks, streams, nodejs, high-availability]
objectives:
  - Separate Redis workloads from the durable source of truth
  - Choose data structures, key shapes, and TTLs for real access patterns
  - Apply cache-aside, invalidation, and stampede protection without stale reads
  - Run sessions, carts, rate limits, locks, and Streams from Express and NestJS
  - Diagnose memory pressure, hot keys, eviction, replication lag, and failover
---

## Overview

Redis is an in-memory data store with network access, rich data structures, and sub-millisecond operations. In a Node.js system it usually sits beside a durable database rather than replacing it: PostgreSQL or MongoDB owns the record, Redis owns the fast path, ephemeral state, and coordination.

The real life example in this lesson is an e-commerce platform at `shop.example.com`. PostgreSQL stores orders, inventory, and product prices. MongoDB stores product reviews and flexible content documents. Redis holds the product cache, sessions, carts, login rate limits, inventory locks, and the order event stream. The application runs as Express or NestJS behind Nginx. The design goal is to keep p99 reads under 10 ms, survive a Redis node failure without losing orders, and avoid the classic failure modes: stale cache, stampedes, hot shards, eviction, and a lock that outlives its owner.

## What Redis does — and what it does not do

Redis is a shared in-memory data structure server. It is exceptionally good at small, fast operations over keys. It is not a general-purpose relational database and it is not a consensus system.

| Redis does | Production use |
| --- | --- |
| Strings, hashes, lists, sets, sorted sets, bitmaps, HyperLogLog, geospatial indexes | Cache entries, counters, carts, queues, rankings, presence |
| TTL and expiration | Sessions, caches, idempotency keys, short-lived locks |
| Pipelining and Lua scripts | Atomic multi-step operations without round trips |
| `MULTI`/`EXEC` and `WATCH` | Optimistic transactions on a single instance |
| Pub/Sub | Fire-and-forget notifications such as cache invalidation |
| Streams and consumer groups | Durable-ish event processing with acknowledgements |
| RDB snapshots and AOF | Restartability and bounded data loss |
| Async replication, Sentinel, and Cluster | Read scaling and automatic failover |
| ACLs and TLS | Access control and encrypted connections |
| Keyspace notifications | Side-channel notifications, never a reliable queue |

| Redis does not do by itself | Use instead |
| --- | --- |
| Serve as the durable system of record for money or inventory | PostgreSQL or MongoDB, with Redis as a cache |
| Joins, ad hoc SQL, and relational integrity | PostgreSQL |
| Strong consistency across a failover | A consensus database; Redis replication is asynchronous |
| Cross-slot multi-key transactions in Cluster | Hash tags to colocate keys, or a single shard |
| Large datasets at low cost | A disk-backed database; RAM is the expensive tier |
| Guaranteed delivery with Pub/Sub | Streams with consumer groups, or a real broker |
| Full-text or vector search in core Redis | RediSearch module or a search engine |
| Long-running analytics queries | A warehouse or read replica of the primary database |
| Automatic resharding without operational care | A managed Redis service or a planned Cluster migration |
| Safe locks without application fencing | A database constraint plus a fencing token |

> [!INFO]
> Redis executes commands on one thread per shard. A single slow `KEYS`, huge `HGETALL`, or large `DEL` blocks every other client on that shard. The event loop is fast because commands are small, not because it can absorb arbitrary work.

## The production architecture

```mermaid title="Redis beside the durable databases"
flowchart TD
  Client[Browser] --> Edge[Nginx edge]
  Edge --> API[Express or NestJS API]
  API --> Redis[(Redis Cluster)]
  API --> PG[(PostgreSQL primary)]
  API --> MG[(MongoDB replica set)]
  Redis --> R1[Shard 1 primary and replica]
  Redis --> R2[Shard 2 primary and replica]
  Redis --> R3[Shard 3 primary and replica]
  API --> Stream[Order stream consumers]
  Stream --> Worker[Background worker]
  Worker --> Redis
  Worker --> PG
```

Redis Cluster partitions the keyspace into 16,384 hash slots. Each key maps to a slot with CRC16, and each primary owns a range of slots. Replicas follow their primary asynchronously. A client that asks the wrong shard receives a `MOVED` redirect; a well-configured client library caches the slot map and routes directly.

```mermaid title="Key to hash slot to shard"
flowchart LR
  Key[shop:product:42:v3] --> CRC[CRC16 key]
  CRC --> Slot[Slot 0 to 16383]
  Slot --> Owner{Slot owner}
  Owner -->|0 to 5460| P1[Primary 1]
  Owner -->|5461 to 10922| P2[Primary 2]
  Owner -->|10923 to 16383| P3[Primary 3]
  P1 --> R1[Replica 1]
  P2 --> R2[Replica 2]
  P3 --> R3[Replica 3]
```

Use a managed Redis service (ElastiCache, Azure Cache, MemoryDB, Upstash) unless you need control over modules, persistence, or network placement. Managed services handle failover and patching, but you still own key design, memory policy, and workload isolation.

## Data structures and key design

Pick the structure that matches the operation, not the one that is easiest to serialize. A JSON blob in a string is convenient until two writers need to update different fields.

| Structure | Best at | Watch out for |
| --- | --- | --- |
| String | Cached documents, counters, locks, idempotency keys | Whole-value rewrites; large blobs |
| Hash | Objects with independently updated fields, carts, sessions | Huge hashes block readers; no expiry per field |
| List | Recent items, simple queues | Middle inserts are O(N); no consumer groups |
| Set | Membership, unique tags, deduplication | Large sets are expensive to read whole |
| Sorted set | Rankings, time-ordered indexes, rate windows | Memory grows with every member |
| Stream | Append-only events, consumer groups, replay | Trimming policy and pending-entry cleanup |
| Bitmap / HyperLogLog | Presence and approximate cardinality | Approximate results; not for exact counts |

```redis tab="String and counter" group="structures" groupTitle="Core data structures"
SET shop:product:42:v3 '{"title":"Keyboard","priceMinor":12900}' EX 300
GET shop:product:42:v3

INCR shop:product:42:views
EXPIRE shop:product:42:views 3600

SET shop:idem:checkout:token-123 1 NX EX 86400
```

```redis tab="Hash" group="structures"
HSET shop:cart:{user:42} SKU-1 1 SKU-2 3
HINCRBY shop:cart:{user:42} SKU-1 2
HGETALL shop:cart:{user:42}
EXPIRE shop:cart:{user:42} 2592000
```

```redis tab="List and Set" group="structures"
LPUSH shop:recent:{user:42} product:9
LTRIM shop:recent:{user:42} 0 19

SADD shop:coupon:SUMMER eligible:42 eligible:43
SISMEMBER shop:coupon:SUMMER eligible:42
```

```redis tab="Sorted set" group="structures"
ZADD shop:leaderboard:2026 1200 user:42 980 user:7
ZREVRANGE shop:leaderboard:2026 0 9 WITHSCORES
ZINCRBY shop:leaderboard:2026 25 user:42
```

```redis tab="Stream" group="structures"
XADD shop:stream:orders MAXLEN ~ 100000 * orderId o_123 status paid
XGROUP CREATE shop:stream:orders orders $ MKSTREAM
XREADGROUP GROUP orders worker-1 COUNT 10 BLOCK 5000 STREAMS shop:stream:orders >
XACK shop:stream:orders orders 1699999999999-0
```

Key naming should encode the domain, the entity, the version, and the scope: `shop:product:42:v3`, `shop:cart:{user:42}`, `shop:sess:<sid>`, `shop:rate:login:<ip>:<window>`. The version segment makes deploy-time invalidation trivial: bump `v3` to `v4` and let the old keys expire.

In Cluster, multi-key operations must stay in one slot. A hash tag in braces pins related keys together: `{user:42}` in every cart key means the cart, its item counts, and its lock all land on the same shard.

> [!WARNING]
> Do not put a timestamp or random suffix in a key that must be colocated with another key. `shop:cart:{user:42}:2026-12-12` and `shop:cart:{user:42}:lock` share `{user:42}` and are colocated; `shop:cart:user:42` and `shop:cart:lock:42` are not. Cross-slot scripts and transactions fail with `CROSSSLOT`.

## Caching patterns and invalidation

Cache-aside is the default. The application reads Redis, falls back to the database on a miss, then writes the result back with a TTL. The database remains the source of truth.

```mermaid title="Cache-aside read and write"
sequenceDiagram
  participant A as API
  participant R as Redis
  participant D as PostgreSQL
  A->>R: GET product 42
  alt cache hit
    R-->>A: cached product
  else cache miss
    A->>D: SELECT product 42
    D-->>A: row
    A->>R: SET product 42 EX 300
  end
  A->>D: UPDATE product 42
  D-->>A: committed
  A->>R: DEL product 42
```

```ts tab="Express + PostgreSQL" group="caching" groupTitle="Cache-aside in both frameworks"
import Redis from "ioredis";
import { Pool } from "pg";

const redis = new Redis(process.env.REDIS_URL!);
const db = new Pool({ connectionString: process.env.DATABASE_URL });

export async function getProduct(id: string) {
  const key = `shop:product:${id}:v3`;
  const cached = await redis.get(key);
  if (cached) return cached === "null" ? null : JSON.parse(cached);

  const { rows } = await db.query(
    `SELECT id, title, price_minor, stock FROM products WHERE id = $1`,
    [id]
  );

  if (!rows[0]) {
    // Negative cache stops random ids from hitting the database forever.
    await redis.set(key, "null", "EX", 30);
    return null;
  }

  await redis.set(key, JSON.stringify(rows[0]), "EX", 300);
  return rows[0];
}
```

```ts tab="NestJS + MongoDB" group="caching"
import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import Redis from "ioredis";

@Injectable()
export class ReviewService {
  constructor(
    @InjectModel("Review") private readonly reviews: Model<Review>,
    private readonly redis: Redis
  ) {}

  async list(productId: string) {
    const key = `shop:reviews:${productId}:v2`;
    const cached = await this.redis.get(key);
    if (cached) return JSON.parse(cached);

    const rows = await this.reviews
      .find({ productId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    await this.redis.set(key, JSON.stringify(rows), "EX", 120);
    return rows;
  }
}
```

```ts tab="Invalidate on write" group="caching"
export async function updateProduct(id: string, patch: ProductPatch) {
  const { rows } = await db.query(
    `UPDATE products
        SET title = $2, price_minor = $3
      WHERE id = $1
      RETURNING id`,
    [id, patch.title, patch.priceMinor]
  );

  if (!rows[0]) return null;

  // Delete after the commit. Deleting before the commit lets a concurrent
  // reader repopulate the cache with the old row.
  await redis.del(`shop:product:${id}:v3`);
  return rows[0];
}
```

```ts tab="Stampede guard" group="caching"
const LOCK_TTL_MS = 10_000;
const RELEASE_LOCK = `
  if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
  end
  return 0
`;

export async function getProductWithLock(id: string): Promise<Product | null> {
  const key = `shop:product:${id}:v3`;
  const cached = await redis.get(key);
  if (cached) return cached === "null" ? null : JSON.parse(cached);

  const lockKey = `lock:product:${id}`;
  const token = crypto.randomUUID();
  const acquired = await redis.set(lockKey, token, "PX", LOCK_TTL_MS, "NX");

  if (!acquired) {
    // Another request is loading the row; wait briefly and retry.
    await new Promise((resolve) => setTimeout(resolve, 50 + Math.random() * 100));
    return getProductWithLock(id);
  }

  try {
    const { rows } = await db.query(
      `SELECT id, title, price_minor, stock FROM products WHERE id = $1`,
      [id]
    );
    const value = rows[0] ? JSON.stringify(rows[0]) : "null";
    await redis.set(key, value, "EX", rows[0] ? 300 : 30);
    return rows[0] ?? null;
  } finally {
    await redis.eval(RELEASE_LOCK, 1, lockKey, token);
  }
}
```

Four cache failure modes deserve names in an interview:

- **Stampede.** Many readers miss the same key at once and all hit the database. Use a short lock, request coalescing, or probabilistic early expiry.
- **Penetration.** Requests for keys that do not exist bypass the cache. Negative-cache the miss briefly and validate the key at the boundary.
- **Avalanche.** A large set of keys expires together or Redis restarts empty. Add TTL jitter, warm the cache, and keep a circuit breaker in front of the database.
- **Hot key.** One key receives most traffic. Add a small in-process cache, replicate the hot value, or shard it into `product:42:0`, `product:42:1`, and so on.

TTL jitter is a one-line fix: `EX 300 + random(0, 60)`. Invalidation is harder: delete the cache after the database commit, and for writes that must not be missed, publish invalidation through an outbox or change-data-capture pipeline rather than relying on a best-effort `DEL`.

## Sessions, carts, rate limits, and locks

Redis is the natural home for short-lived state because every key can expire. The key design determines whether the operation is atomic and whether it works in Cluster.

```ts tab="Express session" group="state" groupTitle="Ephemeral application state"
import session from "express-session";
import { RedisStore } from "connect-redis";
import Redis from "ioredis";

const redis = new Redis(process.env.REDIS_URL!);

app.use(
  session({
    store: new RedisStore({ client: redis, prefix: "shop:sess:" }),
    secret: process.env.SESSION_SECRET!,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000,
    },
  })
);
```

```ts tab="NestJS session" group="state"
import { NestFactory } from "@nestjs/core";
import session from "express-session";
import { RedisStore } from "connect-redis";
import Redis from "ioredis";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const redis = new Redis(process.env.REDIS_URL!);

  app.use(
    session({
      store: new RedisStore({ client: redis, prefix: "shop:sess:" }),
      secret: process.env.SESSION_SECRET!,
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, secure: true, sameSite: "lax" },
    })
  );

  await app.listen(3000, "0.0.0.0");
}

bootstrap();
```

```ts tab="Cart" group="state"
export async function addToCart(userId: string, sku: string, quantity: number) {
  const key = `shop:cart:{${userId}}`;

  await redis
    .multi()
    .hincrby(key, sku, quantity)
    .expire(key, 60 * 60 * 24 * 30)
    .exec();
}

export async function getCart(userId: string) {
  return redis.hgetall(`shop:cart:{${userId}}`);
}
```

```ts tab="Rate limit" group="state"
const FIXED_WINDOW = `
  local current = redis.call("INCR", KEYS[1])
  if current == 1 then
    redis.call("PEXPIRE", KEYS[1], ARGV[1])
  end
  if current > tonumber(ARGV[2]) then
    return 0
  end
  return 1
`;

export async function allowRequest(
  key: string,
  limit = 20,
  windowMs = 1000
) {
  const allowed = await redis.eval(FIXED_WINDOW, 1, key, windowMs, limit);
  return allowed === 1;
}

// const key = `shop:rate:login:${ip}:${Math.floor(Date.now() / 60_000)}`;
```

```ts tab="Distributed lock" group="state"
const RELEASE = `
  if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
  end
  return 0
`;

export async function withLock<T>(
  key: string,
  ttlMs: number,
  work: () => Promise<T>
): Promise<T> {
  const token = crypto.randomUUID();
  const acquired = await redis.set(key, token, "PX", ttlMs, "NX");
  if (!acquired) throw new Error("lock busy");

  try {
    return await work();
  } finally {
    await redis.eval(RELEASE, 1, key, token);
  }
}
```

The cart hash is intentionally colocated with `{userId}`. The fixed-window limiter is simple and atomic; it allows a burst at the window boundary, so use a token bucket when the boundary matters. Count failed logins too, or credential stuffing is effectively unlimited.

> [!WARNING]
> A Redis lock is not a correctness guarantee. The process can pause past the TTL, the network can partition, and a failover can lose the lock. Use the lock to reduce contention, but make the database enforce the invariant: a unique reservation row, a stock check inside a transaction, and a fencing token that rejects stale writers.

For idempotent APIs, `SET shop:idem:<key> 1 NX EX 86400` is often enough. If the key already exists, return the stored result or a duplicate response instead of repeating the side effect.

## Pub/Sub, Streams, and background work

Pub/Sub is a broadcast bus with no persistence: if no subscriber is connected, the message is gone. Streams are an append-only log with consumer groups, acknowledgements, and replay. Choose based on whether losing a message is acceptable.

```ts tab="Publish" group="messaging" groupTitle="Notifications and durable events"
await redis.publish(
  "shop:cache:invalidate",
  JSON.stringify({ type: "product", id: "42" })
);
```

```ts tab="Subscribe" group="messaging"
const subscriber = redis.duplicate();
await subscriber.subscribe("shop:cache:invalidate");

subscriber.on("message", (_channel, message) => {
  const event = JSON.parse(message);
  localCache.delete(`${event.type}:${event.id}`);
});
```

```ts tab="Stream produce" group="messaging"
await redis.xadd(
  "shop:stream:orders",
  "MAXLEN",
  "~",
  100000,
  "*",
  "orderId",
  "o_123",
  "status",
  "paid",
  "userId",
  "42"
);
```

```ts tab="Stream consume" group="messaging"
await redis
  .xgroup("CREATE", "shop:stream:orders", "orders", "$", "MKSTREAM")
  .catch(() => {});

const entries = await redis.xreadgroup(
  "GROUP",
  "orders",
  "worker-1",
  "COUNT",
  10,
  "BLOCK",
  5000,
  "STREAMS",
  "shop:stream:orders",
  ">"
);

// Process each entry idempotently, then acknowledge it.
await redis.xack("shop:stream:orders", "orders", "1699999999999-0");
```

```ts tab="BullMQ queue" group="messaging"
import { Queue, Worker } from "bullmq";

const queue = new Queue("emails", { connection: redis });

await queue.add(
  "welcome",
  { userId: "42" },
  { jobId: "welcome:42", attempts: 5, backoff: { type: "exponential", delay: 1000 } }
);

new Worker(
  "emails",
  async (job) => {
    await sendWelcomeEmail(job.data.userId);
  },
  { connection: redis }
);
```

Use Pub/Sub for best-effort notifications such as "drop this local cache entry". Use Streams or BullMQ for work that must survive a consumer restart. A deterministic job id plus an idempotent handler is what prevents duplicate emails when a job is retried.

Stream consumers must handle pending entries. If a worker dies after reading but before `XACK`, the entry stays pending; another worker claims it with `XAUTOCLAIM` or `XCLAIM` after a visibility timeout. Without that recovery step, a crash silently stalls part of the stream.

## Persistence, replication, and high availability

Redis is in memory, but it can persist to disk and replicate to other nodes. Understand what each option can lose before you call Redis durable.

| Mode | What it protects | What it can lose |
| --- | --- | --- |
| RDB only | Fast restarts from periodic snapshots | Everything since the last snapshot |
| AOF `everysec` | Most writes, with a bounded fsync window | Up to about one second |
| AOF `always` | The least data on a clean node | Latency; still not consensus |
| RDB + AOF hybrid | Fast restart plus a detailed log | Same async replication exposure |
| Async replica | Read scaling and failover target | Writes not yet replicated |

```conf tab="Persistence" group="operations" groupTitle="Persistence and high availability"
appendonly yes
appendfsync everysec
aof-use-rdb-preamble yes
auto-aof-rewrite-percentage 100
auto-aof-rewrite-min-size 64mb

save 900 1
save 300 10
save 60 10000
```

```conf tab="Replication" group="operations"
replicaof 10.0.0.10 6379
masterauth ${REDIS_PASSWORD}
replica-read-only yes
replica-serve-stale-data yes

# Refuse writes when no healthy replica is close enough.
min-replicas-to-write 1
min-replicas-max-lag 10
```

```conf tab="Sentinel" group="operations"
sentinel monitor shop-redis 10.0.0.10 6379 2
sentinel down-after-milliseconds shop-redis 5000
sentinel failover-timeout shop-redis 60000
sentinel parallel-syncs shop-redis 1
```

```bash tab="Cluster" group="operations"
redis-cli --cluster create \
  10.0.0.11:6379 10.0.0.12:6379 10.0.0.13:6379 \
  10.0.0.14:6379 10.0.0.15:6379 10.0.0.16:6379 \
  --cluster-replicas 1
```

```mermaid title="Failover from primary to replica"
sequenceDiagram
  participant A as API
  participant P as Primary
  participant R as Replica
  participant S as Sentinel or Cluster
  A->>P: Writes and cached reads
  P-->>R: Async replication
  P--xS: Missed heartbeats
  S->>R: Promote to primary
  S-->>A: New primary address
  A->>R: Reconnect and continue
```

RDB snapshots fork the process. A large dataset means a longer fork and more copy-on-write memory, which can show up as a latency spike during a snapshot or AOF rewrite. AOF `everysec` is the usual balance: a crash can lose about a second of writes, but it does not fsync on every command. If a write cannot be lost, it belongs in PostgreSQL first.

Replication is asynchronous. A failover can lose the last writes that had not reached the promoted replica. `WAIT` can confirm that replicas received a write, but it is not a consensus protocol and it does not make Redis a system of record. Use `min-replicas-to-write` to avoid accepting writes when replication is unhealthy; the trade-off is availability during a partition.

Sentinel watches a primary and promotes a replica after a quorum agrees the primary is down. Cluster shards data across primaries and performs failover per shard. Sentinel is simpler for a dataset that fits one primary; Cluster is necessary when memory or write throughput exceeds one node. Both are operational systems: test failover, monitor replication lag, and keep backups on storage that is not the Redis node itself.

## Memory, eviction, and performance

Memory is the constraint. Set `maxmemory` below the host limit so the OS and fork overhead have room, then choose a policy that matches the workload.

| Policy | Behavior | Use for |
| --- | --- | --- |
| `noeviction` | Reject writes when full | Queues, locks, data you cannot silently lose |
| `allkeys-lru` | Evict least recently used keys | General-purpose cache |
| `allkeys-lfu` | Evict least frequently used keys | Cache with stable hot keys |
| `volatile-lru` | Evict only keys with a TTL | Mixed data where persistent keys must stay |
| `volatile-ttl` | Evict the soonest-to-expire TTL keys | TTL-heavy caches |
| `random` | Evict a random key | Rarely the right default |

```bash tab="Diagnostics" group="tuning" groupTitle="Memory and latency diagnostics"
redis-cli INFO memory
redis-cli INFO stats
redis-cli INFO replication
redis-cli INFO keyspace
redis-cli INFO latencystats

redis-cli --latency -h 10.0.0.11
redis-cli LATENCY DOCTOR
redis-cli SLOWLOG GET 10
```

```conf tab="Eviction" group="tuning"
maxmemory 8gb
maxmemory-policy allkeys-lru
maxmemory-samples 5
```

```bash tab="Big and hot keys" group="tuning"
redis-cli --bigkeys
redis-cli --hotkeys
redis-cli MEMORY USAGE shop:product:42:v3
redis-cli --scan --pattern 'shop:product:*' | head
```

```bash tab="Safe iteration and deletion" group="tuning"
# SCAN instead of KEYS so the event loop is not blocked.
redis-cli SCAN 0 MATCH 'shop:cart:*' COUNT 1000

# UNLINK frees a large value in the background.
redis-cli UNLINK shop:product:42:v3
```

A cache-only instance can use `allkeys-lru`; a queue or lock instance should use `noeviction` and alert on `used_memory` so writes do not fail silently. Do not mix cache and critical coordination workloads on the same instance if you can avoid it, because an eviction policy that is correct for one is dangerous for the other.

Big keys are values with many elements or a large payload. A 500 MB hash makes `HGETALL` slow, makes `DEL` block, and makes replication and snapshots heavier. Split it, paginate it with `HSCAN`, and delete it with `UNLINK`. Hot keys are different: one small key with enormous traffic. Detect them with `--hotkeys` when LFU is enabled, then add a local cache or shard the key.

Network round trips are often the real latency. Pipeline independent commands, use Lua for atomic multi-step logic, and reuse one client connection per process. Do not create a new Redis client per request.

## Observability and metrics

`INFO` is the primary source of truth. Track these signals together; a single metric rarely explains an incident.

| Metric | Why it matters |
| --- | --- |
| `keyspace_hits` / `keyspace_misses` | Cache hit ratio; a falling ratio means more database load |
| `evicted_keys` | Memory pressure and a policy that is deleting live data |
| `expired_keys` | Normal TTL churn, or a TTL stampede |
| `rejected_connections` | Connection or file-descriptor exhaustion |
| `connected_clients` / `blocked_clients` | Pool sizing and blocking commands |
| `used_memory` / `maxmemory` | Headroom before eviction or write failures |
| `mem_fragmentation_ratio` | Allocator fragmentation; a high ratio wastes RAM |
| `instantaneous_ops_per_sec` | Traffic baseline for anomaly detection |
| `latency_percentiles_usec` | Per-command p50/p99/p999 latency |
| `master_repl_offset` and replica lag | Failover data-loss exposure |
| `rdb_last_fork_usec` | Snapshot-induced latency spikes |
| `aof_rewrite_in_progress` | Background I/O competing with traffic |
| `cluster_state` | A shard is down or the cluster cannot reach quorum |

Alert on eviction spikes, rejected connections, replication lag, memory above 80 percent of `maxmemory`, and p99 latency above the workload budget. Use `SLOWLOG` for commands above a few milliseconds and `LATENCY DOCTOR` for event-loop stalls.

## Zero-downtime operations

- Patch and restart replicas first; fail over to a healthy replica, then patch the old primary.
- For Cluster, reshard during low traffic and watch `cluster_state`, slot migration, and `MOVED` rates.
- Run `BGSAVE` and copy the RDB before a risky upgrade; test the restore, not just the backup.
- Change application key versions (`v3` to `v4`) to invalidate caches without a mass delete.
- Roll out consumer changes with a new consumer group, then drain the old group.
- Never run `FLUSHALL` or `FLUSHDB` on a shared instance without checking the database index and the environment.
- Set client reconnect policy with backoff and jitter; a Redis restart should not turn into a thundering herd against PostgreSQL.

## Bottlenecks

- **Single-threaded shard.** O(N) commands and large values block all clients on that shard.
- **Memory ceiling.** Eviction storms or `OOM command not allowed` when `noeviction` is set.
- **Hot shard.** One key or one tenant maps to one slot and saturates that primary.
- **Big key operations.** `HGETALL`, `SMEMBERS`, `DEL`, and `KEYS` scale with value size.
- **Network round trips.** Chatty request patterns add latency even when Redis is fast.
- **Fork and persistence.** RDB snapshots and AOF rewrites consume CPU, memory, and disk.
- **Replication lag.** Reads from a lagging replica return stale data; failover can lose writes.
- **Cluster redirects.** A client without a cached slot map pays extra hops.
- **Connection exhaustion.** Per-request clients and unbounded pools hit `maxclients`.
- **Fragmentation.** Memory is allocated but not returned to the OS; the host can OOM before `used_memory` looks full.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Redis as cache | Fast reads, database protection | Staleness and invalidation |
| Redis as system of record | Very low latency | Async replication and eviction risk |
| RDB persistence | Fast restart, compact file | Loses writes since the snapshot |
| AOF everysec | Bounded loss, good durability | Extra I/O and rewrite overhead |
| Sentinel | Simple failover for one primary | No sharding; quorum operations |
| Cluster | Horizontal memory and write scaling | Cross-slot limits and operational complexity |
| Pub/Sub | Simple, immediate broadcast | Fire-and-forget; no replay |
| Streams | Consumer groups and replay | Pending-entry cleanup and trimming |
| TTL invalidation | Simple and self-healing | Up to TTL seconds of stale data |
| Explicit invalidation | Fresh data | Missed deletes and race conditions |
| Redis lock | Reduces contention | Not a correctness guarantee without fencing |
| Local cache in front of Redis | Removes hot-key latency | Per-process staleness |

## Common mistakes

- Treating Redis as the durable source of truth for orders, payments, or inventory.
- Running `KEYS *` in production instead of `SCAN`.
- Caching keys without a TTL and slowly filling memory.
- Giving every key the same TTL, so an entire cache expires at once.
- Deleting the cache before the database commit and letting a reader repopulate stale data.
- Negative-caching misses with a long TTL, so a newly created record stays invisible.
- Using Pub/Sub for events that must not be lost.
- Using `DEL` on a huge key and blocking the shard instead of `UNLINK`.
- Leaving `maxmemory` unset, or mixing cache and queue workloads on one policy.
- Assuming Cluster supports multi-key transactions across slots.
- Using a lock without a fencing token and a database constraint.
- Creating a Redis client per request instead of reusing one pool per process.
- Ignoring replication lag and then treating a failover as lossless.

## Metrics to watch

- Cache hit ratio and miss rate by key family.
- `evicted_keys`, `expired_keys`, and `rejected_connections`.
- `connected_clients`, `blocked_clients`, and pool saturation.
- `used_memory`, `maxmemory`, and `mem_fragmentation_ratio`.
- Command p50, p95, and p99 latency, plus the slow log.
- Replication offset, replica lag, and `min-replicas` health.
- RDB fork time, AOF rewrite progress, and disk throughput.
- Stream consumer lag, pending entries, and claim rate.
- Cluster state, slot migration, and redirect rate.

## Key takeaways

- Redis is the fast path, not the source of truth for data that cannot be lost.
- Pick the data structure and key shape for the operation; use hash tags to colocate related keys in Cluster.
- Cache-aside plus TTL is the default; invalidate after the commit and protect against stampedes.
- Sessions, carts, and rate limits are natural Redis workloads because they are ephemeral and key-scoped.
- Pub/Sub is fire-and-forget; Streams and BullMQ are for work that must survive a restart.
- RDB and AOF bound data loss but do not make Redis a consensus system; async replication can lose writes on failover.
- Memory policy is a design decision: cache instances evict, critical coordination instances must not.
- `SCAN`, `UNLINK`, and bounded values keep the single-threaded event loop responsive.

## Next

Read [Caching](/topics/caching) for the cache-aside and invalidation patterns in more depth, then [Rate limiting](/topics/rate-limiting) for the atomic token bucket. Continue with [Nginx in production](/topics/nginx-in-production) for the edge in front of this API.
