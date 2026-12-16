# Review checklist

Use this before a merge or before calling a task done.

## Structure

| Check | Fails when |
|---|---|
| layer folder correct | a query lives in a controller |
| barrel present | module has no `index.ts` |
| import direction | a repository imports a service |
| no cross-module repository import | `orders` imports `users.repository` |
| module registry row | new module has no row |
| endpoint registry row | new route has no row |

## Naming

| Check | Fails when |
|---|---|
| file suffix | `OrderService.ts` |
| module folder | PascalCase or singular |
| route path | `/getOrders` instead of `/v1/orders` |
| env usage | `process.env` outside `config/env.ts` |
| migration name | no timestamp prefix |

## Typing and validation

| Check | Fails when |
|---|---|
| no `any` | `any` in a prop, input, or return |
| schema at boundary | handler reads raw body |
| shared types in `types/` | service contract defined in a component |
| domain errors typed | plain string thrown everywhere |

## Data and state

| Check | Fails when |
|---|---|
| transaction boundary | transaction opened in the controller |
| no network in transaction | provider call inside a transaction |
| list queries bounded | no limit or pagination |
| cache has TTL and invalidation | permanent or stale entries |
| jobs idempotent | duplicate delivery double charges |

## Security

| Check | Fails when |
|---|---|
| auth guard on protected route | route relies on client checks |
| role guard on admin route | any signed-in user reaches it |
| input validated | raw params reach a query |
| no secrets in logs | token or password logged |
| CORS restricted | wildcard origin in production |
| rate limit on auth routes | unlimited login attempts |

## API contract

| Check | Fails when |
|---|---|
| one error envelope | different error shapes per route |
| stable error codes | clients parse prose messages |
| status codes correct | `200` on failure or `500` on bad input |
| pagination metadata | response has rows but no next cursor |

## Tests and docs

| Check | Fails when |
|---|---|
| test file exists | module has no `x.test.ts` |
| failure path covered | only the happy path has tests |
| suite green | `pnpm test` fails |
| docs updated | registry, schema, or env doc is stale |
