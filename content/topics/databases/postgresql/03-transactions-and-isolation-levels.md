---
title: Transactions, isolation, and ACID in PostgreSQL
summary: ACID in practice, isolation levels and anomalies, MVCC row locks, retryable transactions, and transaction helpers for Express and NestJS.
difficulty: advanced
topic: acid-properties
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [postgresql, sql, transactions, acid, isolation, concurrency, express, nestjs]
objectives:
  - Explain ACID with concrete failure scenarios
  - Choose an isolation level based on the anomaly you must prevent
  - Use row locks and advisory locks without creating deadlocks
  - Wrap transactions correctly in Express and NestJS
---

## Overview

ACID describes the guarantees a transaction gives you:

- **Atomicity** — all statements commit, or none do.
- **Consistency** — constraints hold before and after the transaction.
- **Isolation** — concurrent transactions do not see each other's partial work.
- **Durability** — committed data survives a crash.

The interview depth is in isolation. PostgreSQL defaults to `READ COMMITTED`, which is fine for many workloads but does not prevent every anomaly. You need to know which anomaly each level prevents and what it costs.

## ACID in one scenario

Transferring a seat reservation between two users:

1. Decrement the old reservation's seat count.
2. Increment the new reservation's seat count.

Without atomicity, a crash between the two statements leaks or duplicates a seat. Without isolation, two transfers can both read the same count and write conflicting results. Without durability, a committed transfer can vanish after a crash. Without consistency, a check constraint can be violated by a partial state.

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

The lost update is the one that bites application code most often.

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

## MVCC and row locks

PostgreSQL uses multi-version concurrency control. Writers create new row versions; readers see a consistent snapshot without blocking writers. Old versions are cleaned up by `VACUUM`.

You still need explicit locks when you read a value and then write based on it:

```sql title="postgres/row-lock.sql"
BEGIN;

-- Lock the row so a concurrent transaction waits.
SELECT seats_available
  FROM events
 WHERE id = $1
 FOR UPDATE;

UPDATE events
   SET seats_available = seats_available - 1
 WHERE id = $1;

COMMIT;
```

`FOR UPDATE` blocks other writers until commit. `FOR NO KEY UPDATE` is weaker and often enough. `FOR UPDATE SKIP LOCKED` is the queue-friendly variant: it skips rows another transaction has locked.

```sql title="postgres/skip-locked.sql"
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

For cross-row invariants that do not map to a single row, use a transaction-level advisory lock:

```sql title="postgres/advisory-lock.sql"
SELECT pg_advisory_xact_lock(hashtext('group:42:expenses'));
```

The lock is released automatically at commit or rollback. Keep the lock key stable and scoped as narrowly as possible.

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

## Express transaction helper

```ts title="express/with-transaction.ts"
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
      await client.query(`SET TRANSACTION ISOLATION LEVEL ${options.isolation}`);
    }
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
```

```ts title="express/reserve.ts"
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

## NestJS transaction provider

```ts title="nestjs/database/transaction.service.ts"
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

```ts title="nestjs/reservations/reservations.service.ts"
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

## Production notes

- Keep transactions short; never wait on an HTTP call inside one.
- Prefer conditional single-statement updates over read-then-write.
- Monitor `pg_stat_activity` for long-running transactions and lock waits.
- Use `statement_timeout` and `idle_in_transaction_session_timeout`.
- Remember that every open transaction holds a snapshot and can delay `VACUUM`.
- Do not mix DDL and long-running DML in one transaction in production.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Read committed | Cheap, default | Lost updates possible |
| Repeatable read | Stable snapshot | Serialization failures |
| Serializable | Strongest guarantee | More retries |
| Row locks | Explicit correctness | Contention and deadlocks |
| Conditional update | Atomic, no lock wait | Must express the rule in SQL |
| Short transactions | Better concurrency | Requires careful boundaries |

## Key takeaways

- ACID is a set of concrete guarantees, not a slogan.
- Choose an isolation level by the anomaly you must prevent.
- `SELECT ... FOR UPDATE` is for read-modify-write; single conditional updates are often better.
- Retry serialization failures and deadlocks with jitter.
- Keep the transaction boundary around the database work, not around network calls.

## Next

Read [PostgreSQL indexing and query plans](/topics/indexing) for making these transactions fast, and [Design a payment processing system](/topics/design-a-payment-processing-system) for an idempotent ledger built on these primitives.
