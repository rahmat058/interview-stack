# Mocks and seeds

Mocks replace a provider or network edge. Seeds create deterministic local data. Neither replaces a real database query in a repository test.

## Rules

| Rule | Why |
|---|---|
| one fake per provider in `services/<provider>/` | the boundary stays in one place |
| fakes implement the same interface as the real adapter | services do not branch |
| no mock in the production code path | no accidental fake traffic |
| seed data is typed and idempotent | safe to run twice |
| no real secrets or personal data in seeds | safe to commit |
| seed one domain per file | easy to run and delete |
| tests create only the rows they need | tests stay independent |

## Files

| File | Data |
|---|---|
| `db/seeds/users.seed.ts` | demo users and roles |
| `db/seeds/orders.seed.ts` | demo orders and items |
| `services/payments/payments.fake.ts` | payment provider fake |
| `services/mail/mail.fake.ts` | outbound mail fake |
| `services/storage/storage.fake.ts` | uploads fake |
| `test/factories/user.factory.ts` | one user shape |
| `test/factories/order.factory.ts` | one order shape |

## Local flow

```
tests -> factory or fake -> service -> repository (test database)
local db -> seed script -> repository (local database)
```

## Add a mock or seed

1. Define the interface first.
2. Add the fake or seed in the matching provider or seed file.
3. Export it from the folder barrel.
4. Use it from a test or local script, never from production code.
5. Remove a fake when the real provider path is tested end to end.

## Never do

| Wrong | Why |
|---|---|
| mock `fetch` inside every service test | the adapter contract is skipped |
| seed production fixtures from source code | data drift and leaks |
| a fake with `any` | TypeScript stops checking the contract |
| a seed that requires a clean database to rerun | local setup becomes fragile |
