---
title: Slow database queries
summary: Read EXPLAIN ANALYZE, match the index to the predicate and sort order, and fix N+1 access patterns instead of scaling hardware.
difficulty: intermediate
topic: slow-queries
catalogTracks: [backend-system-design]
tags: [scenario, database, postgresql, mongodb, indexing, explain, n-plus-one]
objectives:
  - Confirm a slow query with EXPLAIN ANALYZE and read the plan honestly
  - Add composite or partial indexes that match the predicate and the sort
  - Fix N+1 queries with joins, batched lookups, or aggregation pipelines
  - Avoid the common indexing mistakes that add write cost without helping reads
  - Recognize when stale statistics, not a missing index, are choosing the bad plan
---

## Overview

Threadline's `orders` table passed 92 million rows in March 2026. Average buyers have six orders, but the top forty reseller accounts — the shops that buy blanks in bulk and resell finished garments — own 6.4 million of those rows between them. That skew is the whole story.

On 2026-02-19 the reseller dashboard went from p99 90 ms to p99 2.8 s in one week. Nothing was deployed. The table had simply grown past the point where a 260,000-row filtered index scan was cheap, and the reseller traffic ramp for a spring drop pushed it into the pathological case: every dashboard load read 260,411 index entries, discarded 247,913 of them, sorted the survivors, and returned 20.

The only index on the query's leading column was `orders_user_id_idx`, created two years earlier when an average account had eleven rows and the filter cost nothing. `status` was not in the index, so PostgreSQL had no way to satisfy `status = 'paid'` without visiting the heap for every candidate row. The plan cost estimate said 14,228 rows would match; the reality was 260,411. That 18× underestimate came from stale column statistics on a skewed column, which is why the planner was happy with a plan that took 2.7 seconds.

The team's first fix — a `db.r6g.4xlarge` upgrade — moved p99 from 2.8 s to 2.4 s and cost 4× more per month. The actual fix was one composite index and a statistics target, and it moved p99 to 12 ms. This lesson is the sequence that finds that answer in an hour instead of a quarter.

## What an index solves — and what it does not solve

An index is a redundant, ordered copy of some columns. It buys read speed with write cost and storage, and only when the ordering matches the way you filter and sort.

| An index solves | Why it matters in production |
| --- | --- |
| Locating rows without reading the table | Turns an O(rows) scan into an O(log n) descent plus a short range |
| Preserving an order the query needs | A matching index removes the sort and lets `LIMIT` stop early |
| Making `LIMIT` pages cheap | 20 rows read instead of 260,000 rows sorted |
| Covering a query entirely | An index-only scan avoids the heap when the visibility map is current |
| Enforcing uniqueness | A unique index is a correctness constraint, not just a speedup |
| Constraining a small hot subset | A partial index keeps the working set tiny |
| Answering range and prefix queries | B-tree handles equality, ranges, and ordered prefixes |

| An index does not solve | What to reach for instead |
| --- | --- |
| A query that returns most of the table | Sequential scan is correct; change the predicate or precompute |
| A wrong predicate or a function wrapped around a column | Rewrite it, or index the expression |
| N+1 access patterns | A join, a batched `ANY`, or an aggregation |
| Contention on hot rows | Shorter transactions, queueing, or a different data model |
| Stale planner estimates | `ANALYZE`, a higher statistics target, or extended statistics |
| Excessive round trips | Fewer, larger queries; the network is often the cost, not the scan |
| Write throughput | Every index you add makes every `INSERT` and `UPDATE` slower |
| Cross-collection joins in MongoDB | Embedding, `$lookup`, or denormalized read models |
| A schema that cannot use an index at all | A schema or storage-engine change |

> [!INFO]
> `EXPLAIN` estimates come from statistics that `ANALYZE` collects. A column with extreme skew — like `orders.user_id` at Threadline, where a reseller holds 260,000 rows and a normal buyer holds four — is exactly where the default `default_statistics_target = 100` histogram fails. If estimated rows and actual rows differ by more than about 10×, fix the statistics before you add another index.

## Symptom

One endpoint degrades as a table grows. The database shows high read latency, high `shared_blks_read`, or a sequential scan on a large table. The application may show many short queries instead of one long query.

The two shapes look different on a dashboard and have different fixes:

| Shape | Tell | Usual cause |
| --- | --- | --- |
| One slow query | A single span above 1 s, `pg_stat_statements` mean time rising with table size | Missing column in the index, or a sort that cannot use the index |
| Many short queries | 200 spans of 2 ms in one request, total 400 ms | N+1: a per-row lookup inside a loop |
| Slow only for some accounts | p99 bad, p50 fine, one tenant in the slow query log | Data skew and stale statistics |
| Slow after a deploy | Plan changed with no data change | New predicate, new `ORDER BY`, or a dropped index |

At Threadline all four happened within one month. The incident that started the work was the third: resellers were slow, everyone else was fine, and the per-tenant dashboard showed nothing because it averaged.

## How it works

A B-tree index stores copies of the indexed values in sorted order, in pages, with the heap tuple address beside each entry. A query walks from the root page to a leaf, then scans leaves left to right. Three properties follow, and they explain almost every indexing rule:

1. **Only a left-to-right prefix is usable.** `(user_id, status, created_at DESC)` can serve `user_id`, `user_id AND status`, and `user_id AND status AND created_at range`. It cannot efficiently serve `status` alone.
2. **Equality columns must come before range and sort columns.** Once the index walk hits a range condition on one column, later columns are no longer ordered for the purposes of the scan. `(created_at DESC, user_id)` would force a full pass over the time range and filter on `user_id`.
3. **A matching order removes the sort.** With `(user_id, status, created_at DESC)` the planner finds rows already in `created_at DESC` order, so `LIMIT 20` reads 20 index entries and stops. This is why the fixed plan later in this lesson touched 20 rows while the bad plan touched 260,411.

The planner chooses between available plans using a cost model. Two inputs cause most bad choices in production:

- **Selectivity estimates.** Derived from `pg_statistic`, refreshed by `ANALYZE`, sampled by `default_statistics_target`. Skewed columns need a higher target or `CREATE STATISTICS` on correlated columns.
- **`random_page_cost` versus `seq_page_cost`.** On SSDs, the default `random_page_cost = 4` makes index access look four times worse than it is, pushing the planner toward sequential scans on mid-size tables. Lowering it to about 1.1 is common on NVMe storage; do it per-tablespace or per-cluster with intent, and re-measure.

N+1 is a different failure. It is not a planner problem at all: the application runs one query, then one query per returned row. Two hundred rows means 201 round trips. At 0.4 ms of network each, the round trips alone cost 80 ms, and each additional query also picks a connection and a parse cycle. The fix is to stop issuing per-row queries, not to make each one faster.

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

```mermaid title="B-tree walk for equality columns then an ordered range"
flowchart LR
  Root[Root page] --> Branch[Branch page]
  Branch --> Leaf[Leaf page for user and status]
  Leaf --> Ordered[Leaves already in created_at order]
  Ordered --> Stop[Read 20 entries and stop]
  Stop --> Heap[Fetch 20 heap rows]
```

## Diagnose first

Always start from a real execution, not from a hypothesis about the schema. `EXPLAIN` without `ANALYZE` shows the plan the planner would use with generic parameters, which is often not the plan a skewed production value produces.

```sql title="sql/diagnose.sql"
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, status, total_minor
  FROM orders
 WHERE user_id = $1 AND status = 'paid'
 ORDER BY created_at DESC
 LIMIT 20;
```

Run it with the slow account's actual id, not `$1` left as a placeholder. Then read four numbers in order: `actual time` at the top node, `rows` at the scan node versus its estimate, `Rows Removed by Filter`, and `Heap Fetches` if the plan is an index-only scan.

Look for `Seq Scan`, `Rows Removed by Filter`, and a sort that spills to disk. If the plan uses an index but still reads many rows, the index or predicate is wrong.

## Evidence to collect

- `EXPLAIN (ANALYZE, BUFFERS)` for the exact query and parameters.
- `pg_stat_statements` ordered by total time and mean time, then by rows per call.
- Index definitions and usage counts from `pg_stat_user_indexes`.
- ORM query logs, to detect repeated lookups and confirm the SQL the ORM actually emits.
- Table size, row estimates, and `last_analyze`/`last_autoanalyze` from `pg_stat_user_tables`.
- Replication and disk-read counters, to separate cache misses from plan problems.

```sql title="sql/top-queries.sql"
-- Total time finds the expensive queries; rows per call finds the N+1 shape.
SELECT queryid,
       calls,
       round(total_exec_time::numeric, 1) AS total_ms,
       round(mean_exec_time::numeric, 2)  AS mean_ms,
       rows,
       round((rows / calls)::numeric, 1)  AS rows_per_call
  FROM pg_stat_statements
 ORDER BY total_exec_time DESC
 LIMIT 20;

-- Index health: unused indexes cost writes for nothing.
SELECT relname, indexrelname, idx_scan, pg_size_pretty(pg_relation_size(indexrelid))
  FROM pg_stat_user_indexes
 ORDER BY idx_scan ASC
 LIMIT 20;
```

## Fix

Start with the predicate and the sort, not with hardware. The tabs below are the same query before and after a matching index, using the real plan from the incident.

```text tab="Bad plan" group="slowqueries-plan" groupTitle="The same query before and after a matching index"
Limit  (cost=39812.55..39812.60 rows=20 width=61)
       (actual time=2712.884..2712.899 rows=20 loops=1)
  ->  Sort  (cost=39812.55..39848.12 rows=14228 width=61)
            (actual time=2712.881..2712.888 rows=20 loops=1)
        Sort Key: created_at DESC
        Sort Method: top-N heapsort  Memory: 26kB
        ->  Index Scan using orders_user_id_idx on orders
              (cost=0.56..38721.06 rows=14228 width=61)
              (actual time=0.041..2688.207 rows=260411 loops=1)
              Index Cond: (user_id = '9d0f3a1e-...'::uuid)
              Filter: (status = 'paid'::order_status)
              Rows Removed by Filter: 247913
Planning Time: 0.336 ms
Execution Time: 2713.412 ms
```

```text tab="Fixed plan" group="slowqueries-plan"
Limit  (cost=0.56..118.94 rows=20 width=61)
       (actual time=0.038..0.212 rows=20 loops=1)
  ->  Index Scan using orders_user_status_created_idx on orders
        (cost=0.56..8412.77 rows=1428 width=61)
        (actual time=0.037..0.205 rows=20 loops=1)
        Index Cond: ((user_id = '9d0f3a1e-...'::uuid)
                     AND (status = 'paid'::order_status))
Planning Time: 0.271 ms
Execution Time: 0.248 ms
```

```sql tab="Indexes" group="slowqueries-plan"
-- Equality columns first, then the sort column.
CREATE INDEX CONCURRENTLY orders_user_status_created_idx
  ON orders (user_id, status, created_at DESC);

-- Partial index for the hot working set.
CREATE INDEX CONCURRENTLY orders_paid_recent_idx
  ON orders (user_id, created_at DESC)
  WHERE status = 'paid';

-- Skewed column: raise the target so estimates stop being 18x wrong.
ALTER TABLE orders ALTER COLUMN user_id SET STATISTICS 1000;
ANALYZE orders;
```

Note what the composite index does *not* need: an `INCLUDE` list, a special operator class, or a rewritten query. The predicate and the ordering already matched what the query asked for; the old index simply lacked the filter column. Adding the partial index afterwards let the team drop the older, wider index for the paid-orders path, which reduced write amplification on the checkout hot table.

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

The batch above fixes the round-trip count but still needs a second query. When the child rows are small and always needed, a single join is cheaper, and when the children live in MongoDB, `$lookup` does the same job server-side.

```ts tab="PostgreSQL" group="slowqueries-n1" groupTitle="Removing N+1 in three stores"
// One query, one round trip. json_agg keeps the shape the API already returns,
// so the response contract does not change.
export async function listOrdersWithLines(db: Pool, userId: string) {
  const { rows } = await db.query(
    `SELECT o.id,
            o.status,
            o.total_minor,
            o.created_at,
            json_agg(
              json_build_object(
                'sku', l.sku,
                'quantity', l.quantity,
                'unitMinor', l.unit_minor
              ) ORDER BY l.id
            ) AS lines
       FROM orders o
       LEFT JOIN order_lines l ON l.order_id = o.id
      WHERE o.user_id = $1 AND o.status = 'paid'
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT 20`,
    [userId]
  );
  return rows;
}
```

```ts tab="PostgreSQL batch" group="slowqueries-n1"
// Two queries instead of 21. Prefer this when the parent list is assembled
// from several sources and a wide join would multiply the row count.
export async function attachLines(db: Pool, orders: Order[]) {
  if (orders.length === 0) return orders;

  const { rows } = await db.query(
    `SELECT order_id, sku, quantity, unit_minor
       FROM order_lines
      WHERE order_id = ANY($1::uuid[])`,
    [orders.map((order) => order.id)]
  );

  const byOrder = new Map<string, OrderLine[]>();
  for (const line of rows) {
    const bucket = byOrder.get(line.order_id) ?? [];
    bucket.push(line);
    byOrder.set(line.order_id, bucket);
  }

  return orders.map((order) => ({ ...order, lines: byOrder.get(order.id) ?? [] }));
}
```

```ts tab="MongoDB" group="slowqueries-n1"
// Same idea server-side. $lookup is one round trip; the index on
// order_lines.orderId is what makes it cheap.
const orders = await db
  .collection("orders")
  .aggregate([
    { $match: { userId, status: "paid" } },
    { $sort: { createdAt: -1 } },
    { $limit: 20 },
    {
      $lookup: {
        from: "order_lines",
        localField: "_id",
        foreignField: "orderId",
        as: "lines",
      },
    },
    { $project: { status: 1, totalMinor: 1, createdAt: 1, lines: 1 } },
  ])
  .toArray();
```

> [!WARNING]
> `CREATE INDEX CONCURRENTLY` cannot run inside a transaction block, and if it fails it leaves an `INVALID` index that still costs write time while being unusable for reads. Always set `lock_timeout` and `statement_timeout` on the migration session, run it outside the deploy transaction, and check `pg_index.indisvalid` afterwards. A plain `CREATE INDEX` on a 92-million-row table takes an `ACCESS EXCLUSIVE` lock and will block every write on `orders` for the duration.

## Production notes

- **Own the migration window.** Build indexes with `CONCURRENTLY`, one per migration, with `lock_timeout = '3s'` so a queued lock cannot stack writes behind it.
- **Budget the build.** `maintenance_work_mem` controls how much of the sort happens in memory. On a 92M-row table a low value turns the build into a long disk-bound merge; raise it for the session, not globally.
- **Watch autovacuum.** An index-only scan is only cheap when the visibility map is current. If `n_dead_tup` grows on `orders`, index-only scans degrade to heap fetches and the plan silently gets slower. Tune `autovacuum_vacuum_scale_factor` per table for large tables.
- **Reset `pg_stat_statements` after a fix** so the improved query does not sit next to its own 30-day history in the same row.
- **Keep the plan stable across parameter values.** Skewed parameters produce different plans; if the driver uses server-side prepared statements, check whether the generic plan is the slow one by comparing `EXPLAIN EXECUTE` with `EXPLAIN` on the literal.
- **Replica caveat.** Long `CREATE INDEX CONCURRENTLY` on the primary blocks WAL replay on hot standbys, which can trigger `max_standby_streaming_delay` conflicts and cancel replica queries. Run the build when analytics are idle.
- **Guard the drop.** Removing an "unused" index is safe only after its `idx_scan` stayed at zero through a full business cycle, including month-end reports.

## Bottlenecks

- **Seq scan on a large table.** The tell is `Seq Scan` with a high `rows` and a small `Rows Removed by Filter`, which means the predicate genuinely matches a lot of data.
- **Index scan with a huge filter.** The tell is `Rows Removed by Filter` in the hundreds of thousands: the index is on the wrong column set.
- **Sort spilling to disk.** The tell is `Sort Method: external merge Disk: ...kB`. Either the index should provide the order or `work_mem` is too low for the sort the query really needs.
- **Heap fetches on an index-only scan.** The tell is a large `Heap Fetches` count, meaning the visibility map is stale and the index is only half helping.
- **Round-trip count.** The tell is many short spans with low individual time and a high total. The database is fine; the application is chatty.
- **Lock waits.** The tell is time attributed to `Lock` or `transactionid` waits in `pg_stat_activity`, not to the query's own execution.
- **Connection contention.** The tell is a fast query that still ends up slow end-to-end because it queued for a pool slot.

## Prevention

- Review `EXPLAIN` for new query shapes before launch.
- Create indexes for every foreign key used in joins.
- Monitor `pg_stat_user_indexes` for unused indexes and remove them.
- Use `CREATE INDEX CONCURRENTLY` in production.
- Load-test with production-sized data, not a nearly empty development table.
- Keep a query-shape test suite: seed realistic skew, assert the plan uses the intended index, fail the build when it changes.
- Instrument rows-read per request, not only query count, so a widening index scan is visible before it becomes an incident.
- Alert on `pg_stat_statements` mean time drift for the top twenty queries by total time.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Add index | Direct read improvement | Slower writes and storage |
| Partial index | Small and fast | Only matches one predicate |
| Covering index with `INCLUDE` | Avoids heap access | Larger index, more write cost |
| Denormalize | Fewer joins | Refresh and consistency work |
| Read replica | Offloads reads | Replication lag |
| Bigger instance | Fast stopgap | Expensive and temporary |
| Lowering `random_page_cost` | Better plans on NVMe | Can regress plans that relied on sequential reads |
| Higher statistics target | Better estimates on skewed data | Slower `ANALYZE`, more catalog memory |
| Cursor pagination | Stable deep pages | Cannot jump to a page number |

## Common mistakes

- Adding an index without reading the plan, so the planner ignores it or the query was never the problem.
- Ordering the index as `(created_at, user_id)` when the query filters on `user_id` first.
- Assuming an index on `(user_id)` also serves `ORDER BY created_at DESC`.
- Testing on a 10,000-row development table where every plan is a sequential scan and every plan is fast enough.
- Ignoring the gap between estimated and actual rows, then blaming the planner for a statistics problem.
- Running `CREATE INDEX` without `CONCURRENTLY` during business hours.
- Leaving an `INVALID` index in place after a failed concurrent build.
- Fixing an N+1 by making each individual query faster.
- Using `SELECT *` in a join so a covering index cannot cover anything.
- Building five indexes for one table and wondering why checkout writes got slower.
- Offloading the slow query to a replica and calling it fixed; the scan still runs, it just runs elsewhere.
- Forgetting that `LIMIT 20` is only cheap when the index supplies the order.

## Metrics to watch

- `pg_stat_statements` mean and total time for the top queries, week over week.
- Rows read per request, and the ratio of rows discarded to rows returned.
- Index usage counts per index, plus unused and invalid indexes.
- `n_dead_tup` and the age of the last autovacuum per large table.
- Sort spills and temp file bytes per database.
- Lock wait time and the count of sessions waiting on `transactionid`.
- Buffer cache hit ratio, and `shared_blks_read` versus `shared_blks_hit` for the hot queries.
- Query count per request, which is the cheapest N+1 detector you can build.

## Key takeaways

- Confirm the plan before adding an index.
- Match the index to the predicate and sort order: equality columns first, then the ordered range.
- Fix N+1 with joins or batched lookups; a faster per-row query is still a round trip.
- Measure write cost after adding indexes.
- Estimate-versus-actual gaps mean statistics, not schema.
- `CONCURRENTLY` plus `lock_timeout` is the only safe way to index a hot table.
- A bigger instance buys time and hides the plan; it rarely fixes the query.

## Next

Read [Slow reads](/topics/slow-reads) when the query is already indexed but still too hot, and [Read-heavy databases](/topics/read-heavy-db) when the next step is distributing that read load.
