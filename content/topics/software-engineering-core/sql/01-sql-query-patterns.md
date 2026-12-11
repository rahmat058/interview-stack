---
title: "SQL query patterns: joins, groups, CTEs, and windows"
summary: "The SQL surface interviewers test: filtering, joins, aggregates, CASE, CTEs, window functions, DML, DDL, and index-aware queries."
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [sql, joins, aggregates, cte, window-functions, database]
objectives:
  - Write joins and aggregates confidently
  - Use CTEs and window functions for ranking and reporting
  - Choose the right join type and filter placement
  - Read and write basic DDL and DML
---

## Overview

SQL interviews test whether you can express a data question precisely. The recurring pieces are filtering, joins, aggregation, subqueries or CTEs, and window functions. Performance questions follow: indexes, `EXPLAIN`, and N+1.

## Query order

Logical evaluation order differs from the written order:

`FROM` → `WHERE` → `GROUP BY` → `HAVING` → `SELECT` → `ORDER BY` → `LIMIT`

That order explains why you cannot use a `SELECT` alias in `WHERE` in many databases, and why `HAVING` filters groups while `WHERE` filters rows.

## Joins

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

## Aggregates and filters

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

## CTEs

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

## Window functions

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

## DML and DDL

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

## Performance and indexes

- Filter on indexed columns; put equality columns before range/sort columns in a composite index.
- Avoid `SELECT *` in production queries.
- Use `EXPLAIN ANALYZE` to confirm plans.
- Prefer keyset pagination over large offsets.
- Watch for N+1 queries from ORMs.

## Common mistakes

- Filtering the right table in `WHERE` after a left join.
- Grouping by every selected non-aggregate column incorrectly.
- Using `COUNT(column)` when you meant `COUNT(*)`.
- Assuming a CTE is always materialized.
- Forgetting that window functions run after `WHERE`.

## Key takeaways

- Know the logical evaluation order.
- Choose the join type from the row-preservation requirement.
- Use CTEs for readability and windows for ranking and running totals.
- Index the predicates and sort orders your queries actually use.

## Next

Read [API design](/topics/api-design) to expose this data safely.
