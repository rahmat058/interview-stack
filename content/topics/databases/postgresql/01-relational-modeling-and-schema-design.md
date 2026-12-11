---
title: Relational modeling and schema design in PostgreSQL
summary: Normalize an interview-domain schema, choose keys and constraints, plan migrations, and wire PostgreSQL into Express and NestJS with node-postgres.
difficulty: intermediate
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [postgresql, sql, schema-design, normalization, express, nestjs]
objectives:
  - Translate entities and relationships into tables, keys, and constraints
  - Apply normalization and know when denormalization is justified
  - Write safe migrations and connection-pool setup
  - Query PostgreSQL from Express and NestJS with parameterized SQL
---

## Overview

Relational modeling is the discipline of turning a domain into tables that preserve correctness. PostgreSQL gives you strong tools for that: primary keys, foreign keys, unique and check constraints, transactions, and a mature query planner.

For interviews, the signal is not memorizing normal forms. It is being able to say: "Here are the entities, here are the relationships, here is the key, here is what must never be duplicated, and here is the index that makes the common query fast."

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
```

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

CREATE INDEX study_progress_recent_idx
  ON study_progress (user_id, updated_at DESC);
```

The composite primary key on `(user_id, topic_id)` models "one progress row per user per topic" directly. The recent index supports the dashboard query "my latest activity."

## Normalization and when to denormalize

Normalization removes duplicated facts:

1. **1NF** — atomic columns, no repeating groups.
2. **2NF** — no partial dependency on part of a composite key.
3. **3NF** — no transitive dependency from a non-key column to another non-key column.

In practice, normalize the write model first. Denormalize only when a measured read path needs it, and then make the duplicated value derivable or refreshable. Examples that justify denormalization:

- A `lesson_count` on `topics` for a list page, updated by trigger or job.
- A snapshot of `price_at_purchase` on an order line, because the current price may change.
- A materialized view for analytics, refreshed on a schedule.

Never denormalize just to avoid a join in an interview answer without stating how you will keep the duplicate correct.

## Migrations

Use a migration tool and treat migrations as code:

- Every schema change is a numbered, reviewable file.
- Expand then contract: add a nullable column, backfill, switch reads, then enforce `NOT NULL` and drop the old column.
- Never edit an applied migration.
- Run migrations before deploying the application version that needs them.
- Keep migrations idempotent where the tool allows it, and always test rollback.

A safe column addition:

```sql title="migrations/002_add_confidence.sql"
ALTER TABLE study_progress ADD COLUMN confidence SMALLINT;
UPDATE study_progress SET confidence = 0 WHERE confidence IS NULL;
ALTER TABLE study_progress ALTER COLUMN confidence SET NOT NULL;
ALTER TABLE study_progress ADD CONSTRAINT confidence_range CHECK (confidence BETWEEN 0 AND 5);
```

## Express integration

Use one `Pool` per process. Never create a client per request.

```ts title="express/db.ts"
import { Pool } from "pg";

export const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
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
```

Always use parameter placeholders (`$1`), never string interpolation. Placeholders prevent SQL injection and let PostgreSQL reuse prepared plans.

## NestJS integration

```ts title="nestjs/database/pg.provider.ts"
import { Pool } from "pg";

export const PG_POOL = Symbol("PG_POOL");

export function makePool() {
  return new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 20,
    idleTimeoutMillis: 30_000,
  });
}
```

```ts title="nestjs/progress/progress.service.ts"
import { Inject, Injectable } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/pg.provider";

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

For a larger NestJS app, wrap the pool in a `DatabaseModule` that is `@Global()` and exposes small repository services. Keep SQL in repositories, not controllers.

## Indexes and query patterns

- Index every foreign key that you join or filter on. PostgreSQL does not create these automatically.
- Put the equality predicate columns first and the range/sort column last in a composite index.
- Use `EXPLAIN ANALYZE` to confirm the planner uses the index you intended.
- Avoid `SELECT *` in production queries; fetch only the columns you need.

## Production notes

- Set a statement timeout so a runaway query cannot hold a connection forever.
- Monitor connection-pool saturation and slow queries with `pg_stat_statements`.
- Use `timestamptz`, not `timestamp`, for anything that represents an instant.
- Use `numeric` for money, or integer minor units; never `float`.
- Keep transactions short; do not hold a transaction open while calling an external API.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Surrogate primary key | Stable and compact | Extra column |
| Natural unique key | Meaningful | Can change |
| Strong constraints | Correctness | Migration friction |
| Denormalized counters | Fast reads | Refresh logic |
| Normalized model | No duplication | More joins |

## Key takeaways

- Model entities, relationships, keys, and invariants before writing SQL.
- Let the database enforce what must never be true.
- Normalize first; denormalize only for a measured read path with a refresh plan.
- Use parameterized queries and one connection pool per process.

## Next

Continue with [PostgreSQL indexing and query plans](/topics/indexing) to make these queries fast, then [transactions and isolation](/topics/acid-properties) for multi-row correctness.
