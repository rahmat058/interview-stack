---
title: Transactions, isolation, and ACID in PostgreSQL
summary: ACID as four concrete guarantees, MVCC and row-version internals, choosing an isolation level per anomaly, row and advisory locks, queue patterns with SKIP LOCKED, idempotent upserts and the outbox pattern, retryable transactions in Express and NestJS, and the metrics that explain lock waits and bloat.
difficulty: advanced
topic: acid-properties
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [postgresql, sql, transactions, acid, isolation, concurrency, deadlocks, express, nestjs]
objectives:
  - Explain ACID with concrete failure scenarios
  - Choose an isolation level based on the anomaly you must prevent
  - Use row locks and advisory locks without creating deadlocks
  - Wrap transactions correctly in Express and NestJS
  - Diagnose lock waits, bloat, and serialization failures in production
---

## Overview

ACID describes the guarantees a transaction gives you:

- **Atomicity** — all statements commit, or none do.
- **Consistency** — constraints hold before and after the transaction.
- **Isolation** — concurrent transactions do not see each other's partial work.
- **Durability** — committed data survives a crash.

The real life example in this lesson is a ticketing platform at `tickets.example.com`. An on-sale opens at 10:00 and sends roughly 1,800 reservation attempts per second at the single most contended row in the system: the event's `seats_available` counter. The reservation path is two statements — decrement the counter, insert a reservation — and both must land or neither may.

Three incidents shaped the current design:

- **Oversell.** The original code read `seats_available`, checked it in JavaScript, and then wrote the new value. Under `READ COMMITTED` two transactions both read `1`, both wrote `0`, and the venue sold 34 seats it did not have. The conditional `UPDATE ... WHERE seats_available > 0` replaced it and made the check part of the write.
- **Deadlocks under load.** A batch job updated reservations ordered by `id` while the reservation path updated them ordered by `created_at`. PostgreSQL detected the cycle and aborted one side with `40P01`; the API returned a 500 for a request that should have retried.
- **Serialization failures after a correctness fix.** Moving the seat-map path to `SERIALIZABLE` stopped the phantom-seat bug but produced a steady 3 percent of `40001` aborts, which only became harmless once every caller retried with jitter.

The interview depth is in isolation. PostgreSQL defaults to `READ COMMITTED`, which is fine for many workloads but does not prevent every anomaly. You need to know which anomaly each level prevents and what it costs.

## What ACID guarantees — and what it does not do

| A transaction guarantees | What it actually means in PostgreSQL |
| --- | --- |
| Atomicity across statements | One WAL flush at commit; a crash rolls back the whole transaction |
| Atomicity across an error | Any statement error aborts the transaction until `ROLLBACK` or a savepoint |
| Consistency of constraints | `CHECK`, `UNIQUE`, and foreign keys are verified before commit |
| Isolation within one snapshot | Readers see a consistent point in time without blocking writers |
| Durability at commit | With `synchronous_commit = on`, the commit is flushed before the client is told it succeeded |
| Ordering within a session | Statements in a transaction execute in order and see their own writes |
| Rollback of a partial write | No other session ever observes a half-written transaction |
| Blocking-based mutual exclusion | `SELECT ... FOR UPDATE` serializes writers on the same row |
| Deadlock detection | PostgreSQL finds the cycle after `deadlock_timeout` and aborts one side |

| A transaction does not guarantee by itself | What to use instead |
| --- | --- |
| Isolation across two different databases | Outbox plus an idempotent consumer, or a saga |
| Exactly-once side effects on an external API | An idempotency key stored in the same transaction |
| No lost updates at `READ COMMITTED` | Row locks, a conditional `UPDATE`, or a higher isolation level |
| No write skew at `REPEATABLE READ` | `SERIALIZABLE`, or a materialized conflict row |
| Fair ordering between transactions | Nothing. Transactions have no priority, only locks |
| Invisible uncommitted work | Read uncommitted does not exist; PostgreSQL maps it to `READ COMMITTED` |
| Automatic retries | Your code. `40001` and `40P01` are expected outcomes |
| Protection from a long-running reader | It holds a snapshot and delays `VACUUM`; only timeouts help |
| Distributed commit across services | Two-phase commit, or avoid the need with one owner per fact |

> [!INFO]
> `READ UNCOMMITTED` is accepted as a syntax but silently promoted to `READ COMMITTED`. PostgreSQL never shows uncommitted rows, because MVCC makes them physically invisible to other snapshots rather than merely hidden by a lock. So the classic "dirty read" anomaly cannot happen here, but "I set read uncommitted for speed" is a no-op, not a tuning knob.

## ACID in one scenario

Transferring a seat reservation between two users:

1. Decrement the old reservation's seat count.
2. Increment the new reservation's seat count.

Without atomicity, a crash between the two statements leaks or duplicates a seat. Without isolation, two transfers can both read the same count and write conflicting results. Without durability, a committed transfer can vanish after a crash. Without consistency, a check constraint can be violated by a partial state.

## How MVCC works

PostgreSQL uses multi-version concurrency control. Writers create new row versions; readers see a consistent snapshot without blocking writers. Old versions are cleaned up by `VACUUM`.

```mermaid title="Two transactions over one row version"
flowchart TD
  V1[Row version xmin 100 value 3] --> ReadA[Tx A snapshot sees 3]
  V1 --> WriteB[Tx B updates to 2]
  WriteB --> V2[New version xmin 101 value 2]
  V2 --> ReadB[Tx B reads its own write]
  ReadA --> Still[Tx A still sees 3 from its snapshot]
  V2 --> Commit{Commit}
  Commit -->|commit| Keep[Old version stays until no snapshot needs it]
  Commit -->|rollback| Drop[New version marked dead immediately]
  Keep --> Vac[VACUUM removes dead versions]
```

Every row version carries two hidden columns: `xmin`, the transaction that created it, and `xmax`, the transaction that deleted or superseded it. A snapshot is a set of transaction ids considered "in progress"; a version is visible if it was created by a committed transaction in the snapshot and not deleted by one. That is the entire mechanism, and three operational consequences follow directly from it:

- **Readers never block writers and writers never block readers.** A `SELECT` does not take a row lock.
- **`UPDATE` on the same row serializes.** Two concurrent updates to one row still conflict, and the second waits for the first to commit, then re-evaluates its predicate against the new version.
- **Dead versions accumulate.** A transaction that stays open pins the snapshot horizon, so `VACUUM` cannot remove any version created after it started. One forgotten `idle in transaction` session can grow a table by gigabytes.

An `UPDATE` that changes no indexed column and fits in the same page can be a **HOT update**: the new version goes on the same page and no index entry changes. Lowering `fillfactor` leaves room for that and is the cheapest fix for index bloat on update-heavy tables.

Because a concurrent update makes the second writer wait and then re-check, `READ COMMITTED` can still produce a lost update when the value is read in one statement and written in another:

```mermaid title="Concurrent transaction conflict"
sequenceDiagram
  participant A as Tx A
  participant B as Tx B
  participant DB as PostgreSQL
  A->>DB: BEGIN; SELECT balance = 100
  B->>DB: BEGIN; SELECT balance = 100
  A->>DB: UPDATE balance = 80; COMMIT
  B->>DB: UPDATE balance = 70; COMMIT
  DB-->>B: Lost update unless locked or serialized
```

## Isolation levels and anomalies

| Level | Dirty read | Non-repeatable read | Phantom read | Serialization failure |
| --- | --- | --- | --- | --- |
| Read uncommitted | Possible in theory | Possible | Possible | Rare |
| Read committed (default) | No | Possible | Possible | Rare |
| Repeatable read | No | No | No in PostgreSQL | Possible |
| Serializable | No | No | No | Likely under contention |

PostgreSQL implements `READ UNCOMMITTED` as `READ COMMITTED`. Its `REPEATABLE READ` also prevents phantoms by using a snapshot for the whole transaction.

- **Non-repeatable read** — you read the same row twice and get different values because another transaction committed in between.
- **Phantom read** — a re-run of a query returns new rows that match the predicate.
- **Lost update** — two transactions read the same value, both write derived values, and one overwrites the other.
- **Write skew** — two transactions read overlapping rows, each writes a different row, and the combined result violates an invariant that neither transaction broke alone. Only `SERIALIZABLE` prevents this.

The lost update is the one that bites application code most often.

## Choosing an isolation level

The level is a per-transaction decision, so different endpoints can make different choices. Pick the cheapest level that makes the invariant true.

```sql tab="Read committed" group="isolation" groupTitle="One transfer at three isolation levels"
BEGIN;
-- Default. Each statement takes a fresh snapshot, so the second read can see
-- a row that another transaction committed in between.
SELECT seats_available FROM events WHERE id = $1;   -- 3
-- ... application work that must not span the commit below ...
SELECT seats_available FROM events WHERE id = $1;   -- 2, another commit landed
UPDATE events SET seats_available = seats_available - 1 WHERE id = $1;
COMMIT;
```

```sql tab="Repeatable read" group="isolation"
BEGIN ISOLATION LEVEL REPEATABLE READ;
-- One snapshot for the whole transaction, so both reads return 3. If another
-- transaction updates this row first, this UPDATE fails with SQLSTATE 40001
-- instead of overwriting it. Retry the whole transaction.
SELECT seats_available FROM events WHERE id = $1;
UPDATE events SET seats_available = seats_available - 1 WHERE id = $1;
COMMIT;
```

```sql tab="Serializable" group="isolation"
BEGIN ISOLATION LEVEL SERIALIZABLE;
-- Serializable Snapshot Isolation adds predicate tracking, so a conflict
-- between rows is caught too: this count and insert cannot be interleaved
-- with another session doing the same thing. Aborts are expected.
SELECT count(*) FROM reservations WHERE event_id = $1 AND status = 'held';
INSERT INTO reservations (event_id, user_id) VALUES ($1, $2);
COMMIT;
-- On 40001, retry from BEGIN. Never retry inside the transaction.
```

The rule that keeps this honest: **`SERIALIZABLE` without a retry loop is a bug.** It is not "stricter and therefore safer" — it converts a silent race into a visible abort, and if nothing retries, the abort becomes a 500.

## Row locks

You still need explicit locks when you read a value and then write based on it. `FOR UPDATE` blocks other writers until commit; `FOR NO KEY UPDATE` is weaker and often enough for a non-key column; `FOR UPDATE SKIP LOCKED` is the queue-friendly variant that skips rows another transaction has already locked.

| Lock clause | Blocks | Use when |
| --- | --- | --- |
| `FOR UPDATE` | Every other row lock on the row | The row's key or value must not change |
| `FOR NO KEY UPDATE` | `FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE` | A normal read-modify-write on a non-key column |
| `FOR SHARE` | All writers, allows other sharers | Read a value that must not change under you |
| `FOR KEY SHARE` | Only `FOR UPDATE` | What foreign key checks take automatically |
| `... NOWAIT` | Nothing — fails immediately if locked | Fast-fail a request rather than queue it |
| `... SKIP LOCKED` | Nothing — skips locked rows | Worker queues and batch claimers |

```sql tab="Row lock" group="locking" groupTitle="Three lock tools for three contention shapes"
BEGIN;
-- The application must read and then write based on the same value,
-- so the row is locked for the duration of the transaction.
SELECT seats_available FROM events WHERE id = $1 FOR UPDATE;

UPDATE events SET seats_available = seats_available - 1 WHERE id = $1;
COMMIT;
```

```sql tab="Queue with SKIP LOCKED" group="locking"
-- Many workers, one queue. Each worker claims rows no other worker holds,
-- so there is no leader election and no duplicate processing.
UPDATE jobs
   SET status = 'processing', started_at = now()
 WHERE id = (
   SELECT id FROM jobs
    WHERE status = 'pending'
    ORDER BY created_at
    FOR UPDATE SKIP LOCKED
    LIMIT 1
 )
 RETURNING id, payload;
```

```sql tab="Advisory lock" group="locking"
-- For cross-row invariants that do not map to a single row.
-- Transaction-scoped: released automatically at commit or rollback.
SELECT pg_advisory_xact_lock(hashtext('group:42:expenses'));
```

For cross-row invariants that do not map to a single row, the advisory lock is transaction-scoped: PostgreSQL releases it automatically at commit or rollback. Keep the lock key stable, scoped as narrowly as possible, and recorded somewhere a reviewer can find it.

> [!WARNING]
> An advisory lock is a global namespace keyed by a 64-bit integer, and `hashtext` collisions are possible across unrelated features. Prefix the string with the subsystem name, keep a registry of keys in code, and never take an advisory lock and a row lock in an order that differs between code paths — that is how a deadlock between two unrelated features happens.

## Transaction patterns

### Read-modify-write

```sql title="postgres/conditional-update.sql"
-- Atomic without an explicit lock: only one statement can decrement.
UPDATE inventory
   SET quantity = quantity - $2
 WHERE sku = $1 AND quantity >= $2
RETURNING quantity;
```

If the update affects zero rows, the stock was insufficient. This is often better than `SELECT ... FOR UPDATE` followed by `UPDATE`.

### Idempotent insert

```sql title="postgres/upsert.sql"
INSERT INTO idempotency_keys (key, request_hash, response)
VALUES ($1, $2, $3)
ON CONFLICT (key) DO NOTHING
RETURNING key;
```

If no row is returned, the key already exists; read the stored response.

### Outbox

Write the business row and an outbox row in the same transaction, then publish the outbox asynchronously. This avoids the dual-write problem.

```sql title="postgres/outbox.sql"
BEGIN;
UPDATE payments SET status = 'succeeded' WHERE id = $1;
INSERT INTO outbox (aggregate_id, event_type, payload)
VALUES ($1, 'payment.succeeded', $2);
COMMIT;
```

The three patterns differ in what they protect against, and mixing them up is a common interview failure:

- **Conditional update** protects against a lost update on a counter. The cost is that the rule must be expressible in SQL, and zero rows means failure.
- **Idempotent insert** protects against a retried `POST` creating a second order. The cost is a place to store the response and a TTL to bound growth.
- **Outbox** protects against the dual-write problem, where the database commits but the publish fails. The cost is a relay process and at-least-once delivery.

## Transactions in Express and NestJS

```ts tab="Express" group="tx" groupTitle="Transaction helper and its caller"
import { Pool, PoolClient } from "pg";

export async function withTransaction<T>(
  db: Pool,
  work: (client: PoolClient) => Promise<T>,
  options?: { isolation?: "read committed" | "repeatable read" | "serializable" }
): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    if (options?.isolation) {
      // Closed union, so the interpolation cannot carry user input.
      await client.query(`SET TRANSACTION ISOLATION LEVEL ${options.isolation}`);
    }
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    // Always release: a leaked client is a leaked transaction.
    client.release();
  }
}
```

```ts tab="Express caller" group="tx"
export async function reserveSeat(db: Pool, eventId: string, userId: string) {
  return withTransaction(db, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE events SET seats_available = seats_available - 1
        WHERE id = $1 AND seats_available > 0`,
      [eventId]
    );
    if (!rowCount) throw new Error("SOLD_OUT");

    const { rows } = await client.query(
      `INSERT INTO reservations (event_id, user_id) VALUES ($1, $2) RETURNING id`,
      [eventId, userId]
    );
    return rows[0];
  });
}
```

```ts tab="NestJS service" group="tx"
// database/transaction.service.ts
import { Inject, Injectable } from "@nestjs/common";
import { Pool, PoolClient } from "pg";
import { PG_POOL } from "./pg.provider";

@Injectable()
export class TransactionService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async run<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
```

```ts tab="NestJS caller" group="tx"
@Injectable()
export class ReservationsService {
  constructor(private readonly tx: TransactionService) {}

  async reserve(eventId: string, userId: string) {
    return this.tx.run(async (client) => {
      const { rowCount } = await client.query(
        `UPDATE events SET seats_available = seats_available - 1
          WHERE id = $1 AND seats_available > 0`,
        [eventId]
      );
      if (!rowCount) throw new ConflictException("SOLD_OUT");

      const { rows } = await client.query(
        `INSERT INTO reservations (event_id, user_id) VALUES ($1, $2) RETURNING id`,
        [eventId, userId]
      );
      return rows[0];
    });
  }
}
```

Pass the same `client` to every repository call inside the transaction. A repository that grabs its own pool connection is outside the transaction and will surprise you.

## The same write in MongoDB

MongoDB's default guarantee is single-document atomicity; multi-document transactions exist but require a replica set. The comparison is worth stating because "MongoDB has no transactions" is no longer true, and "so it is the same as SQL" is not either.

```ts tab="PostgreSQL" group="compare" groupTitle="A balance transfer in both databases"
BEGIN;
UPDATE accounts SET balance_minor = balance_minor - $2
 WHERE id = $1 AND balance_minor >= $2;
-- Zero rows means the debit could not be taken; roll back.
INSERT INTO ledger (from_id, to_id, amount_minor) VALUES ($1, $3, $2);
UPDATE accounts SET balance_minor = balance_minor + $2 WHERE id = $3;
COMMIT;
```

```ts tab="MongoDB" group="compare"
const session = await client.startSession();
try {
  await session.withTransaction(
    async () => {
      const debit = await accounts.updateOne(
        { _id: fromId, balanceMinor: { $gte: amountMinor } },
        { $inc: { balanceMinor: -amountMinor } },
        { session }
      );
      if (debit.modifiedCount === 0) throw new Error("INSUFFICIENT_FUNDS");

      await accounts.updateOne(
        { _id: toId },
        { $inc: { balanceMinor: amountMinor } },
        { session }
      );
      await ledger.insertOne({ fromId, toId, amountMinor, at: new Date() }, { session });
    },
    { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }
  );
} finally {
  await session.endSession();
}
```

| Concern | PostgreSQL | MongoDB |
| --- | --- | --- |
| Default atomic unit | One transaction, many rows | One document |
| Multi-document work | Always available | Requires a replica set or sharded cluster |
| Isolation default | `READ COMMITTED` | Snapshot for transactions, local reads otherwise |
| Write visibility | Commit publishes the snapshot | Write concern decides when it is acknowledged |
| Retry signal | `40001` and `40P01` | `TransientTransactionError` label |
| Contention behaviour | Row locks and predicate tracking | Document-level write conflicts, `WriteConflict` |

## Deadlocks and retries

A deadlock happens when two transactions each hold a lock the other needs. PostgreSQL detects it and aborts one transaction with error code `40P01`.

Prevent deadlocks by acquiring locks in a consistent order and keeping transactions short. When `SERIALIZABLE` or `REPEATABLE READ` aborts with a serialization failure (`40001`), retry the whole transaction with jitter.

```ts title="express/retry.ts"
export async function retryTransaction<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const code = (error as { code?: string }).code;
      const retryable = code === "40001" || code === "40P01";
      if (!retryable || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt + Math.random() * 50));
    }
  }
}
```

Never retry a failed transaction by reusing the same client after a rollback without resetting its state; start a new transaction.

Two details make the retry safe rather than decorative:

- **Retry the whole unit of work, including the read.** A retry that reuses a value read before the abort is just a slower lost update.
- **Cap attempts and count them.** An unbounded retry loop under contention turns a 3 percent abort rate into a queue of doomed transactions. Emit a metric per attempt and alert on the retry rate, not only on the final failure.

## Operations

- Keep transactions short; never wait on an HTTP call inside one.
- Prefer conditional single-statement updates over read-then-write.
- Set `statement_timeout` and `idle_in_transaction_session_timeout` so a stuck session cannot pin the snapshot horizon.
- Set `lock_timeout` on user-facing paths, so a request fails fast instead of queueing behind a hot row.
- Monitor `pg_stat_activity` for long-running transactions and lock waits.
- Remember that every open transaction holds a snapshot and can delay `VACUUM`.
- Do not mix DDL and long-running DML in one transaction in production.
- Order writes to shared rows consistently across every code path; document the order next to the schema.
- Keep `deadlock_timeout` at its default unless you have measured a reason to change it — lowering it makes PostgreSQL spend more CPU checking for cycles that would have resolved themselves.

```sql title="postgres/find-the-blocker.sql"
-- Who is waiting, and on what?
SELECT w.pid            AS waiting_pid,
       w.wait_event_type,
       w.wait_event,
       left(w.query, 60) AS waiting_query,
       b.pid            AS blocking_pid,
       left(b.query, 60) AS blocking_query,
       now() - a.xact_start AS waiting_for
  FROM pg_stat_activity w
  JOIN pg_locks l ON l.pid = w.pid AND NOT l.granted
  JOIN pg_locks bl ON bl.locktype = l.locktype
                  AND bl.database IS NOT DISTINCT FROM l.database
                  AND bl.relation IS NOT DISTINCT FROM l.relation
                  AND bl.page IS NOT DISTINCT FROM l.page
                  AND bl.tuple IS NOT DISTINCT FROM l.tuple
                  AND bl.granted
  JOIN pg_stat_activity b ON b.pid = bl.pid
  JOIN pg_stat_activity a ON a.pid = w.pid;
```

## Bottlenecks

- **One hot row.** Every on-sale request touches one `events` row, so the row lock is the throughput ceiling no matter how many connections you add. Shard the counter or admit via a queue.
- **Lock convoy.** A queue of waiters behind one slow transaction serializes work that could have run in parallel. `lock_timeout` converts the convoy into fast failures.
- **Long transactions and vacuum lag.** A single `idle in transaction` session blocks cleanup for every table it touched, and bloat grows until the session ends.
- **Serializable abort storms.** Under high contention the abort rate rises superlinearly; retries add load, which raises the abort rate further.
- **Deadlock detection cost.** Every conflicting wait that lasts `deadlock_timeout` triggers a cycle check over the whole lock table.
- **Connection count.** PostgreSQL forks a process per connection; 400 connections spend more time on context switching than on queries, and each one holds a snapshot when idle in a transaction.
- **Commit latency.** `synchronous_commit = on` waits for a WAL flush. Batching commits or relaxing to `local` for non-critical writes trades durability for throughput.
- **Index and constraint checks inside the transaction.** A transaction that inserts 10,000 rows performs 10,000 unique probes and foreign key checks before it commits.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Read committed | Cheap, default | Lost updates possible |
| Repeatable read | Stable snapshot | Serialization failures on write conflicts |
| Serializable | Strongest guarantee, no write skew | More retries, more overhead |
| Row locks | Explicit correctness | Contention and deadlocks |
| Conditional update | Atomic, no lock wait | Must express the rule in SQL |
| Short transactions | Better concurrency | Requires careful boundaries |
| `SKIP LOCKED` queue | No leader election, no duplicates | No ordering guarantee across workers |
| Advisory lock | Cross-row mutual exclusion | One global key namespace, easy to deadlock |
| Batch commits | Higher throughput | More work lost on a crash |
| Optimistic retry | No lock holding time | Wasted work per abort |

## Common mistakes

- Reading a value in one statement and writing it in another at `READ COMMITTED`, then calling the result "a transaction" as if that made it safe.
- Switching to `SERIALIZABLE` without a retry loop, and turning a correctness fix into a 3 percent error rate.
- Holding a transaction open across an HTTP call to a payment provider.
- Passing a pool instead of the transaction's `client` into a repository, so half the writes commit outside the transaction.
- Acquiring locks in different orders in two code paths and shipping a deadlock generator.
- Retrying a serialization failure by re-running only the failed `UPDATE` instead of the whole unit of work.
- Forgetting `client.release()` on the error path and leaking a connection per failure.
- Using `SKIP LOCKED` for a workload that requires processing every row in order.
- Leaving `idle in transaction` sessions open from a connection pooler with no timeout.
- Taking an advisory lock and never releasing it because the transaction was never ended.
- Adding a `SELECT ... FOR UPDATE` on a hot row and calling it a scaling strategy.

## Metrics to watch

- `pg_stat_database.xact_commit` and `xact_rollback` rates, and the rollback ratio.
- `pg_stat_database.deadlocks`, and the rate of SQLSTATE `40P01` in the application.
- Rate of `40001` serialization failures per endpoint, plus retry attempts per request.
- Count of sessions in `wait_event_type = 'Lock'`, and the p99 lock wait duration.
- Age of the oldest transaction, and how long the oldest `idle in transaction` session has been open.
- Bloat proxy: `n_dead_tup` per table and `age(relfrozenxid)` relative to `autovacuum_freeze_max_age`.
- WAL generation rate, and commit latency measured at the application.
- Connection pool saturation: waiting clients, average acquisition time, and timeouts.
- Longest-running statement per minute from `pg_stat_activity`, and its application route.
- HOT update ratio on update-heavy tables, as a signal that `fillfactor` needs lowering.

## Key takeaways

- ACID is a set of concrete guarantees, not a slogan.
- Choose an isolation level by the anomaly you must prevent, and pay the retry cost that level implies.
- `SELECT ... FOR UPDATE` is for read-modify-write; single conditional updates are often better.
- Retry serialization failures and deadlocks with jitter, over the whole unit of work.
- Keep the transaction boundary around the database work, not around network calls.
- MVCC means readers never block writers — and means an open transaction blocks cleanup.
- The hot row, not the connection count, is usually the throughput ceiling.

## Next

Read [PostgreSQL indexing and query plans](/topics/indexing) for making these transactions fast, and [Design a payment processing system](/topics/design-a-payment-processing-system) for an idempotent ledger built on these primitives. If you are comparing engines, [Documents and collections in MongoDB](/topics/what-is-mongodb-and-how-is-it-different-from-sql) covers the transaction model on the other side.
