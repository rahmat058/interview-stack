---
title: Too many database connections
summary: Pool connections, bound concurrency, and use a proxy so the database sees a stable connection count.
difficulty: intermediate
topic: too-many-db-connections
catalogTracks: [backend-system-design]
tags: [scenario, database, connection-pool, pgbouncer, postgresql, concurrency]
objectives:
  - Recognize connection exhaustion
  - Size pools per instance and per database
  - Add PgBouncer or a managed pooler
  - Prevent slow queries from holding connections
---

## Overview

Every application instance opens connections to the database. When instances scale horizontally, the total connection count can exceed the database limit. Each connection has memory and scheduling cost, so more is not better.

## Symptom

Errors such as `too many clients already` or `remaining connection slots are reserved`. Requests wait in the pool, latency climbs, and the database spends time context-switching instead of executing queries.

## Diagnose first

```mermaid title="Connection path"
flowchart LR
  App1[App instance 1] --> Pool1[Pool 10]
  App2[App instance 2] --> Pool2[Pool 10]
  App3[App instance 3] --> Pool3[Pool 10]
  Pool1 --> Proxy[PgBouncer]
  Pool2 --> Proxy
  Pool3 --> Proxy
  Proxy --> DB[(PostgreSQL max 100)]
```

## Fix

- Set a small pool per instance, for example 10–20, not hundreds.
- Keep total connections below the database limit with headroom.
- Add PgBouncer in transaction pooling mode for many short-lived connections.
- Bound request concurrency so the pool does not queue indefinitely.
- Set pool acquire and statement timeouts.

```ts title="express/db.ts"
export const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 10_000,
});
```

```ini title="pgbouncer.ini"
[databases]
app = host=postgres-primary port=5432 dbname=app

[pgbouncer]
listen_port = 6432
pool_mode = transaction
max_client_conn = 2000
default_pool_size = 50
```

Transaction pooling requires that sessions do not depend on session state such as temporary tables or advisory locks held across transactions.

## Prevention

- Alert on active versus idle connections and pool wait time.
- Monitor the database `max_connections` and per-role limits.
- Keep transactions short; do not call external APIs inside them.
- Cap concurrent requests per instance.
- Test at the maximum instance count, not a single instance.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Small pool | Protects database | Less per-instance concurrency |
| PgBouncer | Many clients, few server connections | Session-state limitations |
| Larger database limit | More concurrency | Memory and scheduling cost |
| Request concurrency cap | Predictable load | Some requests queue |

## Key takeaways

- Total connections scale with instances, not just pool size.
- Keep pools small and bounded.
- Use a pooler for many short connections.
- Slow queries hold connections; fix them too.

## Next

Read [Slow search](/topics/slow-search) for query latency outside the transactional database.
