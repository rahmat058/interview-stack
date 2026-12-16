# Roadmap

The skeleton is in place. Wiring order is bottom to top.

## Build order

| Step | Layer | Deliverable |
|---|---|---|
| 1 | config | validated env and constants |
| 2 | database | migrations and schema |
| 3 | repositories | queries and mappers |
| 4 | domain | entities, value objects, errors |
| 5 | services | rules and transactions |
| 6 | routes and controllers | validation and guards |
| 7 | adapters | third-party integrations |
| 8 | jobs | queues, retries, dead-letter |
| 9 | observability | logs, metrics, traces, alerts |

## Wiring order

1. Config and health endpoint.
2. Migrations and one repository with a real test database.
3. Domain rules and service with unit tests.
4. Routes, guards, validation, and error envelope.
5. One vertical feature end to end.
6. Background jobs and external adapters.
7. Load check, observability, and runbook.

## Deferred

- horizontal scaling and read replicas
- multi-region deployment
- service extraction
- complex event streaming
- admin tooling beyond the required flow

Rule: do not start a deferred item until the vertical path works, is tested, and has a clear metric.
