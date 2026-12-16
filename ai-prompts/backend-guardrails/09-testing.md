# Testing

Tests sit next to the module they test. Use `.test.ts` and run them against an isolated database when persistence is involved.

| Layer | File | What to test |
|---|---|---|
| domain | `x.test.ts` | pure rules, one case per branch |
| service | `x.service.test.ts` | success, failure, transaction rollback |
| repository | `x.repository.test.ts` | queries, mappings, constraints |
| controller | `x.controller.test.ts` | status codes, validation, error mapping |
| route | `x.routes.test.ts` | auth, guards, end to end request |
| adapter | `x.adapter.test.ts` | mapping and error handling with a mocked network |
| job | `x.job.test.ts` | idempotency, retry, dead-letter path |

## Rules

| Rule | Why |
|---|---|
| test behaviour, not implementation | refactors stay safe |
| one behaviour per test name | failure says what broke |
| no network in unit tests | deterministic and fast |
| repository tests use a real test database | SQL is not mocked |
| rollback each test transaction | independent tests |
| mock providers at the adapter boundary | services stay unchanged |
| no single snapshot of a whole response | it hides the changed line |
| no shared mutable test data | order independent tests |

## Integration setup

1. Start a disposable database for the test run.
2. Run migrations before tests.
3. Wrap each test in a transaction and roll back.
4. Seed only the rows that test needs.
5. Close pools and connections in teardown.

## Definition of done

| Changed | Test needed |
|---|---|
| only a config constant | no |
| a pure rule or mapper | yes |
| a repository query | yes, against the test database |
| a service with a transaction | yes, success and rollback |
| a route or guard | yes, success and failure |
| a webhook or job | yes, duplicate delivery case |

Commands: `pnpm test`, `pnpm test:integration`, `pnpm lint`, `pnpm build`.
