---
title: Slow database queries
summary: Read EXPLAIN ANALYZE, add the right indexes, and fix N+1 access patterns instead of scaling hardware.
difficulty: intermediate
topic: slow-queries
catalogTracks: [backend-system-design]
tags: [scenario, database, postgresql, indexing, explain, n-plus-one]
objectives:
  - Confirm a slow query with EXPLAIN ANALYZE
  - Add composite or partial indexes that match the predicate
  - Fix N+1 queries with joins or batched lookups
  - Avoid the common indexing mistakes that add write cost without helping reads
---

## Overview

Slow queries are the most common cause of slow APIs. The fix is usually an index, a rewritten predicate, or the removal of an N+1 pattern. Adding replicas or a bigger instance can mask the problem, but the query still scales linearly with data.

## Symptom

One endpoint degrades as a table grows. The database shows high read latency, high `shared_blks_read`, or a sequential scan on a large table. The application may show many short queries instead of one long query.

## Diagnose first

```mermaid title="Query troubleshooting flow"
flowchart TD
  Slow[Slow endpoint] --> Trace[Find the slow span]
  Trace --> Explain[EXPLAIN ANALYZE the query]
  Explain --> Seq{Sequential scan}
  Seq -->|large table| Index[Add or fix an index]
  Seq -->|small table| Fine[Scan may be correct]
  Explain --> Rows{Rows removed}
  Rows -->|huge| Selectivity[Predicate or index mismatch]
  Explain --> Many{Many similar queries}
  Many -->|yes| NPlusOne[Fix N+1]
```

## Evidence to collect

- `EXPLAIN (ANALYZE, BUFFERS)` for the exact query and parameters.
- `pg_stat_statements` ordered by total time and mean time.
- Index definitions and usage counts.
- ORM query logs to detect repeated lookups.
- Table size and row estimates.

```sql title="sql/diagnose.sql"
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, status, total_minor
  FROM orders
 WHERE user_id = $1 AND status = 'paid'
 ORDER BY created_at DESC
 LIMIT 20;
```

Look for `Seq Scan`, `Rows Removed by Filter`, and a sort that spills to disk. If the plan uses an index but still reads many rows, the index or predicate is wrong.

## Fix

```sql title="sql/index-fix.sql"
-- Equality columns first, then the sort column.
CREATE INDEX CONCURRENTLY orders_user_status_created_idx
  ON orders (user_id, status, created_at DESC);

-- Partial index for the hot working set.
CREATE INDEX CONCURRENTLY orders_paid_recent_idx
  ON orders (user_id, created_at DESC)
  WHERE status = 'paid';
```

```ts title="express/orders.repository.ts"
export async function listPaidOrders(db: Pool, userId: string) {
  const { rows } = await db.query(
    `SELECT id, status, total_minor, created_at
       FROM orders
      WHERE user_id = $1 AND status = 'paid'
      ORDER BY created_at DESC
      LIMIT 20`,
    [userId]
  );
  return rows;
}
```

For N+1, replace per-row lookups with a join or a batched `ANY` query:

```ts title="express/batch-users.ts"
const userIds = [...new Set(orders.map((order) => order.userId))];
const { rows: users } = await db.query(
  "SELECT id, email FROM users WHERE id = ANY($1::uuid[])",
  [userIds]
);
const byId = new Map(users.map((user) => [user.id, user]));
orders.forEach((order) => Object.assign(order, { user: byId.get(order.userId) }));
```

## Prevention

- Review `EXPLAIN` for new query shapes before launch.
- Create indexes for every foreign key used in joins.
- Monitor `pg_stat_user_indexes` for unused indexes and remove them.
- Use `CREATE INDEX CONCURRENTLY` in production.
- Load-test with production-sized data, not a nearly empty development table.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Add index | Direct read improvement | Slower writes and storage |
| Partial index | Small and fast | Only matches one predicate |
| Denormalize | Fewer joins | Refresh and consistency work |
| Read replica | Offloads reads | Replication lag |
| Bigger instance | Fast stopgap | Expensive and temporary |

## Key takeaways

- Confirm the plan before adding an index.
- Match the index to the predicate and sort order.
- Fix N+1 with joins or batched lookups.
- Measure write cost after adding indexes.

## Next

Read [Slow reads](/topics/slow-reads) when the query is already indexed but still too hot.
