---
title: Read-heavy database
summary: Offload reads to replicas, route around replication lag, keep read-your-writes correct, and know which reads must stay on the primary.
difficulty: advanced
topic: read-heavy-db
catalogTracks: [backend-system-design]
tags: [scenario, database, replication, read-replicas, lag, postgresql, mongodb, read-your-writes]
objectives:
  - Confirm that reads, not writes, dominate database load
  - Add read replicas and route reads away from the primary safely
  - Handle replication lag with pinning, LSN checks, or causal sessions
  - Monitor replica health, replay conflicts, and failover readiness
---

## Overview

`catalog.shop.example.com` is the read path of a marketplace: product listings, order history, and an internal operations dashboard. At peak it serves 14,000 reads per second against 520 writes per second — a 96.4% read ratio. The primary is a 32 vCPU instance running PostgreSQL 16 with a 200-connection limit and two streaming replicas.

Two weeks after a successful launch, primary CPU sat at 94% from 18:00 to 22:00 every evening. Read IOPS were 78k, and write latency had drifted from 8 ms to 45 ms at p99 because reads were competing with the write-ahead log for the same disks and CPU. The team's first move was correct but insufficient: an index on `orders (user_id, created_at)` cut the order-history query from 90 ms to 4 ms. Total read volume did not move, so the primary stayed saturated. The second move was to route reads to the replicas. Primary CPU dropped to 38% and write p99 fell to 11 ms.

That is where the interesting failures started. The order confirmation page read its own write from a replica that was 700 ms behind, so customers saw `pending` for a second after paying. Three weeks later an operations query — a `GROUP BY` over four months of orders — ran on replica-1 for 41 seconds, blocked WAL replay, and pushed lag to 6.2 s; replica-2 then took all the read traffic and went to 100% CPU. Both failures are predictable properties of the design, not accidents: replicas give read capacity, and they take away freshness and add a second failure domain.

## Symptom

- Primary CPU and read IOPS are high while write throughput is modest; write latency rises because reads compete for the same resources.
- Adding an index improves one query but not the total read volume or primary utilization.
- Every node's connection count grows with the fleet, because each application instance opens its own pool.
- With replicas in place, the symptoms change shape: stale reads after a write, replica CPU spikes, lag climbing during long queries or maintenance, and read errors during promotion.
- Dashboard or reporting traffic causes user-facing latency because both share the same replica.

## Diagnose first

Confirm the ratio before adding topology. Replicas scale reads; they do nothing for a write-bound primary.

```mermaid title="Read routing with freshness gates"
flowchart TD
  C[Catalog API] --> R{Read or write}
  R -->|write and read your writes| P[(PostgreSQL primary)]
  R -->|mutable read older than a few seconds is fine| L{Lag check}
  L -->|replica lag under 2 s| S1[(Replica 1)]
  L -->|replica lag over 2 s or unhealthy| P
  L -->|analytics and exports| S3[(Dedicated analytics replica)]
  P -->|streaming WAL| S1
  P -->|streaming WAL| S3
  P -->|streaming WAL| S2[(Replica 2)]
  S2 -->|lag over threshold| P
```

Evidence to collect:

- Read-to-write ratio and the top queries by total time, not by average time. A 4 ms query called 40,000 times per minute outweighs a 2 s query called twice.
- Primary CPU, read IOPS, WAL generation rate, and commit latency at p50 and p99.
- Connection counts per application instance and per database role.
- Replica lag in seconds and bytes, plus the worst lag in the last hour, not the current value.
- Queries that must be immediately consistent: anything a user just wrote, permission changes, inventory checks before purchase.
- Statement timeouts on replicas and whether any long query can hold back replay.

In this incident the ratio was 27:1 and the top query family was order history — genuinely replica-friendly. That is what made the fix work. On a system with a 3:2 ratio, replicas would have added operational risk for almost no headroom.

## What read replicas do — and what they do not do

A replica is a second copy of the database that applies the primary's write-ahead log and can serve read-only queries.

| Replicas do | Why they help |
| --- | --- |
| Scale read throughput horizontally | Each replica adds CPU, memory, and IOPS for reads |
| Isolate analytical and reporting reads | A dashboard can no longer slow the checkout path |
| Provide a promotion target for failover | High availability needs a warm copy |
| Enable zero-downtime maintenance | Patch and restart replicas one at a time |
| Keep a warm buffer cache for hot reads | Read-only traffic builds its own cache |
| Allow read-only access with a separate role | Least privilege for internal tools |

| Replicas do not do by themselves | Use instead |
| --- | --- |
| Reduce write load on the primary | Sharding, batching, or async processing |
| Fix an unindexed or badly shaped query | Indexing and query rewriting |
| Give strong consistency for reads | Primary reads, `remote_apply` sync replication, or LSN gating |
| Remove the need for caching | A cache for extremely hot, tolerant reads |
| Provide backups | `pg_basebackup`, PITR archives, and tested restores |
| Scale connections | A pooler such as PgBouncer; replicas multiply connections |
| Tolerate long analytical queries for free | A dedicated analytics replica, or a warehouse |
| Fail over without application changes | Connection retry, DNS or proxy cutover, and tested promotion |
| Apply DDL or migrations | Migrations run on the primary and replay to replicas |

> [!INFO]
> A replica is not a smaller primary. It replays a serial stream of changes produced by one writer, so it can never replay faster than the primary generates WAL, and its replay is a single process. Adding a replica behind a long-running read is a good way to discover `max_standby_streaming_delay` conflicts in production.

## How it works

### Streaming replication

The primary writes changes to WAL, a `walsender` streams those records, and each replica's `walreceiver` persists them and replays them. Replay on the replica is single-threaded and ordered. The primary does not wait for any of this unless synchronous replication is configured.

| `synchronous_commit` | Primary waits for | Freshness on standby | Cost |
| --- | --- | --- | --- |
| `off` | Local write only | Whatever arrives later | Loses recent commits on crash |
| `local` | Local flush | Whatever arrives later | No standby guarantee |
| `remote_write` | Standby wrote to its OS | Visible after replay | Small write latency increase |
| `on` | Standby flushed to disk | Visible after replay | Standard synchronous mode |
| `remote_apply` | Standby replayed the change | Read-your-writes on that standby | Largest write latency increase |

`remote_apply` is the only mode that makes a read on a specific standby see the commit that just returned. It costs a full network round trip plus replay on every commit, so it is usually reserved for a small set of critical writes rather than the whole workload.

### Measuring lag correctly

`pg_stat_replication` on the primary exposes `sent_lsn`, `write_lsn`, `flush_lsn`, `replay_lsn`, and the matching `write_lag`, `flush_lag`, and `replay_lag` intervals. `replay_lag` is the one that matters for reads: it is the delay between a commit and its visibility on the standby.

From the replica side, `pg_last_wal_replay_lsn()` is the position it has replayed, and `EXTRACT(EPOCH FROM (now() - pg_last_xact_replay_timestamp()))` is the age of the last replayed transaction. That second form is cheap, which is why it is used as a health signal in application code. Its weakness is that an idle primary makes the value grow without meaning lag; watch for that before alerting on it directly.

### Read-your-writes

There are four workable patterns, and picking one per endpoint is the entire design decision:

1. **Pin to the primary after a write.** Record a marker for the session for a few seconds and route that user's reads to the primary. Simple; the cost is a window of extra primary load after each write.
2. **Gate on the LSN.** Capture `pg_current_wal_insert_lsn()` when the write commits, carry it with the response, and only read from a replica whose `pg_last_wal_replay_lsn()` has passed it. Exact, and it costs one extra query on the replica.
3. **Synchronous `remote_apply` for critical writes.** The commit does not return until a standby has replayed it, so any replica that is caught up can serve the read.
4. **Read from the primary for the specific view.** The confirmation page, the settings page, and anything showing "just saved" go to the primary. The cheapest pattern, and usually the right default.

```mermaid title="A stale read and the LSN gate that fixes it"
sequenceDiagram
  participant U as Customer
  participant A as API
  participant P as Primary
  participant R as Replica
  U->>A: POST /orders
  A->>P: INSERT and commit at LSN 7A20
  P-->>A: committed
  A-->>U: 201 with order pending
  U->>A: GET /orders?recent=1
  A->>R: SELECT without a gate
  R-->>A: older rows, status missing
  Note over R: Replay is 700 ms behind
  A->>R: SELECT only if replay LSN is past 7A20
  R-->>A: not caught up
  A->>P: Fall back to the primary
  P-->>A: fresh row
```

### Replay conflicts

A long read on a replica can block replay of a `VACUUM` cleanup record, because the snapshot the query holds may still need the dead rows. PostgreSQL waits for `max_standby_streaming_delay` (30 s by default), then cancels the conflicting query. That is why the 41-second dashboard query on replica-1 was followed by two visible effects: lag grew until replay completed, and the query itself was eventually cancelled.

Two mitigations, used together: send heavy reads to a dedicated replica, and set `hot_standby_feedback = on` on replicas that must not have queries cancelled — at the cost of delaying cleanup on the primary, which can cause bloat if the replica is ever long-lived but idle.

## Fix

Route the read paths deliberately. The naive version sends every read to a random replica and hopes lag is small; the two production versions below add a health gate, and the MongoDB variant uses the driver's own staleness and causal-consistency controls.

```ts tab="Naive" group="routing" groupTitle="Routing reads in three shapes"
import { Pool } from "pg";

export const primary = new Pool({ connectionString: process.env.DATABASE_URL });
export const replicas = [
  new Pool({ connectionString: process.env.DATABASE_REPLICA_1 }),
  new Pool({ connectionString: process.env.DATABASE_REPLICA_2 }),
];

// Broken at scale: no lag check, no health check, no fallback.
// A replica that is 6 s behind, or that is being promoted, still receives reads.
export function readPool() {
  return replicas[Math.floor(Math.random() * replicas.length)];
}
```

```ts tab="PostgreSQL" group="routing"
import { Pool } from "pg";

export const primary = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 40,
});

export const replicas = [
  { name: "replica-1", pool: new Pool({ connectionString: process.env.DATABASE_REPLICA_1, max: 40 }) },
  { name: "replica-2", pool: new Pool({ connectionString: process.env.DATABASE_REPLICA_2, max: 40 }) },
];

// How stale a read is allowed to be before it must go to the primary.
const MAX_LAG_SECONDS = 2;

async function replicaLagSeconds(pool: Pool): Promise<number> {
  const { rows } = await pool.query(
    `SELECT COALESCE(
       EXTRACT(EPOCH FROM (now() - pg_last_xact_replay_timestamp())),
       0
     )::float AS lag_seconds`
  );
  return rows[0].lag_seconds as number;
}

export async function readPool(): Promise<Pool> {
  const healthy: Pool[] = [];

  for (const replica of replicas) {
    try {
      // A replica that errors or lags is skipped for this request; it is
      // re-tested lazily on the next one.
      if ((await replicaLagSeconds(replica.pool)) <= MAX_LAG_SECONDS) {
        healthy.push(replica.pool);
      }
    } catch {
      // Promotion or restart in progress.
    }
  }

  // No healthy replica means read from the primary: correct beats fast.
  if (!healthy.length) return primary;
  return healthy[Math.floor(Math.random() * healthy.length)];
}
```

```ts tab="MongoDB" group="routing"
import { MongoClient, ReadPreference, type ClientSession } from "mongodb";

const client = new MongoClient(process.env.MONGO_URL!, {
  // Read from a secondary when one is available, but never from one that is
  // more than 5 seconds behind in replication.
  readPreference: ReadPreference.SECONDARY_PREFERRED,
  maxStalenessSeconds: 5,
});

const orders = client.db("shop").collection("orders");

export async function listOrders(userId: string, session?: ClientSession) {
  return orders
    .find({ userId }, { session })
    .sort({ createdAt: -1 })
    .limit(20)
    .toArray();
}

export async function createOrderAndRead(input: NewOrder) {
  // Causal consistency: reads in this session wait until the secondary has
  // caught up to the write's operationTime, so read-your-writes holds.
  const session = client.startSession({ causalConsistency: true });
  try {
    await orders.insertOne(
      { _id: input.id, userId: input.userId, status: "pending" },
      { session }
    );
    return await listOrders(input.userId, session);
  } finally {
    await session.endSession();
  }
}
```

The service layer decides per endpoint whether a read can be stale. Read-your-writes is a product decision expressed as routing.

```ts tab="Express" group="service" groupTitle="Per-endpoint freshness in both frameworks"
import { Pool } from "pg";

// Writes always target the primary.
export async function createOrder(input: NewOrder) {
  const { rows } = await primary.query(
    `INSERT INTO orders (user_id, total_minor) VALUES ($1, $2)
     RETURNING *, pg_current_wal_insert_lsn()::text AS lsn`,
    [input.userId, input.totalMinor]
  );
  return rows[0];
}

// Order history tolerates a couple of seconds of staleness.
export async function listOrders(userId: string) {
  const pool = await readPool();
  const { rows } = await pool.query(
    `SELECT id, status, total_minor FROM orders
      WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
    [userId]
  );
  return rows;
}

// The confirmation page must show the row the user just created.
export async function getOrderForConfirmation(orderId: string, writeLsn: string) {
  const pool = await readPool();
  if (pool === primary) {
    const { rows } = await pool.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
    return rows[0];
  }

  const { rows: gate } = await pool.query(
    `SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS caught_up`,
    [writeLsn]
  );

  // If the replica has not replayed the write, read from the primary instead.
  const { rows } = await (gate[0].caught_up ? pool : primary).query(
    `SELECT * FROM orders WHERE id = $1`,
    [orderId]
  );
  return rows[0];
}
```

```ts tab="NestJS" group="service"
import { Injectable } from "@nestjs/common";
import { Pool } from "pg";

@Injectable()
export class OrdersService {
  constructor(
    private readonly primary: Pool,
    private readonly readPool: () => Promise<Pool>
  ) {}

  async listOrders(userId: string) {
    const pool = await this.readPool();
    const { rows } = await pool.query(
      `SELECT id, status, total_minor FROM orders
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [userId]
    );
    return rows;
  }

  async createOrder(input: NewOrder) {
    // Same primary write, same LSN token for the freshness gate.
    const { rows } = await this.primary.query(
      `INSERT INTO orders (user_id, total_minor) VALUES ($1, $2)
       RETURNING *, pg_current_wal_insert_lsn()::text AS lsn`,
      [input.userId, input.totalMinor]
    );
    return rows[0];
  }
}
```

> [!WARNING]
> Routing "all reads" to replicas is the mistake that produces 700 ms stale confirmations and, worse, an inventory check that passes on data from before the last sale. Enumerate the endpoints that must be fresh — post-write views, permission checks, inventory and pricing at checkout, anything a support agent uses to answer a complaint — and send those to the primary on purpose, not by accident.

## Production notes

- Size read pools per replica, not one global pool. Three replicas times 40 connections is 120 connections on the primary side if you also count replication and poolers.
- Put a pooler in front of replicas when the application fleet is large; replica connection limits are usually lower than they look because replay needs memory too.
- Set `statement_timeout` on replica reads, and a different, longer timeout for the analytics replica. An unbounded read on a replica holds back replay.
- Use a dedicated analytics replica with `hot_standby_feedback` and a long `max_standby_streaming_delay`; keep the user-facing replicas with defaults so they stay caught up.
- Configure libpq with `target_session_attrs=read-write` for the primary connection string so a promoted connection does not silently switch roles.
- Set the application's connection retry with backoff and jitter. A promotion causes every pool to reconnect at once.
- Keep cache TTLs and replica lag in one conversation: a 30 s cache in front of a 2 s replica is fine; a 30 s cache in front of a write-then-read flow is a bug.
- Run migrations on the primary only; long `ALTER TABLE` operations generate WAL that every replica must replay.
- Test promotion in staging with real connection strings and real pool behavior, and time it. A five-minute failover changes your error budget.

## Bottlenecks

- **Read volume on the primary.** The primary serializes WAL, serves writes, and serves reads; replicas remove only the last part.
- **Single-threaded replay.** Replay cannot be parallelized on a standby, so a replica is worst-case one writer's throughput behind.
- **Replay conflicts.** Long reads can block cleanup, and `max_standby_streaming_delay` cancels them.
- **Replica CPU and buffer cache.** Replicas pay for both replay and reads. Read-only does not mean free.
- **Connection multiplication.** Every application instance adds connections to every replica.
- **Network bandwidth for WAL.** A write-heavy primary can saturate the link each replica needs.
- **Cross-zone round trips.** Read latency includes the extra hop between the application zone and the replica zone.
- **Cache misses at the replica.** A freshly added replica has cold caches and looks slow for minutes.
- **Application pool errors during promotion.** The read pool points at a hostname that just changed roles.

## Prevention

- Keep read queries indexed, projected, and paginated; replicas scale volume, not cost per query.
- Review read-your-writes requirements for every new endpoint, and note them in the API contract.
- Monitor lag per replica and alert at 2x the freshness budget, not at a fixed number that suits nobody.
- Remove unhealthy replicas from rotation automatically and re-add them only after they catch up.
- Keep a per-replica connection budget and revisit it when the fleet grows.
- Load-test failover, including the reconnect storm when every pool reconnects to the new primary.
- Add a circuit breaker in front of both primary and replicas so a slow database does not become a slow API with unbounded queues.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Read replicas | Horizontal read capacity, analytics isolation | Lag, more nodes, more connections |
| Synchronous `remote_apply` | Read-your-writes on any caught-up standby | Higher write latency, availability coupling |
| Primary-only reads | Strong consistency, simple mental model | No read offload |
| Random replica routing | Even load with no state | Uneven health, silent staleness |
| Lag-gated routing | Correct freshness, automatic failover | One extra query per read |
| Session pinning | Simple to reason about | Extra primary load for a few seconds after each write |
| Dedicated analytics replica | Protects user-facing replicas | Another instance to run |
| Cache in front of replicas | Very fast hot reads | Staleness and invalidation complexity |

## Common mistakes

- Routing every read to replicas, including views that display a write from the same request.
- Measuring lag with a single sample instead of its maximum over the last hour.
- Choosing a replica at random with no health or lag check, so one sick replica causes intermittent stale or slow reads.
- Adding replicas to solve a write-bound primary.
- Adding replicas without a pooler, then hitting connection limits on both sides.
- Running long reports on the only replica that serves user traffic.
- Forgetting replicas are read-only: running migrations, `VACUUM FULL`, or sequences against them.
- Treating a replica as a backup; replication copies mistakes and drops at the speed of the primary.
- Assuming synchronous replication is configured when only `synchronous_commit` was set without `synchronous_standby_names`.
- Not testing promotion, so the first failover is also the first reconnect test.
- Leaving `hot_standby_feedback = off` and wondering why a 40 s dashboard query disappears with a cancellation.
- Keeping a large cache in front of a stale replica and blaming the database for the staleness.

## Metrics to watch

- Replica lag in seconds and bytes: `replay_lag`, `pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)`, and the maximum over the last hour.
- `pg_stat_replication.state` per replica — `streaming` versus `catchup` explains most read errors.
- Replay conflict counters in `pg_stat_database`: `confl_snapshot`, `confl_lock`, `confl_bufferpin`, `confl_deadlock`.
- Queries cancelled by recovery conflicts, and reads that fell back to the primary.
- Read split: primary versus replica reads per endpoint, and how often the LSN gate sent a read to the primary.
- Primary CPU, read IOPS, WAL bytes per second, and commit latency p50/p99.
- Connections in use per pool, wait time to acquire a connection, and pool errors.
- Cache hit ratio on the primary and on each replica.
- Promotion duration and the 5xx rate during a failover drill.

## Key takeaways

- Confirm the read ratio and the top queries by total time before adding topology; replicas scale read volume, not query cost per row.
- Replication is asynchronous by default, so a replica can be correct and still be behind.
- Read-your-writes is a per-endpoint decision: pin, gate on LSN, use `remote_apply`, or read the primary.
- Replay is single-threaded and conflicts with long reads; isolate analytics before it costs you a user-facing replica.
- Replicas multiply connections and failure domains. Budget both, and test promotion.

## Next

Read [Write-heavy database](/topics/write-heavy-db) for the write-side counterpart, then [Too many database connections](/topics/too-many-db-connections) for the pool math behind every replica you add. For the caching layer in front of these reads, continue with [Redis in production](/topics/redis).
