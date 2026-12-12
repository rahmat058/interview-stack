---
title: Too many database connections
summary: Why a pool that is fine on one laptop collapses at twenty-four replicas — connection math, PgBouncer transaction pooling, pool telemetry, timeouts, and the queueing behaviour that turns a database problem into an application outage.
difficulty: intermediate
topic: too-many-db-connections
catalogTracks: [backend-system-design]
tags: [scenario, database, connection-pool, pgbouncer, postgresql, concurrency, capacity-planning]
objectives:
  - Recognize connection exhaustion from its error text and its latency shape
  - Size pools per instance from a database connection budget, not a guess
  - Add PgBouncer or a managed pooler without breaking session state
  - Prevent slow queries and idle transactions from holding connections
  - Instrument pool saturation so the queue is visible before it times out
---

## Overview

The scenario in this lesson is the checkout API at `shop.example.com`: a Node.js service in Express, deployed on Kubernetes with a horizontal pod autoscaler, reading and writing a PostgreSQL primary with a 16-vCPU box, `max_connections = 500`, and two read replicas. Each pod creates a `pg.Pool` with `max: 20`. That number was chosen because it felt generous on a developer laptop.

At 20 pods it works: 20 × 20 = 400 connections against a 500 limit, which looks safe until you notice `superuser_reserved_connections`, the migration job, the two replicas' client, and the analytics read-only role. During a Black Friday campaign the autoscaler did what it was told and doubled the deployment to 24 pods in under four minutes. 24 × 20 = 480 client connections. PostgreSQL answered with `FATAL: sorry, too many clients already` for every new connection attempt, the pools in every pod were full of sessions that could not be replaced, and traffic that had been at p99 180 ms was at p99 6.4 seconds — while the database CPU sat at 31 percent. The database was not slow. It was out of doorways.

The failure is interesting because the metric everyone watches, database CPU, looked healthy. What actually saturated was a fixed resource: PostgreSQL backends. Each backend is a process with its own memory, its own scheduler slot, and its own entry in the lock manager. Connections are a capacity limit like any other, and they scale with instance count, not with the size of the pool on one instance.

> [!INFO]
> A pool belongs to one process. A `node` process with four `cluster` workers, or a NestJS app on four CPU cores with `cluster`, holds four independent pools, not one shared pool of 20. Container-level memory limits scale the same way: the number of client sockets is `replicas × processes × pool.max`, and every one of those numbers is something you set independently.

## Symptom

The symptoms cluster into three recognisable shapes.

| Observation | What it tells you |
| --- | --- |
| `FATAL: sorry, too many clients already` | `max_connections` reached; the failure is admission, not query speed |
| `remaining connection slots are reserved for non-replication superuser connections` | Non-superuser roles are exhausted; only reserved slots remain |
| Pool acquire errors such as `timeout exceeded when trying to connect` | The pool queue hit `connectionTimeoutMillis` before a slot freed |
| Latency rises while database CPU is moderate or low | Requests are waiting for a connection, not for query execution |
| Throughput plateaus and then drops | Each new replica removes capacity from the replicas already running |
| Errors cluster after a deploy or an autoscale event | The connection count scales with pod count, and the budget did not |

The distinguishing feature of connection exhaustion versus a slow query is where the time goes. A slow query shows high database CPU, high `pg_stat_activity` active count, and a slow `pg_stat_statements` entry. Connection exhaustion shows high `pg_stat_activity` idle count, low active count, pool `waitingCount` above zero, and request time dominated by queue time before a single SQL statement is sent.

## Diagnose

Start from the database, not from the application. The question is not "how many connections do we have" but "who is holding them and what for".

```mermaid title="Connection fan-in with and without a pooler"
flowchart TD
  A1[App replica 1] --> P1[Pool max 20]
  A2[App replica 24] --> P2[Pool max 20]
  P1 --> DB[(PostgreSQL max_connections 200)]
  P2 --> DB
  B1[App replica 1] --> Q1[Client pool 60]
  B2[App replica 24] --> Q2[Client pool 60]
  Q1 --> PB[PgBouncer pool 50]
  Q2 --> PB
  PB --> DB2[(PostgreSQL 60 server connections)]
```

The top half is the incident: the fan-in is unbounded because the autoscaler is unbounded. The bottom half is the fix: the database sees a constant number of server connections no matter how many replicas exist, and the pooler absorbs the burst.

```mermaid title="What one request does when the pool is full"
sequenceDiagram
  participant R as Request handler
  participant P as pg Pool
  participant D as PostgreSQL backend
  R->>P: acquire
  alt slot available
    P->>D: reuse idle backend
    D-->>P: rows
    P-->>R: connection returned to idle
  else pool saturated
    R->>P: wait until connectionTimeoutMillis
    P-->>R: connect timeout error
    Note over R,P: the SQL was never sent
  end
```

```sql tab="PostgreSQL" group="dbconn-diagnose" groupTitle="Finding who holds the connections"
-- Count real client backends by state. A healthy online primary is mostly idle.
SELECT state, count(*) AS backends
FROM pg_stat_activity
WHERE backend_type = 'client backend'
GROUP BY state
ORDER BY backends DESC;

-- Who is sitting on a session, and for how long?
SELECT pid,
       usename,
       application_name,
       client_addr,
       state,
       now() - state_change AS in_state_for,
       left(query, 60)    AS last_query
FROM pg_stat_activity
WHERE backend_type = 'client backend'
  AND state <> 'active'
ORDER BY state_change
LIMIT 20;

-- Idle in transaction is worse than idle: it pins a snapshot and blocks vacuum.
SELECT count(*) FILTER (WHERE state = 'idle in transaction')                        AS idle_in_tx,
       max(now() - state_change) FILTER (WHERE state = 'idle in transaction')       AS longest
FROM pg_stat_activity;

SHOW max_connections;
SHOW superuser_reserved_connections;
```

```bash tab="PgBouncer" group="dbconn-diagnose"
# The admin console is a virtual database named pgbouncer.
psql -h 127.0.0.1 -p 6432 -U pgbouncer pgbouncer -c "SHOW POOLS;"
psql -h 127.0.0.1 -p 6432 -U pgbouncer pgbouncer -c "SHOW STATS;"
psql -h 127.0.0.1 -p 6432 -U pgbouncer pgbouncer -c "SHOW CLIENTS;"

# cl_waiting above zero means clients are queuing in the pooler, not in PostgreSQL.
# sv_active near default_pool_size means the server pool is the bottleneck.
```

```ts tab="Application" group="dbconn-diagnose"
// node-postgres exposes the whole pool state; export it before the incident.
const snapshot = {
  total: db.totalCount,     // open client connections owned by this process
  idle: db.idleCount,       // ready to be checked out
  waiting: db.waitingCount, // requests queued for a connection
  max: 16,
};

if (snapshot.waiting > 0) {
  logger.warn(snapshot, "pool saturated; requests are queuing");
}
```

A clean diagnostic loop: check `pg_stat_activity` for idle and idle-in-transaction counts, check `pgbouncer` `SHOW POOLS` for `cl_waiting`, check the application pool for `waitingCount`, then read the deployment object's replica count. If connections ≈ replicas × pool max × processes, you have a capacity-planning problem, not a database bug.

## What a connection pool does — and what it does not do

A pool is an admission controller wrapped around an expensive handshake. It is not a throughput multiplier, and it is not global.

| A pool does | Why it matters |
| --- | --- |
| Reuse TCP connections and skip repeated authentication | A PostgreSQL startup costs a TCP handshake, TLS, an auth round trip, and backend fork: single-digit milliseconds on a LAN, worse with TLS and SCRAM |
| Bound in-flight queries per process | Concurrency at the database becomes a number you chose instead of a number produced by traffic |
| Queue requests in FIFO order instead of failing immediately | Short bursts are absorbed without erroring the user |
| Fail fast when the queue is too long | `connectionTimeoutMillis` converts a 30-second hang into a 2-second error you can retry or shed |
| Replace broken connections | A backend restart, a network reset, or a failover does not poison the pool permanently |
| Report its own state | `totalCount`, `idleCount`, and `waitingCount` are the first metrics of a saturation incident |

| A pool does not do by itself | Use instead |
| --- | --- |
| Raise database throughput beyond what cores can execute | Fewer, faster queries; indexes; caching |
| Share connections across processes or pods | PgBouncer, a managed pooler, or a smaller replica count |
| Enforce a global connection ceiling | A pooler with `max_db_connections`, or a connection budget checked in CI |
| Make transaction pooling safe for session state | Session pooling mode, or remove the session state |
| Protect the database from long-running queries | `statement_timeout`, `idle_in_transaction_session_timeout` |
| Prevent a slow query from holding a connection | Query tuning and index work |
| Survive an autoscaler that doubles replicas | A capped `maxReplicas` and a pool size derived from that cap |
| Replace observability of the pool queue | Pool metrics exported per process |

> [!WARNING]
> Transaction pooling mode is not transparent. `SET`, `LISTEN`, temporary tables, `PREPARE`d statements, advisory locks held across transactions, and `pg_advisory_lock` all assume a session that outlives one transaction. Under transaction pooling the next statement may land on a different server connection. Move session-scoped state into the transaction with `SET LOCAL`, configure defaults at the role level with `ALTER ROLE ... SET`, or use session pooling for the few routes that genuinely need it.

## How it works

A PostgreSQL connection is a server process. When a client connects, the postmaster forks a backend that allocates a few megabytes of baseline memory, plus per-sort and per-hash memory that can reach `work_mem` several times over inside one complex query. Then it sits in the scheduler. Two hundred backends that are mostly idle cost memory; two hundred backends that are all active cost far more, because `max_connections` large enough to allow that much parallelism is already beyond the core count that can run it.

The practical ceiling is not `max_connections`. It is roughly two to four times the vCPU count for OLTP work, because beyond that the operating system spends its time in context switches and the lock manager gains contention. A 16-vCPU primary is comfortable with 32 to 64 concurrent *active* queries. Everything above that should be queued somewhere you can see: in the application pool, or in the pooler.

That gives the sizing method:

| Input | Example value | Where it comes from |
| --- | --- | --- |
| `max_connections` | 500 | Server setting |
| Reserved for ops, migrations, replication, monitoring | 100 | `superuser_reserved_connections` plus deliberate headroom |
| Usable client budget | 400 | `max_connections - reserved` |
| Peak replica count | 24 | Autoscaler `maxReplicas`, not the current count |
| Processes per replica | 1 | One Node process per pod, or `cluster` workers |
| Pool max per process | 16 | `floor(400 × 0.9 / 24)` |
| Server connections behind PgBouncer | 60 | `default_pool_size 50` plus admin headroom |

Pool size also changes the throughput ceiling. A pool of 16 with 2 ms queries can sustain about 8,000 queries per second per process by Little's law (`concurrency = throughput × latency`). The same pool with 50 ms queries sustains about 320 per second. If a query becomes ten times slower, the pool appears to shrink tenfold: requests queue, they do not slow down proportionally. That is why connection exhaustion is usually a symptom of a query regression rather than a cause.

```mermaid title="Where a request waits"
flowchart LR
  Req[Incoming request] --> Concurrency[Request concurrency cap]
  Concurrency --> Pool{Pool slot free}
  Pool -->|yes| Query[Execute query]
  Pool -->|no, queue full| Shed[Fail fast with 503]
  Query --> Release[Release connection]
  Release --> Pool
```

## Fix

The fix has three layers: size the pool from the budget, bound the fan-in with a pooler, and cap the autoscaler so the budget cannot be exceeded.

### Size the pool per process

```ts title="db/pool.ts — the number that looked safe on a laptop" tab="Naive" group="dbconn-pool" groupTitle="Pool configuration, naive versus sized"
import { Pool } from "pg";

// 100 per process. Fine for one developer, catastrophic for 24 replicas:
// 2,400 connections against a 500 connection limit.
export const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 100,
});
```

```ts title="db/pool.ts — sized against a connection budget" tab="Sized" group="dbconn-pool"
import { Pool } from "pg";
import { logger } from "../observability/logger";
import { poolGauge } from "../observability/metrics";

// Budget: 500 max_connections - 100 reserved = 400 usable.
// Peak: 24 replicas x 1 process. 400 * 0.9 / 24 = 15, so 16 with rounding.
const POOL_MAX = Number(process.env.DB_POOL_MAX ?? 16);

export const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: POOL_MAX,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 2_000,
  statement_timeout: 10_000,
  query_timeout: 10_000,
  application_name: `shop-api-${process.env.REGION ?? "us-east"}`,
});

// A backend restart must not become an unhandled error that kills the process.
db.on("error", (error) => {
  logger.error({ err: error }, "idle postgres client error");
});

// Export the queue, not just the usage. waitingCount is the incident signal.
const exportPoolState = () => {
  poolGauge.set({ state: "total" }, db.totalCount);
  poolGauge.set({ state: "idle" }, db.idleCount);
  poolGauge.set({ state: "waiting" }, db.waitingCount);
};

setInterval(exportPoolState, 5_000).unref();
```

`application_name` is worth the five minutes it takes. During an incident it is the difference between "400 idle connections" and "400 idle connections, 380 of them from `shop-api-us-east` on the previous release".

### Bound the fan-in with a pooler

```ini title="pgbouncer.ini" tab="PgBouncer" group="dbconn-pooler" groupTitle="PgBouncer in front of PostgreSQL"
[databases]
; One database entry is enough. Keep the pool small and predictable.
app = host=postgres-primary.internal port=5432 dbname=app

[pgbouncer]
listen_addr = 0.0.0.0
listen_port = 6432

; Transaction pooling: a server connection is held only for the transaction,
; so 2,000 clients can share 50 server connections.
pool_mode = transaction
max_client_conn = 2000
default_pool_size = 50

; Hard ceiling on server connections per database, so one noisy service
; cannot consume the whole PostgreSQL budget.
max_db_connections = 60

; Do not let a saturated pooler queue a request forever.
query_wait_timeout = 5

; Recycle server connections that sat idle, and refuse to keep broken ones.
server_idle_timeout = 60
server_lifetime = 3600
server_reset_query = DISCARD ALL
```

```ts title="db/pool.ts — client pool behind the pooler" tab="Application" group="dbconn-pooler"
import { Pool, PoolClient } from "pg";

// Clients of PgBouncer are cheap: they are sockets, not PostgreSQL backends.
// This pool is bounded by max_client_conn, not by max_connections.
export const db = new Pool({
  host: process.env.PGBOUNCER_HOST ?? "pgbouncer.internal",
  port: 6432,
  database: "app",
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  max: 60,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 2_000,
});

// Session-level SET can leak to the next client under transaction pooling.
// Apply the limit inside the transaction instead, where it is scoped.
export async function withTimeout<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = '10s'");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
```

A second, equally valid answer is role-level defaults, which survive pooling because they apply when the server connection is opened rather than per client:

```sql title="sql/roles.sql"
-- Applies to every server connection opened by this role, including pooled ones.
ALTER ROLE shop_app SET statement_timeout = '10s';
ALTER ROLE shop_app SET idle_in_transaction_session_timeout = '15s';
```

### Cap the fan-in from the deploy side

- Set `maxReplicas` on the autoscaler from the connection budget, not from a round number. With a budget of 400 and a pool of 16, `maxReplicas: 24` is the ceiling.
- Keep a separate, low-limit pool (or a separate pooler database entry) for migrations and background workers, so a backfill cannot starve checkout.
- Run migrations as a job with `max: 1`, never from every pod at startup.
- Set `idle_in_transaction_session_timeout` so a forgotten `BEGIN` cannot pin a snapshot for an hour.

> [!INFO]
> Read replicas are not free capacity. A read replica accepts its own `max_connections`, so pointing half the traffic at a replica splits the fan-in across two smaller budgets. That is often the cheapest fix, and it is the reason a replica should be sized for the pool math rather than for the primary's disk.

## Production notes

- **Deploy-time pool math is the real invariant.** Any change to `maxReplicas`, process count per pod, or pool size changes the database's connection count. Write the multiplication in the service README, and make it a review checklist item.
- **Keep `statement_timeout` below `connectionTimeoutMillis` budgets.** A 10-second statement timeout inside a 2-second acquire timeout is consistent; a 60-second statement timeout inside 400 connections is how a single bad query consumes the whole budget.
- **Never hold a connection across an external call.** Do the HTTP request, the S3 upload, or the email send after `client.release()`. A transaction that waits three seconds for a vendor holds a backend for three seconds.
- **Recycle on failover.** On a primary failover every pooled connection points at a dead backend. The pool's `error` handler plus a listener on the failover event should close and refill, or the app should be restarted as part of the failover runbook.
- **Watch replica lag before adding replicas.** Routing reads to a replica fixes connections and can introduce stale reads. Measure lag and pin read-your-writes paths to the primary.
- **Managed poolers change the defaults.** RDS Proxy and PgBouncer differ in prepared-statement support and in how pinned sessions are released. Test the ORM's query patterns against the pooler before rollout, not after.
- **PgBouncer is single-threaded per process.** Its own CPU is a bottleneck at high client counts; run one PgBouncer per node or per zone and size `max_client_conn` against its file descriptor limit.

## Bottlenecks

- **PostgreSQL backend ceiling.** `max_connections` is a hard wall with a cryptic error. It is reached before the database is busy.
- **Core count and lock contention.** Active concurrency above about 2–4× vCPU reduces throughput, so a bigger pool can make queries slower.
- **Pool queue.** When `waitingCount` is sustained, tail latency grows linearly with the queue length; the 99th percentile is really "queue depth × service time".
- **Connection setup cost.** TLS, SCRAM, and backend forks make a cold pool expensive; a deploy that reconnects every pod at once produces a connection storm.
- **Idle in transaction.** Holds locks, pins an old snapshot, and blocks vacuum, which turns into bloat and worse queries later.
- **PgBouncer CPU and file descriptors.** One event loop per process, one descriptor per client. `max_client_conn` above the `ulimit -n` shows up as refused connections.
- **Autoscaler reaction time.** A pod that starts in 40 seconds opens its pool at the end of the surge, when the database is already at its ceiling.
- **Migrating traffic during failover.** Every reconnect at once is a thundering herd; jittered reconnect backoff matters.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Small pool per instance | Protects the database, predictable ceiling | Less per-instance concurrency; requests queue sooner |
| Large pool per instance | Absorbs per-instance bursts | Multiplies across replicas and hits `max_connections` |
| Pooler in transaction mode | Many clients, few backends, fast failover | Session-state limitations; prepared statements need care |
| Pooler in session mode | Fully transparent to the driver | Almost no multiplexing benefit |
| Managed pooler | No servers to patch | Pinning behaviour and opaque limits |
| Request concurrency cap | Load becomes predictable | Users wait or are shed |
| Read replicas | Splits connection and read load | Stale reads and a second budget to manage |
| Autoscaler cap | Keeps the connection math honest | Less elasticity during a genuine surge |

## Common mistakes

- Setting `max` from a laptop experiment instead of from `max_connections` divided by peak replicas.
- Forgetting that a pool is per process, so `cluster` workers or a sidecar multiply the count.
- Leaving the autoscaler unbounded while treating the pool size as the safety limit.
- Using a new `Client` per request instead of one pool per process — this is the version of the bug that also adds 5 ms of handshake to every request.
- Creating a pool at module scope in a serverless function and wondering why concurrency produces hundreds of connections.
- Holding a connection while calling an external API, sending an email, or waiting on a queue.
- Setting `statement_timeout` at the session level under transaction pooling and having it leak to another tenant's request.
- Adding PgBouncer and keeping a per-pod pool of 100, which just moves the queue.
- Monitoring average query latency and never exporting `waitingCount`.
- Treating idle connections as harmless: 400 idle backends still cost memory and still count against the limit.
- Running migrations from application startup, so every new pod competes for a connection slot.
- Assuming a bigger `max_connections` is a fix; it moves the wall and lowers per-query throughput.

## Metrics to watch

- **Pool saturation:** `totalCount`, `idleCount`, `waitingCount`, and pool acquire wait time p50/p99 per process.
- **Acquire failures:** count of `connectionTimeoutMillis` errors, split by route.
- **Connection count versus budget:** `pg_stat_database.numbackends` and `pg_stat_activity` client backends as a percentage of `max_connections`.
- **State split:** active, idle, and idle-in-transaction backends. A rising idle share during an incident is the fingerprint of this failure.
- **Idle-in-transaction age:** maximum `now() - state_change` for idle-in-transaction sessions; alert well before `idle_in_transaction_session_timeout`.
- **Connection churn:** new connections per second versus queries per second. High churn means a pool is being recreated or a timeout is closing healthy connections.
- **Pooler pressure:** `cl_waiting`, `sv_active` versus `default_pool_size`, `maxwait`, and `avg_wait_time` from `SHOW POOLS`.
- **Query latency:** `pg_stat_statements` mean and p99 per query, because a tenfold latency regression looks exactly like a smaller pool.
- **Database headroom:** `max_connections` minus current connections, alerting at 20 percent remaining.

## Prevention

- Derive pool size from a written connection budget, and re-derive it whenever `maxReplicas` changes.
- Put the multiplication in a test or a CI check: if `replicas × processes × pool.max > 0.9 × usable`, fail the build.
- Alert on sustained `waitingCount` and on acquire timeouts, not only on 5xx.
- Keep transactions short and never inside them make a network call to a third party.
- Set `statement_timeout`, `idle_in_transaction_session_timeout`, and `connectionTimeoutMillis` on every pool, in every service.
- Load test at the maximum replica count, not on one instance, and include a slow-query scenario.
- Rehearse a failover, because a pool full of dead connections is a second incident hiding behind the first.

## Key takeaways

- Total connections scale with instances and processes, not with the pool size you remember setting.
- `max_connections` is an admission limit, not a performance target; useful active concurrency is roughly 2–4× vCPU.
- Size the pool from a database budget, cap the autoscaler from the same budget, and write the multiplication down.
- A pool is per process; PgBouncer is what makes the count global.
- Transaction pooling requires giving up session state, or scoping it with `SET LOCAL` and role-level defaults.
- Slow queries shrink the effective pool. Fix the query before raising `max`.
- Export `waitingCount` and pool acquire latency; they identify this incident in one glance.

## Next

Read [Slow search](/topics/slow-search) for the query that usually causes the slowdown behind the connection problem, then [Too much traffic](/topics/too-much-traffic) for the autoscaler and load-balancer side of the same capacity budget.
