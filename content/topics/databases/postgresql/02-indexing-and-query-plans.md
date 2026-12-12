---
title: PostgreSQL indexing and query plans
summary: B-tree, composite, covering, partial, GIN, and BRIN indexes, reading EXPLAIN ANALYZE to separate a bad plan from a missing index, diagnosing stale statistics, fixing N+1 queries, keyset pagination, and index-friendly repositories in Express and NestJS — plus the MongoDB index that solves the same query.
difficulty: intermediate
topic: indexing
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [postgresql, sql, indexing, query-plans, performance, express, nestjs]
objectives:
  - Choose the right index type for a query
  - Order composite index columns correctly and use partial and covering indexes
  - Read EXPLAIN ANALYZE and separate a missing index from a bad estimate
  - Fix N+1 queries and paginate with indexes
  - Operate indexes safely with concurrent builds and usage statistics
---

## Overview

An index is a separate data structure that lets PostgreSQL find rows without scanning the whole table. The planner chooses between a sequential scan and an index scan based on statistics and cost. Indexing is therefore two skills: designing the right index and proving that the planner uses it.

The real life example in this lesson is the lesson-list endpoint of an interview-prep platform at `app.example.com`. The `lessons` table grew from 12,000 rows during development to 1.4 million rows in production once the catalog imported every community course. The endpoint `GET /api/topics/:slug/lessons?limit=20` went from 3 ms to 380 ms at p99 and still returned the same 20 rows.

The plan explained it in one line: a `Seq Scan on lessons` with `Rows Removed by Filter: 1379000` followed by a `Sort` and a `Limit`. PostgreSQL was reading and discarding 1.38 million rows to produce 20. A composite index on `(topic_id, created_at DESC, id DESC)` dropped the p99 to 4 ms and removed the sort entirely.

The second incident in the same quarter was the opposite problem: the table carried nine indexes, three of them duplicates of each other with different names, added by different teams. Bulk imports had slowed to a crawl because every insert wrote nine index entries. The lesson is symmetric — missing indexes are slow reads, surplus indexes are slow writes, and only the plan and the usage counters tell you which one you have.

The fastest way to look wrong in an interview is to say "add an index" without naming the query, the columns, the column order, and the trade-off in write cost.

## What an index does — and what it does not do

| An index does | Why it works |
| --- | --- |
| Turn an equality lookup into a few page reads | B-tree depth is logarithmic; four levels cover millions of rows |
| Return rows in order, removing a `Sort` | The index is stored in key order, so `ORDER BY` on the prefix is free |
| Support range predicates | `created_at > $1` becomes a single contiguous index range |
| Let one index serve many query shapes | The leftmost-prefix rule means `(a, b, c)` serves `a`, `a, b`, and `a, b, c` |
| Answer a query without touching the table | `INCLUDE` columns plus a visible page make an index-only scan possible |
| Keep hot data dense | A partial index on the active working set stays small while history grows |
| Enforce uniqueness | A unique index is the mechanism behind `PRIMARY KEY` and `UNIQUE` |
| Give the planner selectivity information | Range and correlation estimates come from index statistics |

| An index does not do by itself | What to do instead |
| --- | --- |
| Speed up a query that returns 30 percent of the table | A sequential scan is genuinely cheaper; fix the query or the paging |
| Help when the predicate is not written index-friendly | Avoid wrapping the column in a function; index the expression instead |
| Compensate for stale statistics | Run `ANALYZE`, raise `default_statistics_target`, or add `CREATE STATISTICS` |
| Fix an N+1 query pattern | Batch the query or join; ten indexes do not fix 100 round trips |
| Make an unbounded `OFFSET` fast | Keyset pagination, so the engine seeks instead of counting |
| Replace a missing sort column | The sort must appear in the index after the equality columns |
| Stay small forever | Bloat accumulates; monitor size and `REINDEX CONCURRENTLY` when needed |
| Cost nothing on writes | Every index adds a heap-to-index write per row and doubles WAL for indexed updates |
| Be guaranteed to be used | The planner decides; prove it with `EXPLAIN` |

> [!INFO]
> `random_page_cost` is the planner's assumption about the cost of a non-sequential page read, and its default value of `4` dates from spinning disks. On NVMe or a fully cached dataset, lowering it to `1.1` — often per-session on the read replicas — makes index scans look cheaper and can change plans substantially without touching a single query.

## How PostgreSQL uses indexes

```mermaid title="Query planning and execution"
flowchart TD
  SQL[SQL query] --> Parse[Parse and rewrite]
  Parse --> Plan[Planner compares paths]
  Plan --> Stats[Table and index statistics]
  Stats --> Choice{Cheapest path}
  Choice -->|selective predicate| Index[Index scan]
  Choice -->|large fraction of rows| Seq[Sequential scan]
  Choice -->|ordered output| IndexOnly[Index-only scan]
  Index --> Rows[Fetch and return rows]
  Seq --> Rows
  IndexOnly --> Rows
```

The planner estimates how many rows a predicate will match. If the estimate is a large fraction of the table, a sequential scan is often cheaper than random index reads. That is why a low-selectivity index can be ignored.

```mermaid title="What an index scan actually costs"
flowchart LR
  Root[B-tree root page] --> Branch[Branch pages]
  Branch --> Leaf[Leaf page with TIDs]
  Leaf --> Heap[Heap fetch per TID]
  Heap --> Visible{Page visible}
  Visible -->|yes and covering| Only[Index-only scan]
  Visible -->|no| Read[Random heap page read]
  Read --> Cache{In shared buffers}
  Cache -->|hit| Fast[Cheap]
  Cache -->|miss| Disk[Expensive]
```

The estimate on the left side of an `EXPLAIN` line is a guess built from `pg_statistic`. The actual time on the right is measured. When they disagree by an order of magnitude, the problem is statistics, not the index.

## Index types

| Index | Best for | Example |
| --- | --- | --- |
| B-tree | Equality, ranges, sorting | `WHERE created_at > now() - interval '7 days'` |
| Hash | Equality only | `WHERE session_token = $1` |
| GIN | Arrays, JSONB, full-text | `WHERE tags @> ARRAY['sql']` |
| GiST | Geometric and range types | `WHERE period && tstzrange(...)` |
| BRIN | Huge append-only tables | Time-series by block range |
| SP-GiST | Non-balanced data such as prefixes and quadtrees | `WHERE path <@ 'top.sales.eu'` |
| Bloom | Many equality columns on very wide tables | Ad-hoc filters where no composite index fits |

Start with B-tree. Reach for GIN when querying JSONB or arrays, and BRIN for very large append-only tables where a small index footprint matters.

```sql tab="B-tree" group="index" groupTitle="Three index shapes for three query shapes"
-- Dashboard: one user's recent progress, newest first.
CREATE INDEX study_progress_user_recent_idx
  ON study_progress (user_id, updated_at DESC);

-- Topic lesson list: equality first, then the sort column, then the tiebreaker
-- so a keyset cursor can seek instead of counting.
CREATE INDEX CONCURRENTLY lessons_topic_created_id_idx
  ON lessons (topic_id, created_at DESC, id DESC);
```

```sql tab="Partial" group="index"
-- Work queue: only pending rows are interesting, and the table keeps growing
-- with completed history that no query scans.
CREATE INDEX outbox_pending_idx
  ON outbox (id)
  WHERE published_at IS NULL;

-- Soft delete: uniqueness applies only to live rows.
CREATE UNIQUE INDEX lessons_slug_live_idx
  ON lessons (slug)
  WHERE deleted_at IS NULL;
```

```sql tab="GIN on JSONB" group="index"
-- Flexible attributes live in jsonb, but the query is still a real predicate.
CREATE INDEX lesson_meta_gin_idx
  ON lessons USING gin (meta jsonb_path_ops);

-- jsonb_path_ops is smaller and faster than the default jsonb_ops, but it
-- supports only the @> containment operator.
SELECT id, title FROM lessons WHERE meta @> '{"level":"advanced"}'::jsonb;
```

```sql tab="BRIN" group="index"
-- An append-only event table ordered by time. A BRIN index is a few megabytes
-- instead of hundreds, because it stores min/max per block range.
CREATE INDEX events_occurred_brin_idx
  ON events USING brin (occurred_at) WITH (pages_per_range = 64);

SELECT count(*) FROM events WHERE occurred_at >= now() - interval '1 hour';
```

A BRIN index only helps when the physical row order correlates with the column — typically an insert-only table where `occurred_at` tracks insertion order. Check `pg_stats.correlation` before reaching for one; a value near zero means BRIN will return vast ranges and lose to a B-tree.

## Composite index column order

A composite index on `(a, b, c)` can serve:

- `WHERE a = ?`
- `WHERE a = ? AND b = ?`
- `WHERE a = ? AND b = ? AND c = ?`
- `WHERE a = ? ORDER BY b`

It cannot efficiently serve `WHERE b = ?` alone. Put equality columns first, then the range or sort column.

| Query shape | Served by `(a, b, c)` | Why |
| --- | --- | --- |
| `WHERE a = 1` | Yes | Leftmost prefix |
| `WHERE a = 1 AND b > 5` | Yes | Equality prefix, then range |
| `WHERE a = 1 ORDER BY b` | Yes, no sort | Index order matches |
| `WHERE a = 1 ORDER BY c` | No | `b` sits between them; the sort returns |
| `WHERE b = 1` | No | Missing the leading column |
| `WHERE c = 1` | No, unless an index-only scan is cheaper | Missing the leading column |
| `WHERE a = 1 AND c = 1` | Partially | Only `a` narrows the range |

```sql title="postgres/composite-index.sql"
-- Query: recent progress for one user, newest first.
CREATE INDEX study_progress_user_recent_idx
  ON study_progress (user_id, updated_at DESC);

-- Query: active tickets for one spot type, oldest first.
CREATE INDEX tickets_type_status_created_idx
  ON tickets (status, vehicle_type, created_at)
  WHERE status = 'active';
```

The second index is also **partial**: it only contains active tickets, so it stays small even when the table grows with historical tickets.

The rule of thumb worth remembering is **equality, sort, range**. Equality columns that appear in the `WHERE` clause go first, the `ORDER BY` column next, and any remaining range predicate last, because a range predicate stops the index from being useful for anything after it in the key.

## Bad plan versus optimized plan

Run `EXPLAIN (ANALYZE, BUFFERS)` to see the actual plan, not just the estimate. Read the two plans below as one story: the same query, the same data, one index apart.

```sql tab="Bad plan" group="plan" groupTitle="The same query before and after one composite index"
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title FROM lessons WHERE topic_id = 42 ORDER BY created_at DESC LIMIT 20;

Limit  (cost=0.00..1200.00 rows=20 width=48) (actual time=0.050..18.400 rows=20 loops=1)
  ->  Sort  (cost=0.00..1500.00 rows=200000 width=48) (actual time=0.048..18.300 rows=20 loops=1)
        Sort Key: created_at DESC
        ->  Seq Scan on lessons  (cost=0.00..900.00 rows=200000 width=48) (actual time=0.010..9.000 rows=200000 loops=1)
              Filter: (topic_id = 42)
              Rows Removed by Filter: 199000
```

```sql tab="Optimized" group="plan"
-- CONCURRENTLY keeps reads and writes running while the index builds.
CREATE INDEX CONCURRENTLY lessons_topic_created_idx
  ON lessons (topic_id, created_at DESC);

EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title FROM lessons WHERE topic_id = 42 ORDER BY created_at DESC LIMIT 20;

Limit  (cost=0.42..12.00 rows=20 width=48) (actual time=0.020..0.050 rows=20 loops=1)
  ->  Index Scan using lessons_topic_created_idx on lessons
        (cost=0.42..1200.00 rows=200000 width=48) (actual time=0.018..0.045 rows=20 loops=1)
        Index Cond: (topic_id = 42)
```

What to look for:

- **Seq Scan** on a large table with a selective filter is a red flag.
- **Rows Removed by Filter** much larger than returned rows means the index is missing or the estimate is wrong.
- **actual time** far above **cost estimate** suggests stale statistics. Run `ANALYZE`.
- **Buffers** show cache behavior; a high `read` count means cold data.
- **Nested Loop** over a large outer row count often indicates an N+1-shaped plan.
- **The `Sort` disappearing** is the proof that the index order matched the `ORDER BY`, not just that the filter got faster.

> [!INFO]
> A `Sort` node above a `Limit` is not always fatal — PostgreSQL tops the sort, so it can stop early. But it still reads every matching row into the sort. When the plan shows `Sort Method: external merge Disk: 24MB`, it spilled to disk and the query is now I/O-bound on the temporary file, not on the table.

## Covering and partial indexes

A **covering index** includes all columns the query needs, so PostgreSQL can answer from the index alone (an index-only scan).

```sql title="postgres/covering-index.sql"
CREATE INDEX lessons_topic_cover_idx
  ON lessons (topic_id, created_at DESC)
  INCLUDE (title);
```

A **partial index** indexes only rows that satisfy a predicate. It is ideal for queues, active records, and soft-deleted tables.

```sql title="postgres/partial-index.sql"
CREATE INDEX outbox_pending_idx
  ON outbox (id)
  WHERE published_at IS NULL;
```

Keep the predicate identical to the query predicate, otherwise the planner will not use the index.

An index-only scan still consults the visibility map. If a large fraction of pages are not marked all-visible because `VACUUM` has not run, PostgreSQL falls back to heap fetches and the covering index delivers much less than promised. `EXPLAIN (ANALYZE, BUFFERS)` shows this as `Heap Fetches: 152340` on the index-only scan node.

### When the index exists but the planner ignores it

Three causes cover most cases: the predicate is not indexable as written, the statistics are wrong, or the cost model does not believe the index is cheaper.

```sql title="postgres/why-not-used.sql"
-- Predicate not indexable: the function call hides the column.
SELECT * FROM users WHERE lower(email) = 'ada@example.com';
-- Either index the expression, or store a normalised column.
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

-- Type mismatch: the column is text but the parameter arrives as json/numeric,
-- so PostgreSQL cannot use the plain text index.
-- Fix the cast at the boundary, not in the query.

-- Correlated columns: city and postal_code are not independent, so the
-- planner multiplies two selectivities and gets a bad estimate.
CREATE STATISTICS lessons_city_postal (dependencies, ndistinct)
  ON city, postal_code FROM lessons;
ANALYZE lessons;

-- Stale statistics after a bulk load.
ANALYZE lessons;

-- Verify which index the planner would consider and what it actually costs.
SET enable_seqscan = off;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title FROM lessons WHERE topic_id = 42 ORDER BY created_at DESC LIMIT 20;
RESET enable_seqscan;
```

`SET enable_seqscan = off` is a diagnostic tool, not a fix. If the plan switches to the index but the measured time is worse, the planner was right and the query shape is the problem.

## N+1 and joins

The N+1 pattern is one query for a list plus one query per item:

```ts title="express/n-plus-one.ts"
// Bad: one query per lesson.
for (const lesson of lessons) {
  lesson.topic = await db.query("SELECT * FROM topics WHERE id = $1", [lesson.topic_id]);
}
```

Replace it with a join or a batched `IN` query:

```ts title="express/batched-query.ts"
const topicIds = [...new Set(lessons.map((lesson) => lesson.topic_id))];
const { rows: topics } = await db.query(
  "SELECT id, slug, title FROM topics WHERE id = ANY($1::bigint[])",
  [topicIds]
);
const byId = new Map(topics.map((topic) => [topic.id, topic]));
lessons.forEach((lesson) => {
  lesson.topic = byId.get(lesson.topic_id);
});
```

The three shapes are worth comparing directly, because they differ in round trips, plan stability, and how they fail.

```ts tab="Naive loop" group="nplus1" groupTitle="One list, three ways to fetch its parents"
// 1 + N round trips. At 50 lessons and 1 ms per query that is 51 ms of
// latency, 50 pool acquisitions, and no chance for the planner to batch.
const lessons = await findLessons(topicId);
for (const lesson of lessons) {
  lesson.topic = (await db.query("SELECT * FROM topics WHERE id = $1", [lesson.topic_id]))
    .rows[0];
}
```

```ts tab="Batched IN" group="nplus1"
// 2 round trips. Works with any repository layer and needs no SQL join,
// which matters when the rows come from different services or shards.
const lessons = await findLessons(topicId);
const topicIds = [...new Set(lessons.map((lesson) => lesson.topic_id))];
const { rows: topics } = await db.query(
  "SELECT id, slug, title FROM topics WHERE id = ANY($1::bigint[])",
  [topicIds]
);
const byId = new Map(topics.map((topic) => [topic.id, topic]));
lessons.forEach((lesson) => {
  lesson.topic = byId.get(lesson.topic_id);
});
```

```ts tab="Join" group="nplus1"
// 1 round trip, and the planner can choose the join strategy. Best when the
// parent columns are always needed and both tables live in one database.
const { rows } = await db.query(
  `SELECT l.id, l.slug, l.title, l.created_at,
          t.slug AS topic_slug, t.title AS topic_title
     FROM lessons l
     JOIN topics t ON t.id = l.topic_id
    WHERE l.topic_id = $1
    ORDER BY l.created_at DESC, l.id DESC
    LIMIT 20`,
  [topicId]
);
```

## Pagination

For pagination, prefer keyset pagination over large offsets:

```sql title="postgres/keyset-pagination.sql"
SELECT id, title, created_at
  FROM lessons
 WHERE topic_id = $1
   AND (created_at, id) < ($2, $3)
 ORDER BY created_at DESC, id DESC
 LIMIT 20;
```

`OFFSET 100000` still reads and discards 100,000 rows. Keyset pagination uses the index directly.

```sql tab="OFFSET" group="pagination" groupTitle="Deep pages: offset versus keyset"
-- Page 5000. PostgreSQL walks and discards 99,980 rows, and the cost grows
-- linearly with page number. The row-comparison keeps the result stable only
-- if the sort key is unique.
SELECT id, title, created_at
  FROM lessons
 WHERE topic_id = $1
 ORDER BY created_at DESC, id DESC
 LIMIT 20 OFFSET 99980;
```

```sql tab="Keyset" group="pagination"
-- Row-value comparison on the same index that serves the sort: a seek, then
-- 20 sequential index entries, regardless of how deep the page is.
SELECT id, title, created_at
  FROM lessons
 WHERE topic_id = $1
   AND (created_at, id) < ($2, $3)
 ORDER BY created_at DESC, id DESC
 LIMIT 20;
```

```sql tab="Index that serves it" group="pagination"
-- The cursor columns must match the index tail exactly, in the same direction.
CREATE INDEX CONCURRENTLY lessons_topic_created_id_idx
  ON lessons (topic_id, created_at DESC, id DESC);
```

Keyset costs the product something: no random page jumps, and a cursor that must be opaque to the client — usually a base64 pair of `created_at` and `id`. Accept that as a product decision, not an accident.

## The same index in MongoDB

The physical structure differs, the reasoning does not. Both engines want equality columns first, then the sort, and both punish an index the query cannot use.

```js tab="MongoDB" group="compare" groupTitle="Recent lessons in one topic, both engines"
// Compound index: equality field, then the sort field, then the tiebreaker.
db.lessons.createIndex({ topicId: 1, createdAt: -1, _id: -1 });

// find() with sort and limit uses the index end to end and needs no sort stage.
db.lessons
  .find({ topicId: 42 })
  .sort({ createdAt: -1, _id: -1 })
  .limit(20)
  .explain("executionStats");
// Look for stage: "IXSCAN" and totalKeysExamined close to nReturned.
// A SORT stage or a COLLSCAN means the index does not match the query shape.
```

```sql tab="PostgreSQL" group="compare"
CREATE INDEX CONCURRENTLY lessons_topic_created_id_idx
  ON lessons (topic_id, created_at DESC, id DESC);

EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title, created_at
  FROM lessons
 WHERE topic_id = 42
 ORDER BY created_at DESC, id DESC
 LIMIT 20;
-- Look for an Index Scan with no Sort node above it.
```

| Concern | PostgreSQL | MongoDB |
| --- | --- | --- |
| Build without blocking writes | `CREATE INDEX CONCURRENTLY` | Background builds are the default in modern versions |
| Prove the index is used | `EXPLAIN` shows the index name and `Index Cond` | `explain` shows `IXSCAN` and `totalKeysExamined` |
| Unused index detection | `pg_stat_user_indexes.idx_scan` | `$indexStats` per index |
| Covering query | `INCLUDE` columns plus visibility map | Index covers the filter and sort; the fetch stage remains |
| Array or document field | GIN on `jsonb` or arrays | Multikey index, one entry per array element |

## Query layer in Express and NestJS

```ts tab="Express" group="query" groupTitle="Keyset list endpoint in both frameworks"
import { Pool } from "pg";

export const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 20 });

export async function listLessons(
  topicId: string,
  cursor?: { at: string; id: string }
) {
  const params: unknown[] = [topicId];
  let cursorClause = "";

  if (cursor) {
    params.push(cursor.at, cursor.id);
    cursorClause = "AND (created_at, id) < ($2::timestamptz, $3::uuid)";
  }

  const { rows } = await db.query(
    `SELECT id, slug, title, created_at
       FROM lessons
      WHERE topic_id = $1 ${cursorClause}
      ORDER BY created_at DESC, id DESC
      LIMIT 20`,
    params
  );
  return rows;
}
```

```ts tab="NestJS" group="query"
import { Inject, Injectable } from "@nestjs/common";
import { Pool } from "pg";

@Injectable()
export class LessonsService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async list(topicId: string) {
    const { rows } = await this.db.query(
      `SELECT id, slug, title, created_at
         FROM lessons
        WHERE topic_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [topicId]
    );
    return rows;
  }
}
```

Keep the query shape and the index shape in the same repository file so a reviewer can compare them.

## Operations

Indexes are operational objects with a lifecycle: build, measure, rebuild, and drop. Treat that lifecycle as a runbook, not a one-time decision.

- Run `ANALYZE` after large data changes; stale statistics cause bad plans.
- Use `CREATE INDEX CONCURRENTLY` in production to avoid locking writes. It cannot run inside a transaction, so your migration tool must support non-transactional migrations.
- Set `lock_timeout` on index and DDL sessions so a blocked build fails instead of blocking everyone behind it.
- Watch `pg_stat_progress_create_index` during a long build; on a large table it can run for an hour and consume I/O.
- Monitor `pg_stat_user_indexes` for unused indexes and remove them.
- Beware of indexing low-selectivity columns such as `status` on a huge table without a partial predicate.
- Use `EXPLAIN (ANALYZE, BUFFERS)` with realistic data, not a nearly empty development table.
- Keep a `fillfactor` below 100 on update-heavy tables so HOT updates can reuse space in the same page.

> [!WARNING]
> A failed `CREATE INDEX CONCURRENTLY` leaves an `INVALID` index behind. The planner will not use it for reads, but PostgreSQL still updates it on every write, so it is pure cost until you drop it. Check `pg_index.indisvalid` after any cancelled or timed-out build, and drop the leftovers before retrying — otherwise you double the write cost of a column that is already indexed.

```sql tab="Slow statements" group="diagnostics" groupTitle="Finding the queries and indexes that matter"
SELECT left(query, 70) AS statement,
       calls,
       round(mean_exec_time::numeric, 2)  AS mean_ms,
       round(total_exec_time::numeric)    AS total_ms,
       rows
  FROM pg_stat_statements
 ORDER BY total_exec_time DESC
 LIMIT 20;
```

```sql tab="Index usage" group="diagnostics"
SELECT relname,
       indexrelname,
       idx_scan,
       idx_tup_read,
       pg_size_pretty(pg_relation_size(indexrelid)) AS size
  FROM pg_stat_user_indexes
 ORDER BY pg_relation_size(indexrelid) DESC
 LIMIT 20;
```

```sql tab="Unused and duplicate" group="diagnostics"
-- Never scanned, excluding indexes that back a constraint.
SELECT relname, indexrelname, pg_size_pretty(pg_relation_size(indexrelid)) AS size
  FROM pg_stat_user_indexes i
 WHERE i.idx_scan = 0
   AND i.indexrelid NOT IN (SELECT conindid FROM pg_constraint)
 ORDER BY pg_relation_size(i.indexrelid) DESC;

-- Two indexes over the same key columns under different names.
SELECT indrelid::regclass AS table_name,
       array_agg(indexrelid::regclass) AS indexes,
       indkey
  FROM pg_index
 GROUP BY indrelid, indkey
HAVING count(*) > 1;
```

`idx_scan = 0` is only meaningful after at least one full statistics cycle and a representative workload. A monthly report index legitimately shows zero for 29 days — check `pg_stat_reset` age and the query text before dropping anything.

## Bottlenecks

- **Sequential scans driven by a low-selectivity predicate.** No index helps a query that legitimately matches 40 percent of the table; fix the query or the page size.
- **Sorts that spill to disk.** `Sort Method: external merge` means `work_mem` was exceeded; either raise it per session or make the index provide the order.
- **Nested loops over large outer sets.** A join with a bad estimate re-executes the inner side thousands of times. Look for `loops=` much greater than 1.
- **Random heap reads on cold data.** An index scan that misses the buffer cache reads a page per row. Correlate with `Buffers: shared read` in the plan.
- **Write amplification from index count.** Bulk inserts into a table with nine indexes write nine extra entries per row, and each one can split a page.
- **Index bloat.** Repeated inserts and deletes leave half-empty pages; index size grows far beyond the live data and every scan reads more.
- **Stale statistics.** After a bulk import the planner may still believe the table has 12,000 rows and pick a nested loop for a 1.4 million row table.
- **Unbounded `OFFSET`.** Cost grows linearly with page depth and the deepest pages are the slowest for exactly the users who scroll furthest.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Composite index | Serves many query shapes | Column order matters; one wrong column wastes it |
| Covering index | Index-only scans | Larger index and more write cost |
| Partial index | Small and fast | Only serves matching predicates |
| More indexes | Faster reads | Slower writes and more storage |
| BRIN | Tiny footprint on append-only data | Only useful with physical correlation |
| Hash index | Small for long equality keys | No range or sort support |
| Keyset pagination | Stable performance at any depth | No random page jumps; opaque cursors |
| `CREATE INDEX CONCURRENTLY` | No write lock | Slower, cannot run in a transaction |
| Higher `work_mem` | Sorts stay in memory | Per-sort allocation multiplied by concurrency |
| Lower `random_page_cost` | Index scans preferred on SSD | Plans change; must be validated per workload |

## Common mistakes

- Adding an index without naming the query and the `ORDER BY` it is meant to serve.
- Building `(a, b)` when the query filters on `b` and sorts by `a`.
- Putting a range predicate before the sort column in a composite index and losing the free sort.
- Wrapping an indexed column in a function — `WHERE date(created_at) = ...` — and then wondering why the index is unused.
- Reading `EXPLAIN` without `ANALYZE` and reporting estimated costs as if they were measurements.
- Running `CREATE INDEX CONCURRENTLY` inside a migration transaction and getting a hard error on deploy.
- Leaving an `INVALID` index behind after a failed concurrent build and assuming it is in use.
- Never running `ANALYZE` after a bulk import, then blaming the planner for a nested loop over a million rows.
- Dumping every index that shows `idx_scan = 0` without checking the statistics age and the query that owns it.
- Paging products with `OFFSET 5000` and calling the resulting p99 "database latency".
- Fixing an N+1 by adding an index to the inner query instead of removing the round trips.
- Raising `work_mem` to a large value globally and multiplying it by the connection pool size.

## Metrics to watch

- Query p50, p95, and p99 latency from `pg_stat_statements` `mean_exec_time`, split by application route.
- `pg_stat_user_tables.seq_scan` and `seq_tup_read` on large tables, which should not dominate.
- Share of queries with a `Sort` node above 10 ms of `actual time`.
- `pg_stat_user_indexes.idx_scan` per index, plus index size growth week over week.
- Index bloat ratio and table bloat ratio from `pgstattuple` or a bloat query.
- `Buffers: shared hit` versus `shared read` ratio for the top ten queries.
- Temporary file bytes written, as the notification that sorts are spilling.
- `pg_stat_progress_create_index` during migrations, and lock wait time during DDL.
- Write throughput per table versus index count, as the cost side of the ledger.
- Rows returned per `n_tup_fetch` on the hot indexes, to catch an index that serves a query it cannot satisfy.

## Key takeaways

- Design indexes from real queries: equality columns first, then range or sort.
- Read `EXPLAIN ANALYZE`; do not guess.
- An index the planner ignores is just write overhead.
- Fix N+1 with joins or batched `IN` queries.
- Keyset pagination beats large offsets.
- Separate "missing index" from "bad estimate": the first needs DDL, the second needs statistics.
- Every index is a permanent tax on writes; audit usage and drop the ones nobody scans.

## Next

Read [PostgreSQL transactions and isolation](/topics/acid-properties) to keep multi-statement writes correct, and [MongoDB aggregation pipelines](/topics/what-is-the-aggregation-pipeline) for the document-database equivalent of query planning. The relational modeling decisions behind these tables are in [Relational modeling and schema design in PostgreSQL](/topics/relational-modeling-and-schema-design).
