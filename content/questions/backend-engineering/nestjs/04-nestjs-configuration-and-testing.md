---
lesson: nestjs-configuration-and-testing
---

## How do you validate environment variables in NestJS?

**Difficulty:** intermediate
**Tags:** nestjs, configuration, validation

**Short answer**
Pass a validation function to `ConfigModule.forRoot()` that parses the environment with a schema and throws on invalid values. Inject `ConfigService` and use `getOrThrow` for required keys.

**Detailed answer**
Validating at bootstrap ensures the application never serves traffic with a missing database URL or a weak secret. A Zod, Joi, or class-validator schema can coerce port numbers and enforce minimum secret lengths.

Once validated, providers should read configuration through `ConfigService`, not `process.env`, so tests and modules have a single seam.

**Follow-up questions**
1. Why is `getOrThrow` safer than `get`?
2. How do you keep secrets out of logs?
3. How do tests provide configuration?

**Common mistakes**
- Reading `process.env` directly throughout the codebase.
- Failing at the first request instead of at boot.
- Logging the entire configuration object.

## What is the difference between unit tests and e2e tests in NestJS?

**Difficulty:** beginner
**Tags:** nestjs, testing, e2e

**Short answer**
Unit tests use a small testing module with mocked dependencies and test one provider. E2E tests boot the application and exercise routing, guards, pipes, filters, and real integrations.

**Detailed answer**
The Nest testing module builds a real injector, so unit tests still validate constructor wiring. But they do not prove that a global validation pipe, guard, or exception filter is registered correctly.

E2E tests call the HTTP server (often with `supertest`) and assert status codes and response shapes. Use both: unit tests for logic and edge cases, e2e tests for the pipeline and critical user flows.

**Follow-up questions**
1. Why can a passing unit test hide a missing global pipe?
2. How do you make e2e tests use a temporary database?
3. What should be mocked in an e2e test?

**Common mistakes**
- Calling everything an e2e test when only one provider is mounted.
- Mocking the controller under test.
- Forgetting to initialize or close the testing application.

## Why should you call enableShutdownHooks()?

**Difficulty:** intermediate
**Tags:** nestjs, lifecycle, shutdown

**Short answer**
It lets Nest respond to `SIGTERM` and `SIGINT`, run `onApplicationShutdown`, and close databases, queues, and other resources before the process exits.

**Detailed answer**
Without shutdown hooks, a container stop can terminate the process while in-flight requests and open connections are still active. That produces dropped requests, corrupted jobs, and connection leaks.

Shutdown hooks are only part of the story: stop accepting new requests, drain current work with a timeout, and then close resources. Implement `OnApplicationShutdown` in providers that own pools or consumers.

**Follow-up questions**
1. What is the difference between liveness and readiness?
2. How do you drain in-flight HTTP requests?
3. What happens if a shutdown hook throws?

**Common mistakes**
- Closing the pool before in-flight queries finish.
- Relying only on process exit handlers.
- Treating a living process as a healthy service.

## How do you test code that depends on a database?

**Difficulty:** advanced
**Tags:** nestjs, testing, database

**Short answer**
Use a real temporary database for integration behavior and an in-memory fake at the repository boundary for unit tests. Never point tests at a shared production-like database.

**Detailed answer**
Database engines differ in SQL dialect, transaction behavior, and constraints, so an in-memory substitute cannot validate everything. Testcontainers or a disposable database per CI run gives realistic behavior.

For unit tests, replace the repository provider with a mock and assert the service's decisions. Keep both layers: fast tests for logic, realistic tests for queries and transactions.

**Follow-up questions**
1. Which behaviors cannot be tested with an in-memory database?
2. How do you isolate tests that run in parallel?
3. When is a repository abstraction worth the extra layer?

**Common mistakes**
- Sharing one database across parallel test suites.
- Using production credentials in tests.
- Testing only success paths and ignoring constraints or rollbacks.
