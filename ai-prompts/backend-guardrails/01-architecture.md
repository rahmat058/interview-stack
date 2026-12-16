# Architecture

## One direction only

```
config -> routes -> controllers -> services -> repositories -> database
                       |
                    domain
                       |
                     jobs
```

A layer may only import from layers on its left. Every layer may import `config`, `types`, and pure `utils`.

| Layer | Owns | Never does |
|---|---|---|
| config | validated env and constants | reads a request |
| routes | paths, middleware chain, guards | business logic |
| controllers | request parsing, response mapping | touches the database |
| services | business rules, transactions, orchestration | reads HTTP objects |
| domain | entities, value objects, pure rules | imports framework code |
| repositories | queries, persistence, mappers | makes business decisions |
| jobs | background work, retries | imports routes or controllers |
| adapters | third-party APIs, email, storage, AI | leaks vendor types into domain |
| middleware | cross cutting request work | holds business rules |
| utils | pure functions | imports the app |

## Request flow

Read path:

```
route -> guard -> validate -> controller -> service -> repository -> database
```

Write path is the same, plus a transaction boundary in the service and an event or job only after commit.

Rules:

1. A controller never calls a repository directly.
2. A route never contains business logic.
3. A service never reads `req` or `res`.
4. An adapter is replaced in one place and services do not change.

## Where does state live

| State | Home | Reason |
|---|---|---|
| request identity | request context | one request owns it |
| business data | database | durable source of truth |
| derived reads | cache | can be rebuilt from the database |
| background work | queue payload plus job row | survives a restart |
| rate limits | shared cache | every instance must see it |
| secrets | env plus secret store | never in source or logs |

Rule: if two processes need the same value, it is not process memory.

## Env

No `.env` file is committed. Create one locally per environment.

| Variable | Used by | Default |
|---|---|---|
| `NODE_ENV` | `config/env.ts` | `development` |
| `PORT` | server entry | `3000` |
| `DATABASE_URL` | database client | none, startup fails |
| `REDIS_URL` | cache and rate limits | empty, cache stays off |
| `JWT_SECRET` | auth guard | none in production |
| `LOG_LEVEL` | logger | `info` |

`config/env.ts` validates values once and exports a typed object. Nothing else reads `process.env`.

## Error handling

| Layer | Job |
|---|---|
| domain | throw a typed error with a stable code |
| service | roll back, attach context, never swallow |
| controller | map the error to an HTTP status and envelope |
| middleware | log once with request id and return the envelope |
| job | retry with backoff, then move to dead-letter |
