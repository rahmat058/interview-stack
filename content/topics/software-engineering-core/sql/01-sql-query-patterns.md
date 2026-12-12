---
title: "SQL query patterns: joins, groups, CTEs, and windows"
summary: "The SQL surface interviewers test — filtering, joins, aggregates, CASE, CTEs, window functions, DML, DDL, and index-aware queries — plus the evaluation order, join algorithms, keyset pagination, CTE materialization, and the plan evidence that a query will hold up on 40 million rows."
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [sql, joins, aggregates, cte, window-functions, indexes, query-planning, pagination, database]
objectives:
  - Write joins and aggregates confidently, and know which join type preserves rows
  - Use CTEs and window functions for ranking, running totals, and reporting
  - Choose the right join type, filter placement, and pagination strategy
  - Read a query plan well enough to prove an index is used
  - Read and write basic DDL and DML without locking a production table
---

## Overview

The finance team asks for a monthly revenue report on `shop.example.com`: revenue, order count, and distinct buyers per status for the last 30 days, grouped by status and sorted by revenue. The first version runs for 94 seconds against 40 million order rows, and because it scans the same table the checkout path writes to, `POST /api/v1/orders` p99 goes from 180 ms to 6 s while the report runs. The second version runs in 700 ms and blocks nothing, and the difference is three decisions: a covering index on `(status, created_at)` with an `INCLUDE`, a partial index for the paid subset, and a materialized view refreshed outside business hours instead of on every dashboard load.

The same week, the orders list page shows 60 queries per page load because the ORM fetches 20 orders and then one user per order. That is the N+1 pattern, and the fix is a single join or one `= ANY($1)` lookup.

This lesson is the query surface behind both fixes: how a query is evaluated, how joins and windows actually execute, how pagination stays stable on a changing table, and what the plan tells you before the query reaches production.

## What SQL query patterns do — and what they do not do

| Capability | What it buys | Production use |
| --- | --- | --- |
| Joins | Combine normalized entities in one round trip | Orders with users, items with products |
| Aggregates and `HAVING` | Summaries computed close to the data | Revenue, funnel counts, cohort sizes |
| `CASE` and `FILTER` | Conditional metrics in one pass | Paid versus refunded in a single scan |
| CTEs | Named, readable intermediate results | Multi-step reports and recursive trees |
| Window functions | Rank, running totals, deltas without collapsing rows | Latest order per user, 7-day moving average |
| Transactions and constraints | Invariants the database enforces | Stock and payment consistency |
| Indexes and plans | Predictable read latency | Keyset pagination, covering indexes |
| Views and materialized views | A stable interface over complex queries | Dashboards that must not scan live tables |

| What SQL does not do for you | Use instead |
| --- | --- |
| Fix a bad data model | Normalization, or a deliberate denormalized read model |
| Make a scan over 40M rows fast by itself | An index that matches the predicate and sort |
| Keep a materialized view fresh | A scheduled or triggered refresh with an owner |
| Give you N+1 for free | One join, a batched `IN`, or a DataLoader |
| Scale writes past one primary | Partitioning or sharding |
| Guarantee a plan stays stable after a version upgrade | Plan regression tests on realistic data |
| Replace application-level authorization | Row-level security or predicates in every query |
| Handle 100,000-row pagination by offset | Keyset pagination |

> [!INFO]
> `WHERE` filters rows, `HAVING` filters groups, and window functions run **after** both. That single ordering explains most "column cannot be used here" errors: a window alias is not available in `WHERE`, and a `SELECT` alias is not available in `WHERE` in PostgreSQL.

## How it works

### Logical evaluation order

Written order is not evaluation order:

`FROM` → `WHERE` → `GROUP BY` → `HAVING` → `SELECT` → `DISTINCT` → `ORDER BY` → `LIMIT`

That order explains why you cannot use a `SELECT` alias in `WHERE` in many databases, and why `HAVING` filters groups while `WHERE` filters rows.

```mermaid title="Logical evaluation order"
flowchart LR
  From[FROM and JOIN] --> Where[WHERE filters rows]
  Where --> Group[GROUP BY forms groups]
  Group --> Having[HAVING filters groups]
  Having --> Select[SELECT and window functions]
  Select --> Distinct[DISTINCT]
  Distinct --> Order[ORDER BY]
  Order --> Limit[LIMIT and OFFSET]
```

`ORDER BY` can use aliases because it runs after `SELECT`. Window functions run after `GROUP BY` and `HAVING`, which is why `SUM(x) OVER (...)` sees the grouped result, not the raw rows.

### Join types

```mermaid title="Join types"
flowchart LR
  A[Left table] --> Inner[INNER JOIN: matches only]
  A --> Left[LEFT JOIN: all left rows]
  A --> Right[RIGHT JOIN: all right rows]
  A --> Full[FULL JOIN: all rows]
```

```sql title="sql/joins.sql"
-- Inner join: only users with orders.
SELECT u.id, u.email, o.total_minor
  FROM users u
  JOIN orders o ON o.user_id = u.id;

-- Left join: every user, with orders when present.
SELECT u.id, u.email, COUNT(o.id) AS order_count
  FROM users u
  LEFT JOIN orders o ON o.user_id = u.id
 GROUP BY u.id, u.email;

-- Find users with no orders.
SELECT u.id, u.email
  FROM users u
  LEFT JOIN orders o ON o.user_id = u.id
 WHERE o.id IS NULL;
```

A common bug is turning a left join into an inner join by filtering the right table in `WHERE`. Put that predicate in the `ON` clause instead.

```sql title="sql/left-join-filter.sql"
-- Wrong: the WHERE clause removes the null-extended rows, so this is an inner join.
SELECT u.id, o.id
  FROM users u
  LEFT JOIN orders o ON o.user_id = u.id
 WHERE o.status = 'paid';

-- Right: keep the predicate in ON so users without a paid order still appear.
SELECT u.id, o.id
  FROM users u
  LEFT JOIN orders o ON o.user_id = u.id AND o.status = 'paid';
```

### Join algorithms

The planner picks one of three physical strategies, and the choice explains almost every slow join:

| Algorithm | Works when | Cost shape |
| --- | --- | --- |
| Nested loop | The inner side is tiny or indexed | O(outer rows × index lookup) |
| Hash join | Equi-join on a large pair of inputs | O(n + m) plus hash memory |
| Merge join | Both inputs arrive sorted on the key | O(n + m) after the sort |

A nested loop with a missing index on the inner table is the classic N+1 at the database level: 500,000 outer rows times a sequential scan each. Add the index and the plan flips to an index nested loop; remove the usable join key and it flips to a hash join with a large `work_mem` spill.

### Aggregates and filters

```sql title="sql/aggregates.sql"
SELECT
  status,
  COUNT(*) AS orders,
  SUM(total_minor) AS revenue_minor,
  AVG(total_minor)::numeric(12, 2) AS average_minor,
  COUNT(DISTINCT user_id) AS buyers
FROM orders
WHERE created_at >= now() - interval '30 days'
GROUP BY status
HAVING COUNT(*) > 10
ORDER BY revenue_minor DESC;
```

`COUNT(*)` counts rows; `COUNT(column)` skips nulls; `COUNT(DISTINCT column)` counts distinct non-null values. Use `CASE WHEN` for conditional aggregates.

```sql title="sql/conditional-aggregate.sql"
SELECT
  COUNT(*) FILTER (WHERE status = 'paid') AS paid,
  COUNT(*) FILTER (WHERE status = 'refunded') AS refunded
FROM orders;
```

`FILTER` is the readable form of `SUM(CASE WHEN ... THEN 1 ELSE 0 END)`. Both scan the rows once; `FILTER` just says what it means.

### CTEs

A common table expression names an intermediate result and makes complex queries readable. CTEs do not automatically materialize in PostgreSQL; the planner may inline them.

```sql title="sql/cte.sql"
WITH recent AS (
  SELECT *
    FROM orders
   WHERE created_at >= now() - interval '7 days'
), per_user AS (
  SELECT user_id, SUM(total_minor) AS spend_minor
    FROM recent
   GROUP BY user_id
)
SELECT user_id, spend_minor
  FROM per_user
 WHERE spend_minor > 10000
 ORDER BY spend_minor DESC
 LIMIT 10;
```

PostgreSQL 12 and later inline a CTE unless it is recursive, has a side effect, or is explicitly marked `MATERIALIZED`. If a CTE is referenced many times, forcing materialization can help; if it is used once and carries a cheap filter, inlining is usually better.

```sql title="sql/cte-materialized.sql"
WITH recent AS MATERIALIZED (
  SELECT id, user_id, total_minor
    FROM orders
   WHERE created_at >= now() - interval '7 days'
)
SELECT user_id, SUM(total_minor)
  FROM recent
 GROUP BY user_id;
```

### Window functions

Window functions compute across a set of rows without collapsing them:

```sql title="sql/windows.sql"
SELECT
  user_id,
  order_id,
  total_minor,
  ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC) AS recency_rank,
  SUM(total_minor) OVER (PARTITION BY user_id) AS lifetime_minor
FROM orders;
```

Use `ROW_NUMBER` for unique ranking, `RANK`/`DENSE_RANK` for ties, and `LAG`/`LEAD` for comparisons with adjacent rows. To get the latest order per user:

```sql title="sql/latest-per-user.sql"
SELECT *
  FROM (
    SELECT o.*,
           ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC) AS rn
      FROM orders o
  ) ranked
 WHERE rn = 1;
```

`ROW_NUMBER` is the portable answer. PostgreSQL also has `DISTINCT ON`, which is shorter but reads the table the same way, and a correlated subquery, which is the slow one.

### DML and DDL

```sql title="sql/dml-ddl.sql"
INSERT INTO orders (user_id, total_minor, status)
VALUES ($1, $2, 'pending')
RETURNING id;

UPDATE orders
   SET status = 'paid', paid_at = now()
 WHERE id = $1 AND status = 'pending';

DELETE FROM carts
 WHERE updated_at < now() - interval '30 days';

CREATE TABLE orders (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users (id),
  total_minor BIGINT NOT NULL CHECK (total_minor > 0),
  status      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX orders_user_created_idx ON orders (user_id, created_at DESC);
```

Use parameter placeholders in application SQL. DDL in production should run through migrations, not ad hoc scripts.

The `UPDATE ... WHERE id = $1 AND status = 'pending'` form is a compare-and-swap: if two workers race, one updates a row and the other updates zero rows and can return a conflict instead of double-charging.

## Implementation

The three groups below are the queries that most often separate a working answer from a production-ready one: latest-row-per-group, deep pagination, and a report that must not scan live tables on every request.

```sql tab="Naive" group="latest" groupTitle="Latest order per user, three ways"
-- Correlated subquery: one index lookup per user, which is fine for 20 users
-- and hopeless for 200,000.
SELECT o.*
  FROM orders o
 WHERE o.created_at = (
   SELECT MAX(inner_o.created_at)
     FROM orders inner_o
    WHERE inner_o.user_id = o.user_id
 );
```

```sql tab="Window" group="latest"
-- One scan, one sort per partition. Readable and portable.
SELECT *
  FROM (
    SELECT o.*,
           ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC) AS rn
      FROM orders o
  ) ranked
 WHERE rn = 1;
```

```sql tab="DISTINCT ON" group="latest"
-- PostgreSQL-specific and shorter; it still sorts the full result set.
SELECT DISTINCT ON (user_id) *
  FROM orders
 ORDER BY user_id, created_at DESC;
```

```sql tab="Naive" group="pagination" groupTitle="Pagination that stays fast at page 40,000"
-- OFFSET makes the database produce and discard every skipped row.
SELECT id, status, total_minor, created_at
  FROM orders
 WHERE status = 'paid'
 ORDER BY created_at DESC, id DESC
 LIMIT 20 OFFSET 800000;
```

```sql tab="Keyset" group="pagination"
-- Row comparison uses the index directly; the cursor encodes the last row seen.
SELECT id, status, total_minor, created_at
  FROM orders
 WHERE status = 'paid'
   AND (created_at, id) < ($1, $2)
 ORDER BY created_at DESC, id DESC
 LIMIT 20;

-- Supporting index: equality column first, then the sort columns.
CREATE INDEX orders_paid_created_idx
    ON orders (status, created_at DESC, id DESC);
```

```sql tab="PostgreSQL" group="data" groupTitle="The monthly revenue report in both databases"
-- Covering index so the report never touches the heap for these columns.
CREATE INDEX orders_report_idx
    ON orders (status, created_at) INCLUDE (total_minor, user_id);

SELECT
  status,
  COUNT(*) AS orders,
  SUM(total_minor) AS revenue_minor,
  COUNT(DISTINCT user_id) AS buyers
FROM orders
WHERE created_at >= date_trunc('month', now()) - interval '1 month'
  AND created_at <  date_trunc('month', now())
GROUP BY status
HAVING COUNT(*) > 10
ORDER BY revenue_minor DESC;

-- Recompute once per hour instead of scanning on every dashboard load.
CREATE MATERIALIZED VIEW orders_monthly AS
SELECT date_trunc('day', created_at) AS day, status,
       COUNT(*) AS orders, SUM(total_minor) AS revenue_minor
  FROM orders
 GROUP BY 1, 2;

CREATE UNIQUE INDEX orders_monthly_key ON orders_monthly (day, status);
-- REFRESH MATERIALIZED VIEW CONCURRENTLY orders_monthly;  -- needs the unique index
```

```js tab="MongoDB" group="data"
// The aggregation pipeline is the same query as a staged program.
db.orders.aggregate([
  { $match: { createdAt: { $gte: since } } },
  {
    $group: {
      _id: "$status",
      orders: { $sum: 1 },
      revenueMinor: { $sum: "$totalMinor" },
      buyers: { $addToSet: "$userId" }, // dedupe set, not a count
    },
  },
  { $project: { orders: 1, revenueMinor: 1, buyers: { $size: "$buyers" } } },
  { $sort: { revenueMinor: -1 } },
]);
```

Three details make the difference between the 94-second report and the 700 ms one: the covering index makes it an index-only scan, the materialized view removes the repeated scan entirely, and the `HAVING COUNT(*) > 10` filter stays after grouping instead of being pushed into `WHERE` where it would be wrong.

> [!WARNING]
> `COUNT(DISTINCT user_id)` and MongoDB's `$addToSet` both need memory proportional to the distinct values. On a 40-million-row table the distinct count can spill to disk, and in MongoDB a single aggregation stage is capped at 100 MB unless `allowDiskUse: true` is set. For an exact distinct count at that size, precompute it into a summary table instead of recomputing it per request.

## Performance and indexes

- Filter on indexed columns; put equality columns before range/sort columns in a composite index.
- Avoid `SELECT *` in production queries.
- Use `EXPLAIN ANALYZE` to confirm plans.
- Prefer keyset pagination over large offsets.
- Watch for N+1 queries from ORMs.

```sql title="sql/explain.sql"
-- BUFFERS shows how many pages came from cache versus disk.
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, status, total_minor
  FROM orders
 WHERE status = 'paid'
   AND created_at >= now() - interval '7 days'
 ORDER BY created_at DESC
 LIMIT 20;

-- Is the index actually being used, and how many rows were filtered out?
SELECT indexrelname, idx_scan, idx_tup_read, idx_tup_fetch
  FROM pg_stat_user_indexes
 WHERE relname = 'orders';

-- Which statements cost the most time overall?
SELECT query, calls, mean_exec_time, rows
  FROM pg_stat_statements
 ORDER BY mean_exec_time * calls DESC
 LIMIT 10;
```

Reading a plan is a checklist, not a vibe:

| Plan node | Meaning | Action |
| --- | --- | --- |
| `Seq Scan` on a large table | No usable index, or most rows match | Check the predicate and index column order |
| `Index Only Scan` | The index answered the query | Confirm the visibility map is current (`VACUUM`) |
| `Bitmap Heap Scan` | Index found many rows, then fetched them | Normal for 5–20 % selectivity |
| `Nested Loop` with high `loops` | Repeated inner scan | Add the inner index or rewrite the join |
| `Sort` with `external merge Disk` | `work_mem` too small | Raise per-query `work_mem`, not globally |
| `rows` estimated far from `actual rows` | Stale statistics | `ANALYZE` the table |
| `Rows Removed by Filter` large | Index does not match the filter | Add or reorder the index columns |

N+1 is the application-side version of the same problem. The ORM emits one query per parent row; a join, an `IN` batch, or a DataLoader collapses it:

```ts title="sql/batch-users.ts"
// N+1: one query per order.
for (const order of orders) {
  order.user = await db.query(`SELECT * FROM users WHERE id = $1`, [order.user_id]);
}

// Batched: one query for every order on the page.
const ids = [...new Set(orders.map((order) => order.user_id))];
const { rows: users } = await db.query(
  `SELECT id, email FROM users WHERE id = ANY($1::uuid[])`,
  [ids]
);
const byId = new Map(users.map((user) => [user.id, user]));
```

## Production notes

- **Run DDL with the right lock mode.** `CREATE INDEX CONCURRENTLY` avoids a write lock; it cannot run inside a transaction block and can leave an invalid index that must be dropped and retried.
- **Set `statement_timeout` and `lock_timeout` per role.** A dashboard query should die at 5 s, not hold a lock for 90.
- **Batch large deletes.** `DELETE FROM carts WHERE ...` on 2 million rows takes locks and bloats the table; delete in batches of 10,000 with a commit between.
- **Keep statistics fresh.** Autovacuum settings that suit an OLTP table may be wrong for a rapidly growing append table.
- **Give reports their own path.** A read replica or a materialized view keeps analytics off the checkout primary.
- **Version migrations.** A migration that rewrites a table is a deploy with its own rollback plan.

## Bottlenecks

- **Sequential scans** on 40-million-row tables when a predicate has no index.
- **Non-sargable predicates.** `WHERE lower(email) = $1` or `WHERE created_at::date = $1` cannot use a plain index.
- **Offset pagination** — O(offset) rows produced and discarded.
- **N+1 queries** from ORMs, invisible in a single-query benchmark.
- **Row-at-a-time writes.** 10,000 single-statement inserts take 10,000 round trips; `COPY` or multi-row `INSERT` does not.
- **Lock contention.** A long transaction holding row locks blocks checkout updates.
- **`work_mem` spills.** Sorts and hash joins that do not fit in memory hit disk.
- **Bloat and stale statistics.** Dead tuples inflate scans and confuse the planner.
- **Wide rows and `SELECT *`.** Moving 200 columns per row for a two-column page.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Normalized schema | No duplicated truth | More joins per read |
| Denormalized read model | Fast, simple reads | Write-path maintenance |
| Window function | Ranking without self-joins | Full sort per partition |
| Correlated subquery | Simple, sometimes fine | Per-row index lookups |
| Keyset pagination | Constant cost at any depth | No random page access |
| Offset pagination | Simple and jumpable | Linear cost with depth |
| Materialized view | Fast dashboards | Staleness and refresh cost |
| Covering index | Index-only scans | Write amplification and disk |
| More indexes | Faster reads | Slower writes, more bloat |
| CTE for readability | Clear query structure | Possible planner barrier |

## Common mistakes

- Filtering the right table in `WHERE` after a left join.
- Grouping by every selected non-aggregate column incorrectly.
- Using `COUNT(column)` when you meant `COUNT(*)`.
- Assuming a CTE is always materialized.
- Forgetting that window functions run after `WHERE`.
- Using `NOT IN` with a subquery that can return `NULL`, which yields no rows at all.
- Adding `LIMIT` to a query without `ORDER BY` and calling it deterministic.
- Comparing a `timestamptz` to a local date and shifting results by a timezone.
- Building an index with the wrong column order: range column first, equality column second.
- Running `CREATE INDEX` on a 40-million-row table during business hours.

## Metrics to watch

- Slow query count and p99 statement duration from `pg_stat_statements` or the slow log.
- Sequential scans per table and `idx_scan` on the indexes you expect the app to use.
- Rows per plan node versus the estimate; a 100× misestimate predicts a bad plan.
- Lock wait time and blocked-query count.
- Bloat and dead tuple ratio per table, plus autovacuum lag.
- Materialized view freshness and refresh duration.
- Connection pool saturation and queries waiting for a connection.
- Cache hit ratio from `pg_stat_database` (`blks_hit` versus `blks_read`).

## Key takeaways

- Know the logical evaluation order.
- Choose the join type from the row-preservation requirement.
- Use CTEs for readability and windows for ranking and running totals.
- Index the predicates and sort orders your queries actually use.
- Prove the plan with `EXPLAIN (ANALYZE, BUFFERS)` on realistic data before shipping.
- Paginate by keyset, batch the N+1, and keep reports off the primary.

## Next

Read [API design](/topics/api-design) to expose this data safely.
