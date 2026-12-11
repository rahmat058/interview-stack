---
title: PostgreSQL indexing and query plans
summary: B-tree, composite, covering, and partial indexes, reading EXPLAIN ANALYZE, fixing N+1 queries, and wiring index-friendly queries into Express and NestJS.
difficulty: intermediate
topic: indexing
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [postgresql, sql, indexing, query-plans, performance, express, nestjs]
objectives:
  - Choose the right index type for a query
  - Order composite index columns correctly
  - Read EXPLAIN ANALYZE and spot sequential scans and bad estimates
  - Fix N+1 queries and paginate with indexes
---

## Overview

An index is a separate data structure that lets PostgreSQL find rows without scanning the whole table. The planner chooses between a sequential scan and an index scan based on statistics and cost. Indexing is therefore two skills: designing the right index and proving that the planner uses it.

The fastest way to look wrong in an interview is to say "add an index" without naming the query, the columns, the column order, and the trade-off in write cost.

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

## Index types

| Index | Best for | Example |
| --- | --- | --- |
| B-tree | Equality, ranges, sorting | `WHERE created_at > now() - interval '7 days'` |
| Hash | Equality only | `WHERE session_token = $1` |
| GIN | Arrays, JSONB, full-text | `WHERE tags @> ARRAY['sql']` |
| GiST | Geometric and range types | `WHERE period && tstzrange(...)` |
| BRIN | Huge append-only tables | Time-series by block range |

Start with B-tree. Reach for GIN when querying JSONB or arrays, and BRIN for very large append-only tables where a small index footprint matters.

## Composite index column order

A composite index on `(a, b, c)` can serve:

- `WHERE a = ?`
- `WHERE a = ? AND b = ?`
- `WHERE a = ? AND b = ? AND c = ?`
- `WHERE a = ? ORDER BY b`

It cannot efficiently serve `WHERE b = ?` alone. Put equality columns first, then the range or sort column.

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

## Reading EXPLAIN ANALYZE

Run `EXPLAIN (ANALYZE, BUFFERS)` to see the actual plan, not just the estimate.

Before the index:

```sql title="EXPLAIN before"
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title FROM lessons WHERE topic_id = 42 ORDER BY created_at DESC LIMIT 20;

Limit  (cost=0.00..1200.00 rows=20 width=48) (actual time=0.050..18.400 rows=20 loops=1)
  ->  Sort  (cost=0.00..1500.00 rows=200000 width=48) (actual time=0.048..18.300 rows=20 loops=1)
        Sort Key: created_at DESC
        ->  Seq Scan on lessons  (cost=0.00..900.00 rows=200000 width=48) (actual time=0.010..9.000 rows=200000 loops=1)
              Filter: (topic_id = 42)
              Rows Removed by Filter: 199000
```

After adding the composite index:

```sql title="EXPLAIN after"
CREATE INDEX lessons_topic_created_idx ON lessons (topic_id, created_at DESC);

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

## Express integration

```ts title="express/lessons.repository.ts"
export async function listLessons(db: Pool, topicId: string, cursor?: { at: string; id: string }) {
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

## NestJS integration

```ts title="nestjs/lessons/lessons.service.ts"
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

## Production notes

- Every index slows writes and consumes storage. Add an index for a query, not for a column.
- Run `ANALYZE` after large data changes; stale statistics cause bad plans.
- Use `CREATE INDEX CONCURRENTLY` in production to avoid locking writes.
- Monitor `pg_stat_user_indexes` for unused indexes and remove them.
- Beware of indexing low-selectivity columns such as `status` on a huge table without a partial predicate.
- Use `EXPLAIN (ANALYZE, BUFFERS)` with realistic data, not a nearly empty development table.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Composite index | Serves many query shapes | Column order matters |
| Covering index | Index-only scans | Larger index |
| Partial index | Small and fast | Only serves matching predicates |
| More indexes | Faster reads | Slower writes, more storage |
| Keyset pagination | Stable performance | No random page jumps |

## Key takeaways

- Design indexes from real queries: equality columns first, then range or sort.
- Read `EXPLAIN ANALYZE`; do not guess.
- An index the planner ignores is just write overhead.
- Fix N+1 with joins or batched `IN` queries.
- Keyset pagination beats large offsets.

## Next

Read [PostgreSQL transactions and isolation](/topics/acid-properties) to keep multi-statement writes correct, and [MongoDB aggregation pipelines](/topics/what-is-the-aggregation-pipeline) for the document-database equivalent of query planning.
