---
title: Write-heavy database
summary: Scale sustained writes by reducing commits per row, partitioning for maintenance, then sharding on a high-cardinality key — and know which cross-shard guarantees you are giving up.
difficulty: advanced
topic: write-heavy-db
catalogTracks: [backend-system-design]
tags: [scenario, database, sharding, partitioning, hotspots, scaling, postgresql, mongodb, autovacuum]
objectives:
  - Confirm that writes, not reads, exceed a single primary
  - Reduce write cost per row before adding topology
  - Choose a shard key that spreads load and survives resharding
  - Handle cross-shard reads, constraints, and transactions explicitly
---

## Overview

`ingest.shop.example.com` records the commercial ledger of the marketplace: `order_events`, one row per state change, plus a current-state `orders` table. Steady state is 9,000 events per second, with peaks of 11,500 during a sale. Every event was written by a request handler as a single `INSERT` in its own transaction, and the table carried seven indexes because different teams had each added one.

At that volume the primary spent its day on fsyncs. Commit latency p99 was 180 ms, WAL generation was 220 MB/s, replication lag reached 40 s during peaks, checkpoint spikes added 400 ms stalls every few minutes, and autovacuum on `order_events` was six hours behind, so the table grew 30% faster than its live row count. Adding a read replica did nothing — replicas copy writes, they do not share them. Setting `synchronous_commit = off` roughly doubled throughput and meant a crash could lose the last few hundred milliseconds of financial events, which is not a trade this system was allowed to make.

The fix came in three steps, in this order, and the order matters: batch the writes (fewer commits for the same rows), partition the table (maintenance and vacuum in parallel, retention by partition drop), then shard by `tenant_id` (more write capacity than one machine). Skipping to sharding first would have cost a quarter of engineering time to move 9,000 commits per second of avoidable fsyncs onto four machines instead of one.

## Symptom

- Write latency and lock waits rise while read latency is acceptable.
- Primary CPU and IOPS are saturated by inserts and updates; checkpoints and WAL flushes dominate the profile.
- Replication lag grows because apply cannot keep up with the write rate.
- Every added index makes writes measurably slower, and the indexes were added for reads.
- Autovacuum falls behind, dead tuples climb, and tables bloat faster than they grow.
- Adding write capacity by resizing the instance gives a smaller improvement each time, or none.

## Diagnose first

Distinguish three very different problems that all look like "the database is slow at writes": too many commits, too much per-row work, or genuinely too many rows for one machine.

```mermaid title="Where a single insert spends its time"
flowchart LR
  Q[INSERT statement] --> B[Buffer cache page change]
  B --> W[WAL record per row]
  W --> F[synchronous commit flush]
  F --> C[Client sees commit]
  W --> I[Index maintenance for 7 indexes]
  B --> P[Possible page split and heap bloat]
  B --> V[Dead tuples created by updates]
  V --> A[Autovacuum must catch up]
  W --> K[Checkpoint writes dirty pages]
  K --> S[IO spike every checkpoint]
  W --> R[Replica must replay the same WAL]
```

Evidence to collect:

- Statements per second per table, and commits per second — a single-row `INSERT` per statement means one fsync per row.
- WAL bytes per second, checkpoint frequency (`checkpoints_timed`, `checkpoints_req`), and `buffers_checkpoint`.
- Index count per hot table and index-only versus index-scan usage; unused indexes are pure write cost.
- Dead tuples, `last_autovacuum`, and table versus index size, to see whether bloat is compounding the write problem.
- Lock waits and the top statements by total write time from `pg_stat_statements`.
- The write mix: append-only inserts, updates to the same row, counter increments, and upserts have completely different costs.
- Candidate shard keys and their cardinality across the real tenants, plus the cross-entity access patterns that would become cross-shard.

Capacity math keeps the conversation honest. Nine thousand single-row commits per second on a device with 1 ms fsync latency is 9 seconds of fsync work per second, so throughput depends entirely on group commit batching many clients into one flush. Batching 200 rows into one statement turns 9,000 commits per second into 45 — the same rows, one fiftieth of the flushes.

## What sharding and partitioning do — and what they do not do

Partitioning splits one logical table into many physical tables inside one database. Sharding splits data across independent database primaries. Both change how writes are routed; neither changes what a write costs.

| Sharding and partitioning do | Why they help |
| --- | --- |
| Spread writes across independent primaries | Write throughput grows with the number of shards |
| Split maintenance across partitions | Autovacuum, index rebuilds, and analyze run per partition |
| Make retention cheap | `DROP` or `DETACH` a partition instead of deleting rows |
| Improve locality for the shard key | Related rows land on one shard, so hot paths stay single-shard |
| Bound the blast radius of a maintenance operation | One shard can be patched while others serve traffic |
| Enable per-shard replicas | Each shard gets its own read capacity and failover |

| Sharding and partitioning do not do | Use instead |
| --- | --- |
| Reduce the cost of a single row insert | Fewer commits, fewer indexes, `COPY`, or batching |
| Give cross-shard ACID transactions | Single-shard transactions, sagas, or an outbox |
| Give global unique constraints | Snowflake-style ids, UUIDs, or a directory service |
| Make cross-shard joins cheap | A read model, denormalization, or a warehouse |
| Remove hot rows or hot tenants | Key redesign, queueing, or sharded counters |
| Reshard without moving data | A directory mapping, consistent hashing, or a planned migration |
| Replace a queue for bursty writes | Buffer the burst, drain at a safe rate |
| Scale reporting queries | A warehouse fed by change data capture |

> [!INFO]
> In PostgreSQL, a partitioned table's primary key and unique constraints must include the partition key. That single rule often decides the design: if you partition by `tenant_id`, `id` alone cannot be the primary key, and `(tenant_id, id)` becomes the identity that every query and reference must carry.

## How it works

### The cost of one write

A committed insert touches several things: a heap page in shared buffers, one WAL record, one index entry per index, and a commit record that must reach durable storage. Three costs dominate at high volume:

- **fsync per commit.** With `synchronous_commit = on`, each commit waits for the WAL flush. Group commit merges concurrent commits into one flush, which is why adding connections raises throughput and p99 together.
- **Index maintenance.** Every index is another B-tree to update, another WAL record, and another chance at a page split. A table with seven indexes writes eight structures per row.
- **Dead tuples and bloat.** An `UPDATE` writes a new row version and leaves the old one for vacuum. High update rates with default `fillfactor` and a lagging autovacuum produce tables where a scan reads far more pages than the row count suggests.

Two cheap improvements come before any topology change: batch many rows per statement, and delete indexes nobody scans. A third, `fillfactor = 90` on update-heavy tables, keeps room on the page so an update can stay on the same page (a HOT update) and skip index maintenance entirely — as long as no indexed column changes.

### Partitioning

Declarative partitioning routes each row to a child table by hash, range, or list. Queries that filter on the partition key are pruned to the relevant children, and maintenance runs per child.

```mermaid title="Partition routing and retention"
flowchart TD
  W[INSERT with tenant 42] --> H{Hash of tenant_id modulo 16}
  H --> P3[Partition p3]
  H --> P9[Partition p9]
  R[Retention job] --> D[Detach the oldest monthly partition on a range table]
  D --> X[Drop table without row by row delete]
  P3 --> AV1[Own autovacuum and analyze]
  P9 --> AV2[Own autovacuum and analyze]
  P3 --> IDX[Smaller indexes per partition]
```

Hash partitioning spreads writes evenly and cannot be pruned by range. Range partitioning by time makes retention trivial but concentrates every new write in the newest partition, which is one hot table. Large systems often combine both: range by month for retention, then hash by tenant inside each month, or the reverse depending on which problem hurts more.

### Sharding

A shard router maps a key to a physical primary. There are three practical implementations:

| Approach | Resharding cost | Routing cost |
| --- | --- | --- |
| Modulo hash of the key | Moving to N+1 shards relocates most keys | Pure function, no lookup |
| Consistent hashing with a ring | Moving a bounded key range | Ring lookup, virtual nodes |
| Directory table | Move one tenant at a time, no formula change | One lookup, cached in process |

The directory table wins whenever tenants are large and uneven, because it lets you move a single noisy tenant to its own shard without touching the hash function or every service's configuration.

```mermaid title="Directory-routed shards with per-shard replicas"
flowchart TD
  API[Write API] --> CACHE[Per process shard cache]
  CACHE -->|miss| DIR[(shard_directory)]
  CACHE -->|tenant 42 to shard 2| S2[(Shard 2 primary)]
  CACHE -->|tenant 7 to shard 1| S1[(Shard 1 primary)]
  CACHE -->|tenant 91 to shard 3| S3[(Shard 3 primary)]
  S1 --> R1[(Shard 1 replica)]
  S2 --> R2[(Shard 2 replica)]
  S3 --> R3[(Shard 3 replica)]
  S2 --> OUT[Outbox table for cross shard events]
```

Cross-shard work is where sharding projects fail. Decide up front:

- **Queries** — fetch from each shard and merge in the application, or maintain a read model that answers the cross-shard question without fan-out.
- **Transactions** — avoid cross-shard transactions; use a saga or keep related rows on one shard by choosing the key that owns the relationship.
- **Unique constraints** — only local to a shard unless you add a global directory, a Snowflake-style id, or a UUID generated before the write.
- **Reporting** — replicate into a warehouse rather than querying every shard live.
- **Resharding** — a mapping table moves a bounded key range; a modulo hash moves most of the keyspace.

## Fix

Batch first, partition second, shard third. The tabs show each step: the failing write pattern, the two database-specific batch mechanisms, the partition and sharding DDL, and the two router styles.

```ts tab="Naive" group="write" groupTitle="Writing 9,000 events per second"
// One statement, one transaction, one WAL flush per row.
// At 9,000 events per second this is 9,000 fsyncs per second, and every
// index on the table is updated once per event.
for (const event of events) {
  await db.query(
    `INSERT INTO order_events (tenant_id, id, created_at, payload)
     VALUES ($1, $2, $3, $4)`,
    [event.tenantId, event.id, event.createdAt, event.payload]
  );
}
```

```ts tab="PostgreSQL batch" group="write"
const ROWS_PER_STATEMENT = 200;

export async function insertOrderEvents(events: NewEvent[]) {
  for (const chunk of chunks(events, ROWS_PER_STATEMENT)) {
    const values: unknown[] = [];
    const tuples = chunk.map((event, index) => {
      const base = index * 4;
      values.push(event.tenantId, event.id, event.createdAt, event.payload);
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`;
    });

    // One statement per 200 rows: one commit, one flush, one round trip.
    // ON CONFLICT makes a retried batch idempotent.
    await shardFor(String(chunk[0].tenantId)).query(
      `INSERT INTO order_events (tenant_id, id, created_at, payload)
       VALUES ${tuples.join(", ")}
       ON CONFLICT (tenant_id, id) DO NOTHING`,
      values
    );
  }
}
```

```ts tab="MongoDB bulkWrite" group="write"
export async function insertOrderEvents(events: NewEvent[]) {
  // ordered false lets the server keep going after a duplicate key error,
  // which is what makes a retried batch safe under at-least-once delivery.
  return orderEvents.bulkWrite(
    events.map((event) => ({
      insertOne: {
        document: {
          _id: event.id,
          tenantId: event.tenantId,
          createdAt: event.createdAt,
          payload: event.payload,
        },
      },
    })),
    { ordered: false, writeConcern: { w: 1 } }
  );
}
```

```sql tab="PostgreSQL" group="split" groupTitle="Partitioning and sharding the ledger"
-- 1. Partition the hot table. The primary key must include the partition key.
CREATE TABLE order_events (
  tenant_id   bigint      NOT NULL,
  id          bigint      NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  payload     jsonb       NOT NULL,
  PRIMARY KEY (tenant_id, id)
) PARTITION BY HASH (tenant_id);

CREATE TABLE order_events_p0 PARTITION OF order_events
  FOR VALUES WITH (MODULUS 16, REMAINDER 0);
CREATE TABLE order_events_p1 PARTITION OF order_events
  FOR VALUES WITH (MODULUS 16, REMAINDER 1);
-- ... p2 through p15

-- 2. Retention needs a range partitioned table, which is a different table:
-- a hash partitioned table cannot have range partitions. Same identity rule.
CREATE TABLE activity_log (
  id          bigint      NOT NULL,
  created_at  timestamptz NOT NULL,
  payload     jsonb       NOT NULL,
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE activity_log_2026_01 PARTITION OF activity_log
  FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');

-- Detach and drop instead of deleting rows one at a time.
ALTER TABLE activity_log DETACH PARTITION activity_log_2025_01;

-- 3. Keep update heavy rows on the same page so updates stay HOT.
ALTER TABLE orders SET (fillfactor = 90);

-- 4. Aggressive per table autovacuum on the update hot table.
ALTER TABLE orders SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.01
);
```

```js tab="MongoDB" group="split"
// Shard the collection on a hashed tenant key: even distribution, no hot range.
sh.enableSharding("shop");
sh.shardCollection("shop.order_events", { tenantId: "hashed" });

// A ranged key keeps range queries single shard but concentrates new writes
// in the newest chunk, so the balancer has to keep moving data.
sh.shardCollection("shop.orders", { tenantId: 1, createdAt: 1 });

// Confirm the split, and watch chunk balance after a scale out.
sh.status();
db.order_events.getShardDistribution();
```

```ts tab="Hash function" group="router" groupTitle="Routing a tenant to a shard primary"
import { createHash } from "node:crypto";

const SHARDS = [shard1, shard2, shard3];

// Cheap and stateless, but the modulo binds the keyspace to the shard count:
// going from 3 shards to 4 relocates roughly three quarters of the tenants.
export function shardFor(tenantId: string) {
  const hash = createHash("md5").update(tenantId).digest();
  return SHARDS[hash.readUInt32BE(0) % SHARDS.length];
}

export async function insertOrder(order: NewOrder) {
  const shard = shardFor(order.tenantId);
  return shard.query(
    `INSERT INTO orders (id, tenant_id, total_minor) VALUES ($1, $2, $3) RETURNING *`,
    [order.id, order.tenantId, order.totalMinor]
  );
}
```

```ts tab="Mapping table" group="router"
import { Pool } from "pg";

const SHARDS: Pool[] = [shard1, shard2, shard3];

// tenant to shard, cached per process. The mapping is data, not a formula,
// so moving one tenant to a new shard is an UPDATE and a cache invalidation.
const cache = new Map<string, Pool>();

export async function shardFor(tenantId: string): Promise<Pool> {
  const cached = cache.get(tenantId);
  if (cached) return cached;

  const { rows } = await directory.query(
    `SELECT shard_id FROM shard_directory WHERE tenant_id = $1`,
    [tenantId]
  );

  // Tenants are assigned a shard at signup, so a miss is a bug worth failing on.
  if (!rows[0]) throw new Error(`no shard assigned for tenant ${tenantId}`);

  const pool = SHARDS[rows[0].shard_id];
  cache.set(tenantId, pool);
  return pool;
}

export async function insertOrder(order: NewOrder) {
  const shard = await shardFor(order.tenantId);
  return shard.query(
    `INSERT INTO orders (id, tenant_id, total_minor) VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, id) DO NOTHING
     RETURNING *`,
    [order.id, order.tenantId, order.totalMinor]
  );
}
```

> [!WARNING]
> A modulo hash of the tenant id is a one-way door for resharding: going from 4 shards to 8 relocates about half the keyspace, and every service's cached routing is wrong at the same moment. If the tenant count is likely to grow into the thousands, start with a directory table or consistent hashing, even though the hash function is five lines shorter.

## Production notes

- Batch at the application boundary, not by buffering in memory. A batch that is flushed on a timer needs a size cap and a time cap, or a quiet instance holds rows for seconds.
- Keep the batch inside one statement and one transaction. A 50,000-row transaction holds locks, blocks autovacuum, and turns one failure into a large rollback.
- Watch the parameter limit: PostgreSQL allows 65,535 bind parameters per statement, so a 4-column batch tops out around 16,000 rows.
- Prefer `COPY` for bulk loads and backfills. `COPY FROM STDIN` is the fastest path into a table, but it does not support `ON CONFLICT`, so use a staging table and merge.
- Set `synchronous_commit = off` only for data you can reconstruct — cache tables, analytics staging, activity logs. Never for orders, payments, or inventory movements.
- Size `autovacuum` per table, and alert on `last_autovacuum` age rather than on dead tuples alone; a table that has never been vacuumed looks the same as one vacuumed recently when you only read counts.
- Keep index count honest: query `pg_stat_user_indexes` for `idx_scan = 0` and drop what nobody reads. Every index is write amplification.
- Use `bigint` identity columns with a sequence cache, or Snowflake-style ids allocated outside the database, rather than random UUIDs as a primary key: random ids scatter B-tree inserts across pages.
- Make every write path idempotent with `ON CONFLICT` or a unique key, because batching plus retries means the same row can arrive twice.
- Publish cross-shard operations as explicit use cases, and put them behind an outbox or a saga rather than a two-phase commit.

## Bottlenecks

- **Fsync per commit.** The classic ceiling: a single-threaded commit chain caps out near the device's fsync rate.
- **WAL volume and network.** Every replica must receive the same WAL; a write-heavy primary saturates the link before it saturates the CPU.
- **Index maintenance.** Each index adds a WAL record and a B-tree update per row.
- **Page splits and bloat.** Random insert keys and low `fillfactor` fragment heap pages.
- **Autovacuum lag.** Dead tuples accumulate, scans slow down, and the table grows faster than its data.
- **Checkpoints.** `checkpoints_req` spikes mean dirty pages are being forced out faster than the background writer can pace them.
- **Replay throughput on replicas.** Apply is single-threaded, so replicas lag behind a hot primary.
- **Hot rows and lock contention.** `UPDATE ... WHERE id = 1` on a counter row serializes, and no amount of sharding fixes a single row.
- **Sequence contention.** A single sequence bumped 10,000 times per second serializes on the tuple lock; cache values in batches.
- **Per-shard skew.** One large tenant dominates one shard while three sit idle.
- **Cross-shard fan-out.** A single request that reads five shards has the latency of the slowest and the load of all five.

## Prevention

- Design the write path for batches from the first version; retrofitting batching into a request handler is harder than starting with it.
- Keep the index list reviewed per table quarterly, with a rule that a new index needs a named query and a measured win.
- Monitor commit latency and WAL rate as first-class signals, alongside query latency.
- Load-test at 2x peak writes with the real batch size, not with single-row inserts.
- Plan partitioning and sharding triggers in advance — a specific rows-per-second number and a specific table size.
- Write down which queries are cross-shard, and revisit them whenever a new feature adds a join.
- Rehearse a reshard of one tenant in staging, including cache invalidation and application deploys.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Hash sharding | Even distribution, no directory lookup | Range queries fan out to every shard |
| Range sharding | Efficient range scans and retention | Hot newest range and uneven growth |
| Directory mapping | Move one tenant, flexible resharding | A lookup service and cache invalidation |
| Few large shards | Simpler operations, fewer cross-shard paths | Coarse scaling, big blast radius |
| Many small shards | Fine-grained scaling | Operational overhead and more cross-shard fan-out |
| Large batches | Fewer commits, higher throughput | Longer transactions, bigger rollback on error |
| Small batches | Short transactions, quick failure | More commits and round trips |
| `synchronous_commit = off` | Much higher write throughput | Loses recent commits on a crash |
| More indexes | Faster specific reads | Slower writes and more bloat |
| Partitioning | Parallel maintenance and cheap retention | Constraint and routing complexity |

## Common mistakes

- Sharding before measuring that each write costs one avoidable fsync.
- Using `created_at` as a shard or partition key and sending every new write to one shard.
- Using a monotonically increasing id as a shard key, concentrating all new rows on the last shard.
- Forgetting that a partitioned table's unique constraints must include the partition key.
- Carrying seven indexes on a write-hot table because each one "might be useful".
- Batching 50,000 rows into one transaction, blocking vacuum and holding locks for seconds.
- Retrying a batch without `ON CONFLICT`, duplicating rows on every retry.
- Turning off `synchronous_commit` for financial data to win a benchmark.
- Leaving autovacuum at defaults on a table that receives 10,000 updates per second.
- Joining across shards in the request path and calling the result "eventually consistent".
- Assuming replicas add write capacity.
- Resharding with a modulo hash and no directory, then discovering the migration never ends.
- Reporting `COUNT(*)` across all shards on every dashboard refresh.

## Metrics to watch

- Inserts, updates, and deletes per second per table, and statements per second versus commits per second.
- Commit latency p50, p95, and p99, split by write type.
- WAL bytes per second, and `checkpoints_timed` versus `checkpoints_req`.
- `buffers_checkpoint`, `buffers_backend`, and the background writer's forced-write count.
- Autovacuum lag: age of `last_autovacuum`, dead tuples, and table versus index bloat.
- Index write amplification: index count per hot table, `idx_scan = 0` candidates, and index size growth.
- Lock waits and the top write statements by total time from `pg_stat_statements`.
- Replication apply lag and WAL retention while a replica is behind.
- Per-shard insert rate, storage size, and p99 write latency, to detect skew before it becomes an outage.
- Buffer cache hit ratio and temp file bytes, as early signs that bloat is displacing real pages.

## Key takeaways

- Sharding scales writes; replicas do not. But batching and index discipline come first, because they remove cost instead of moving it.
- One row per commit is the most expensive shape a write path can have; batch rows into a statement and keep the transaction short.
- Partition by hash to spread writes and by range to make retention cheap; the partition key becomes part of every identity and constraint.
- The shard key decides distribution, query complexity, and resharding cost. A directory table buys flexibility for a few milliseconds of lookup.
- Cross-shard transactions, unique constraints, and joins do not disappear; they become explicit design work with sagas, ids, and read models.
- Make writes idempotent before you make them parallel, or retries will duplicate rows at exactly the wrong time.

## Next

Read [Write spikes](/topics/write-spikes) when the problem is bursty rather than sustained, then [Too many database connections](/topics/too-many-db-connections) for the pool and connection math. For the messaging side of cross-shard events, continue with [Kafka and RabbitMQ](/topics/kafka-and-rabbitmq).
