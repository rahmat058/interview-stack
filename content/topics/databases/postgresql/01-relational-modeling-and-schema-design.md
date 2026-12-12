---
title: Relational modeling and schema design in PostgreSQL
summary: Model the interview-prep domain as tables, keys, and constraints, choose identity strategies, keep every invariant the database can enforce inside the database, run expand-then-contract migrations without locking a live table, and query the schema from Express and NestJS — with the MongoDB equivalent of each decision.
difficulty: intermediate
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [postgresql, sql, schema-design, normalization, constraints, migrations, express, nestjs]
objectives:
  - Translate entities and relationships into tables, keys, and constraints
  - Choose an identity strategy and decide which invariant belongs in the database
  - Apply normalization and know when denormalization is justified
  - Run expand-then-contract migrations that do not lock a live table
  - Query PostgreSQL from Express and NestJS with parameterized SQL
---

## Overview

Relational modeling is the discipline of turning a domain into tables that preserve correctness. PostgreSQL gives you strong tools for that: primary keys, foreign keys, unique and check constraints, transactions, and a mature query planner.

The real life example in this lesson is the study-progress service behind an interview-prep product. It runs PostgreSQL 16 on a primary with one read replica. There are 420,000 users, 3.2 million `study_progress` rows, 180,000 `bookmarks`, and a dashboard query that every logged-in user hits on page load. Writes are modest — about 900 progress updates per second at peak — but they are spread across four tables that all reference `users` and `topics`.

Two incidents made schema design a real topic for this service:

- A migration that added `CHECK (confidence BETWEEN 0 AND 5)` with a plain `ALTER TABLE ADD CONSTRAINT` took an `ACCESS EXCLUSIVE` lock, scanned 3.2 million rows, and held it for nine seconds. Every write that queued behind it waited, the connection pool filled, and the dashboard started returning 500s even though the table itself was readable.
- A denormalized `topic_title` column on `bookmarks` drifted from `topics.title` after 40,000 topic renames, and the "my bookmarks" page showed stale titles for nine months because nobody owned the refresh job.

Both failures are schema failures, not query failures. The fix in each case was to move correctness into the database and to change how the schema evolves, not to add a cache.

For interviews, the signal is not memorizing normal forms. It is being able to say: "Here are the entities, here are the relationships, here is the key, here is what must never be duplicated, and here is the index that makes the common query fast."

## What relational modeling does — and what it does not do

A PostgreSQL schema is an executable specification of what may never be true. The tables hold data; the constraints hold the invariants.

| The schema does | Why it belongs in the database |
| --- | --- |
| Primary keys and identity columns | One canonical identity per row that every foreign key and index can rely on |
| Foreign keys with explicit `ON DELETE` behavior | Orphan rows become impossible instead of a nightly cleanup job |
| `UNIQUE` constraints | Duplicate emails, duplicate bookmarks, and double-charged subscriptions are rejected at write time |
| `CHECK` constraints | Enum-like status columns and numeric ranges cannot be violated by a second service or a manual `UPDATE` |
| `NOT NULL` and defaults | The writer forgets a column, the reader does not crash |
| Composite primary keys | "One row per user per topic" is expressed as a fact, not a convention |
| Partial unique indexes | "Only one active reservation per seat" without a surrogate boolean that can drift |
| `timestamptz` and `numeric` | Instants and money keep their meaning across time zones and floating point |
| Generated columns and views | A derived value has exactly one definition, in one place |
| Row-level security | Tenant isolation enforced below the application |

| What the schema does not do by itself | Use instead |
| --- | --- |
| Field-level validation messages, i18n, and form errors | Application validation, with the constraint as the backstop |
| Business rules that need an external service or the clock | Application logic; constrain the shape, not the policy |
| Uniqueness across databases, shards, or services | One owning service with an idempotency key |
| Referential integrity to another service's database | A local read model plus a reconciliation job |
| Keeping a denormalized counter correct | A trigger, a transaction, or a scheduled refresh with an owner |
| Making "unique among non-deleted rows" work for free | A partial unique index with the soft-delete predicate |
| Retrofitting a constraint onto a live 100 GB table instantly | Expand-then-contract migrations and `NOT VALID` |
| Remembering what a value was at the time of the event | A snapshot column on the row that recorded the event |
| Documenting the model | `COMMENT ON` plus a data dictionary in the repo |
| Authorization per row in every application code path | RLS policies, or a repository layer that cannot bypass them |

## How PostgreSQL enforces a schema

Constraints are not metadata that the planner reads on request. Each one is a real check on a real code path, and the cost lands on writes rather than reads.

```mermaid title="How one INSERT is checked and written"
flowchart TD
  Req[INSERT or UPDATE arrives] --> Parse[Parse and rewrite]
  Parse --> Defaults[Evaluate defaults and generated columns]
  Defaults --> NotNull[Check NOT NULL per column]
  NotNull --> Check[Evaluate CHECK constraints per row]
  Check --> Unique[Probe each unique index]
  Unique --> Heap[Write a new row version to the heap]
  Heap --> Index[Insert into every index]
  Index --> Fk[Fire foreign key checks at end of statement]
  Fk --> Wal[Flush WAL according to commit settings]
  Wal --> Done[Commit and publish the snapshot]
```

Three consequences follow, and each one shows up in production:

- **Every index is a write cost.** Adding a fifth index to `study_progress` makes each progress update write five index entries and five WAL records. An index that no query uses is pure loss.
- **Unique checks are index probes, not scans.** That is why `UNIQUE` is cheap even on a large table, and why a duplicate insert under load returns SQLSTATE `23505` in microseconds instead of serializing the table.
- **Foreign key checks take a share lock on the parent row.** An insert into `bookmarks` locks the referenced `users` row with `FOR KEY SHARE` until the statement finishes. A concurrent `UPDATE users ... FOR UPDATE` in a long transaction can therefore block bookmark inserts, which is one of the least obvious lock waits in a young schema.

> [!INFO]
> `UNIQUE` and `PRIMARY KEY` create a B-tree index automatically; `CHECK` and `NOT NULL` do not create anything. That is why a `CHECK` is nearly free to keep and why a unique constraint must be planned as an index. It is also why dropping a redundant unique constraint can be a real write-throughput win.

## Entities and relationships

Consider an interview-prep product: users study topics through lessons and track progress.

```mermaid title="Interview prep entities"
erDiagram
  USERS ||--o{ STUDY_PROGRESS : tracks
  USERS ||--o{ BOOKMARKS : saves
  TOPICS ||--o{ LESSONS : contains
  TOPICS ||--o{ STUDY_PROGRESS : referenced_by
  LESSONS ||--o{ BOOKMARKS : referenced_by

  USERS {
    uuid id
    text email
    text display_name
    timestamptz created_at
  }
  TOPICS {
    bigint id
    text slug
    text title
  }
  LESSONS {
    uuid id
    bigint topic_id
    text slug
    text title
  }
  STUDY_PROGRESS {
    uuid user_id
    bigint topic_id
    text status
    smallint confidence
    timestamptz updated_at
  }
  BOOKMARKS {
    uuid user_id
    uuid lesson_id
    timestamptz created_at
  }
```

Read the diagram as a set of decisions rather than a picture:

1. `study_progress` is keyed by the pair, not by a surrogate id. There is exactly one progress row per user per topic, and the primary key says so.
2. `bookmarks` is also keyed by the pair. A "unique" rule implemented as an application check would drift the first time two requests raced.
3. `lessons` owns its rows relative to `topics`, so `ON DELETE CASCADE` is correct: deleting a topic deletes its lessons, which deletes their bookmarks.
4. `study_progress` references `topics`, not `lessons`, because progress is tracked per topic. If the product ever needs per-lesson progress, that is a new table, not a new column.

## Keys and constraints

- **Primary key** — the stable identity of a row. Use `bigint generated always as identity` for internal IDs and `uuid` when IDs cross service boundaries.
- **Natural key** — a real-world unique value, such as `users.email`. Keep it as a `UNIQUE` constraint, not necessarily the primary key.
- **Foreign key** — enforces that a child row references an existing parent. Choose `ON DELETE` behavior deliberately: `CASCADE` for owned rows, `RESTRICT` for shared references.
- **Check constraint** — encodes a domain rule the application must not violate.
- **Unique constraint** — prevents duplicates and also creates an index.

```sql title="postgres/schema.sql"
CREATE TABLE users (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email        TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email))
);

CREATE TABLE topics (
  id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug  TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL
);

CREATE TABLE lessons (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id BIGINT NOT NULL REFERENCES topics (id) ON DELETE CASCADE,
  slug     TEXT NOT NULL UNIQUE,
  title    TEXT NOT NULL
);

CREATE TABLE study_progress (
  user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic_id    BIGINT NOT NULL REFERENCES topics (id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'new'
                CHECK (status IN ('new', 'learning', 'review', 'mastered')),
  confidence  SMALLINT NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 5),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, topic_id)
);

-- The dashboard query orders one user's rows by recency.
CREATE INDEX study_progress_recent_idx
  ON study_progress (user_id, updated_at DESC);

CREATE TABLE bookmarks (
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  lesson_id  UUID NOT NULL REFERENCES lessons (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);
```

The composite primary key on `(user_id, topic_id)` models "one progress row per user per topic" directly. The recent index supports the dashboard query "my latest activity."

Two details in that DDL are worth defending in a review:

- `BIGINT GENERATED ALWAYS AS IDENTITY` beats `serial` because it is SQL-standard, cannot be accidentally written to, and gives you explicit control over sequence caching. `uuid` is used where an id appears in a URL or crosses a service boundary, so clients cannot enumerate the table.
- `CHECK (email = lower(email))` makes the case-insensitive rule real. The application still normalizes input, but a job or a manual fix that writes `Ada@Example.com` fails immediately instead of creating a second account for the same person.

> [!WARNING]
> `ALTER TABLE ... ADD CONSTRAINT ... CHECK (...)` takes an `ACCESS EXCLUSIVE` lock and validates every existing row while holding it. On a large table that is a multi-second write outage. Once that lock is queued, every later query — including plain `SELECT`s — queues behind it, so the incident looks like a total database stall rather than a slow migration. Use `NOT VALID` plus a separate `VALIDATE CONSTRAINT`, as shown in the migration section.

## The same invariant, two databases

The modeling decision is not "SQL or NoSQL". It is "which layer is allowed to be wrong". The same bookmark rule is expressed below in all three stacks so the trade-off is visible.

```sql tab="PostgreSQL" group="invariant" groupTitle="One bookmark per user per lesson, three ways"
-- The pair is the primary key: the rule is a property of the table.
CREATE TABLE bookmarks (
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  lesson_id  UUID NOT NULL REFERENCES lessons (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);

-- Idempotent create: a retry or a double-click cannot produce an error path.
INSERT INTO bookmarks (user_id, lesson_id)
VALUES ($1, $2)
ON CONFLICT (user_id, lesson_id) DO NOTHING;
```

```js tab="MongoDB" group="invariant"
// The rule needs a unique compound index plus a validator; nothing is implicit.
db.createCollection("bookmarks", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["userId", "lessonId", "createdAt"],
      properties: {
        userId: { bsonType: "objectId" },
        lessonId: { bsonType: "string" },
        createdAt: { bsonType: "date" },
      },
    },
  },
  validationLevel: "strict",
  validationAction: "error",
});

// Unique across the compound key, not across either field alone.
db.bookmarks.createIndex({ userId: 1, lessonId: 1 }, { unique: true });
```

```ts tab="Mongoose" group="invariant"
import { Schema, model } from "mongoose";

const BookmarkSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    lessonId: { type: String, required: true },
  },
  { timestamps: true }
);

// unique: true creates the index; it does not validate before the write.
BookmarkSchema.index({ userId: 1, lessonId: 1 }, { unique: true });

export const Bookmark = model("Bookmark", BookmarkSchema);
```

The difference that bites: in PostgreSQL the invariant exists the moment the table exists, and every writer — a script, a second service, a psql session — is subject to it. In MongoDB the invariant exists only after the index is built successfully and the validator is installed, so a deployment that adds the index later can find pre-existing duplicates. `createIndex` with `unique: true` fails on a collection that already contains duplicates; that failure is information, not an obstacle.

## Normalization and when to denormalize

Normalization removes duplicated facts:

1. **1NF** — atomic columns, no repeating groups.
2. **2NF** — no partial dependency on part of a composite key.
3. **3NF** — no transitive dependency from a non-key column to another non-key column.

In practice, normalize the write model first. Denormalize only when a measured read path needs it, and then make the duplicated value derivable or refreshable. Examples that justify denormalization:

- A `lesson_count` on `topics` for a list page, updated by trigger or job.
- A snapshot of `price_at_purchase` on an order line, because the current price may change.
- A materialized view for analytics, refreshed on a schedule.

| Level | Removes | Typical symptom when skipped |
| --- | --- | --- |
| 1NF | Repeating groups and multi-value columns | `tags` stored as a comma string that no index can serve |
| 2NF | Partial dependency on part of a composite key | A topic title copied onto every progress row |
| 3NF | Transitive dependency between non-key columns | `lesson_count` stored next to a `lessons` table that already counts them |
| Denormalized | A join on a hot read path | Correctness risk that needs an owner and a refresh |

Never denormalize just to avoid a join in an interview answer without stating how you will keep the duplicate correct. "It is fine, we will update it in the same transaction" is only true if every writer uses that transaction — so either route every writer through one repository, or use a trigger so the database does it.

## Migrations without a lock

Use a migration tool and treat migrations as code:

- Every schema change is a numbered, reviewable file.
- Expand then contract: add a nullable column, backfill, switch reads, then enforce `NOT NULL` and drop the old column.
- Never edit an applied migration.
- Run migrations before deploying the application version that needs them.
- Keep migrations idempotent where the tool allows it, and always test rollback.
- Know the lock each statement takes before you run it on a table with traffic.

```sql tab="Expand" group="migration" groupTitle="Adding a validated column to a live table"
-- 1. Additive and fast: a nullable column with no default is catalog-only.
ALTER TABLE study_progress ADD COLUMN confidence SMALLINT;

-- 2. Backfill in bounded batches so locks stay short and WAL stays small.
--    Repeat until the UPDATE reports zero rows.
UPDATE study_progress
   SET confidence = 0
 WHERE confidence IS NULL
   AND ctid IN (
     SELECT ctid FROM study_progress
      WHERE confidence IS NULL
      LIMIT 5000
   );
```

```sql tab="Contract" group="migration"
-- 3. Install the rule without scanning under an exclusive lock.
ALTER TABLE study_progress
  ADD CONSTRAINT confidence_range CHECK (confidence BETWEEN 0 AND 5) NOT VALID;

-- 4. Validate under SHARE UPDATE EXCLUSIVE: reads and writes keep running.
ALTER TABLE study_progress VALIDATE CONSTRAINT confidence_range;

-- 5. Prove NOT NULL without a full scan by validating a check first (PG 12+).
ALTER TABLE study_progress
  ADD CONSTRAINT confidence_present CHECK (confidence IS NOT NULL) NOT VALID;
ALTER TABLE study_progress VALIDATE CONSTRAINT confidence_present;
ALTER TABLE study_progress ALTER COLUMN confidence SET NOT NULL;
ALTER TABLE study_progress ALTER COLUMN confidence SET DEFAULT 0;
```

```sql tab="Verify" group="migration"
-- What constraints exist, and which are not yet proven against existing rows?
SELECT conname, contype, convalidated
  FROM pg_constraint
 WHERE conrelid = 'study_progress'::regclass;

-- Which indexes actually serve queries? idx_scan near zero after a deploy
-- window means the index is write cost with no read benefit.
SELECT indexrelname, idx_scan, pg_size_pretty(pg_relation_size(indexrelid)) AS size
  FROM pg_stat_user_indexes
 WHERE relname = 'study_progress';

-- Is anything currently blocked behind a DDL lock?
SELECT pid, wait_event_type, wait_event, left(query, 60) AS query
  FROM pg_stat_activity
 WHERE state <> 'idle';
```

Set `lock_timeout` on the migration session — for example `SET lock_timeout = '3s'` — so a migration that cannot get its lock fails quickly instead of joining a queue that is already blocking users. Retry it during a quieter window rather than letting it sit.

> [!WARNING]
> `CREATE INDEX CONCURRENTLY` cannot run inside a transaction block, can fail leaving an `INVALID` index behind, and takes longer than a normal build. If it fails, drop the invalid index and retry; do not assume the index is usable. Check `pg_index.indisvalid` or `\d` output before declaring the migration done.

## Repository layer: Express and NestJS

Keep SQL in one place per aggregate, and keep the query next to the index that serves it.

```ts tab="Express" group="repository" groupTitle="Progress repository in Express and NestJS"
import { Pool } from "pg";

export const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  // Fail a runaway query before it wedges the pool.
  statement_timeout: 5_000,
});

export async function findProgress(userId: string) {
  const { rows } = await db.query(
    `SELECT t.slug, t.title, p.status, p.confidence, p.updated_at
       FROM study_progress p
       JOIN topics t ON t.id = p.topic_id
      WHERE p.user_id = $1
      ORDER BY p.updated_at DESC
      LIMIT 20`,
    [userId]
  );
  return rows;
}

export async function upsertProgress(
  userId: string,
  topicId: number,
  status: string,
  confidence: number
) {
  // One statement: the composite primary key makes the write idempotent.
  const { rows } = await db.query(
    `INSERT INTO study_progress (user_id, topic_id, status, confidence)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, topic_id) DO UPDATE
        SET status = EXCLUDED.status,
            confidence = EXCLUDED.confidence,
            updated_at = now()
     RETURNING status, confidence, updated_at`,
    [userId, topicId, status, confidence]
  );
  return rows[0];
}
```

```ts tab="NestJS module" group="repository"
// database/database.module.ts
import { Global, Module } from "@nestjs/common";
import { Pool } from "pg";

export const PG_POOL = Symbol("PG_POOL");

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: () =>
        new Pool({
          connectionString: process.env.DATABASE_URL,
          max: 20,
          idleTimeoutMillis: 30_000,
          statement_timeout: 5_000,
        }),
    },
  ],
  exports: [PG_POOL],
})
export class DatabaseModule {}
```

```ts tab="NestJS service" group="repository"
// progress/progress.service.ts
import { Inject, Injectable } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/database.module";

@Injectable()
export class ProgressService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async list(userId: string) {
    const { rows } = await this.db.query(
      `SELECT t.slug, t.title, p.status, p.confidence
         FROM study_progress p
         JOIN topics t ON t.id = p.topic_id
        WHERE p.user_id = $1
        ORDER BY p.updated_at DESC
        LIMIT 20`,
      [userId]
    );
    return rows;
  }
}
```

Always use parameter placeholders (`$1`), never string interpolation. Placeholders prevent SQL injection and let PostgreSQL reuse prepared plans.

For a larger NestJS app, wrap the pool in a `DatabaseModule` that is `@Global()` and exposes small repository services. Keep SQL in repositories, not controllers. If you later introduce a query builder or ORM, the migration is per-repository rather than per-controller.

## Operations

- Set a statement timeout so a runaway query cannot hold a connection forever, and an `idle_in_transaction_session_timeout` so a forgotten transaction cannot block `VACUUM`.
- Monitor connection-pool saturation and slow queries with `pg_stat_statements`.
- Use `timestamptz`, not `timestamp`, for anything that represents an instant.
- Use `numeric` for money, or integer minor units; never `float`.
- Keep transactions short; do not hold a transaction open while calling an external API.
- Run `VACUUM (ANALYZE)` after a large backfill so the planner sees the new distribution.
- Give every denormalized column an owner: a trigger, a job with an alert, or a documented refresh command.
- Store the schema as migrations in the repository and rehearse the rollback on a copy of production.

## Bottlenecks

- **Index count on hot write tables.** Every index adds a heap-to-index write and WAL volume. A table with eight indexes writes nine times per row.
- **Foreign key share locks.** Inserts into child tables lock parent rows with `FOR KEY SHARE`; long transactions that update the same parent row block them.
- **Wide rows and TOAST.** A `jsonb` blob that grows per row makes sequential scans expensive and pushes payloads out of line.
- **Non-HOT updates.** Updating an indexed column forces every index to point at a new row version, which grows bloat and index size.
- **Lock queue behind DDL.** One waiting `ALTER TABLE` blocks everything that arrives after it, so a nine-second migration becomes a nine-second outage for reads too.
- **Duplicate-key retry storms.** A `UNIQUE` violation that the application treats as a retryable error turns one race into a loop of writes.
- **Sequence contention.** A low sequence cache on a high insert rate serializes writers on the sequence page.
- **Long transactions and vacuum.** An open snapshot prevents dead tuples from being removed, and the table grows under a workload that looks read-only.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Surrogate primary key | Stable and compact | Extra column |
| Natural unique key | Meaningful | Can change; needs a rewrite to fix |
| Strong constraints | Correctness for every writer | Migration friction and write cost |
| Denormalized counters | Fast reads | Refresh logic and an owner |
| Normalized model | No duplication | More joins |
| `uuid` keys | Safe in URLs, generated without a round trip | 16 bytes per key, worse index locality than `bigint` |
| `bigint identity` keys | Compact, sequential, good locality | Enumeration if exposed; needs a public id |
| Partial unique index | Expresses "one active row" exactly | Every writer must match the predicate |
| JSONB column | Schema flexibility for irregular payloads | No per-field constraints; easy to misuse as a table |

## Common mistakes

- Modeling the UI instead of the domain: a `tags` string column that no index or constraint can serve.
- Using `serial` out of habit, then discovering the sequence can be written to and overridden.
- Letting the application enforce uniqueness with a `SELECT` before `INSERT`, then losing the race under load.
- Choosing `ON DELETE CASCADE` everywhere, so deleting one user silently removes audit rows a finance team needs.
- Storing money in `float`, or timestamps in `timestamp` without a zone.
- Denormalizing a value with no refresh path and no owner, then discovering the drift months later.
- Adding a `CHECK` constraint directly on a large table and calling it a "quick migration".
- Running `CREATE INDEX CONCURRENTLY` inside a migration transaction wrapper, where it cannot run at all.
- Forgetting `statement_timeout`, so one bad dashboard query takes the whole pool down.
- Adding an index for every column "just in case" and paying for it on every write.
- Exposing the primary key in URLs when the key is a sequential `bigint`.

## Metrics to watch

- Migration wall time, and lock wait time during a deployment window.
- `pg_stat_activity` rows in `wait_event_type = 'Lock'`, and the oldest transaction age.
- `pg_stat_user_indexes.idx_scan` per index: a new index with zero scans after a week is waste.
- `pg_stat_user_tables.n_tup_upd` versus HOT update ratio, as a bloat signal.
- Dead tuple count and table/index size growth week over week.
- Constraint violation rates by SQLSTATE: `23505` unique, `23503` foreign key, `23514` check.
- `pg_stat_statements` top statements by total time, split by application route.
- Pool saturation: waiting clients, average acquire time, and connection errors.
- Duplicate or orphan row counts from the nightly reconciliation job, which should stay at zero.

## Key takeaways

- Model entities, relationships, keys, and invariants before writing SQL.
- Let the database enforce what must never be true, and keep application validation for messages and UX.
- Normalize first; denormalize only for a measured read path with a refresh plan and an owner.
- Every index and every constraint is a write cost; add them for a query or an invariant, not for a feeling.
- Migrations are production traffic: expand, backfill in batches, validate with `NOT VALID`, then contract.
- Use parameterized queries and one connection pool per process.

## Next

Continue with [PostgreSQL indexing and query plans](/topics/indexing) to make these queries fast, then [transactions and isolation](/topics/acid-properties) for multi-row correctness. If you are weighing the document model instead, read [Documents and collections in MongoDB](/topics/what-is-mongodb-and-how-is-it-different-from-sql) for the same decisions from the other side.
