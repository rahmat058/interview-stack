# Folder structure

Root is `src/`. Every module and shared folder has an `index.ts` barrel.

```
src/
├── config/          validated env, constants
├── domain/          entities, value objects, domain errors
├── modules/         feature folders, routes to tests
├── services/        shared external adapters
├── repositories/    shared repositories used by more than one module
├── routes/          route table, guards, middleware order
├── middleware/      auth, request id, validation, rate limit, error
├── jobs/            workers, schedules, queue contracts
├── db/
│   ├── migrations/  ordered, reversible changes
│   └── seeds/       idempotent local data
├── utils/           pure functions
├── types/           shared types
└── test/            setup, factories, database helpers
```

| Folder | Put here | Do not put here |
|---|---|---|
| `config` | env parsing, constants | secrets or request state |
| `domain` | entities, pure business rules | database or HTTP imports |
| `modules` | one feature slice | shared helpers |
| `services` | third-party adapters | feature rules |
| `repositories` | shared persistence | HTTP code |
| `routes` | route table and guards | handlers |
| `middleware` | cross cutting request work | business rules |
| `jobs` | queues, schedules, workers | routes |
| `db/migrations` | one change per file | seed data |
| `db/seeds` | local demo data | production fixtures |
| `utils` | pure functions | app imports |
| `types` | shared contracts | module private types |
| `test` | setup and factories | product tests |

## Module folder

```
modules/orders/
├── orders.routes.ts
├── orders.controller.ts
├── orders.service.ts
├── orders.repository.ts
├── orders.schema.ts
├── orders.types.ts
├── orders.test.ts
├── index.ts
└── jobs/
    └── orders.export.job.ts
```

A module without persistence drops `repository`. A module without queues drops `jobs/`.

## Hard rules

| Rule | Why |
|---|---|
| one module owns one domain | ownership stays obvious |
| a module never imports another module's repository | cross-module reads go through services |
| shared code moves only after a second use | no speculative abstractions |
| no business logic in `routes/` or `middleware/` | the service is testable alone |
| every folder has `index.ts` | imports stay shallow |
