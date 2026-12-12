---
title: Configuration and testing
summary: Validate environment configuration at boot, test modules and providers against a real injector, replace external systems at the provider boundary, and shut a NestJS app down cleanly.
difficulty: intermediate
catalogTracks: [backend-system-design]
tags: [nestjs, configuration, testing, lifecycle, graceful-shutdown, twelve-factor]
objectives:
  - Validate environment variables at startup with typed, injected access
  - Test providers, controllers, and the full pipeline with the Nest testing module
  - Replace external systems without monkey-patching application code
  - Handle lifecycle hooks, readiness, and graceful shutdown
---

## Overview

The production case is a checkout API deployed to Kubernetes with 41 environment variables across three sources: a `ConfigMap` for non-secret values, a `Secret` for credentials, and a handful of defaults in code. A rolling deploy updated the `ConfigMap` and the `Secret` in two separate `kubectl apply` calls, and the canary pod started between them.

Nothing validated `JWT_SECRET` at boot. The pod passed its liveness probe, joined the service, and signed tokens with the string `undefined` for forty minutes. About 12% of sessions — whichever ones landed on that pod — returned `401` on the next request, and the dashboards showed a strange sawtooth that looked like a load balancer problem. The rollback was fast; the diagnosis was not, because nothing in the logs said "configuration invalid".

The second failure was in the test suite. Nine hundred unit tests passed, and the release still shipped a route where the role guard was not applied. The e2e test for that route had constructed its own app and called `app.useGlobalPipes(...)` but never registered the global guard provider, so the test's wiring differed from production's wiring in exactly the dimension that mattered.

Both failures share a cause: configuration and test wiring were treated as ambient conditions instead of as code that must be validated. Nest provides first-class tools for both. Using them is mostly a matter of wiring.

## What configuration and testing give you — and what they do not

| Tool | What it does |
| --- | --- |
| `ConfigModule.forRoot` | Loads `.env`, merges with `process.env`, and exposes values through `ConfigService` |
| `validate` hook | Receives the merged config and can throw, aborting bootstrap |
| `isGlobal: true` | Makes `ConfigService` injectable without importing the module everywhere |
| `cache: true` | Reads the validated object once instead of re-reading the environment |
| `registerAs` namespace | Groups related keys behind one typed token |
| `getOrThrow` | Fails loudly instead of returning `undefined` for a required key |
| `Test.createTestingModule` | Builds a real injector for a subset of modules or a full app |
| `overrideProvider` / `useValue` | Replaces any token, including `APP_*` globals |
| `createNestApplication` + `init` | Boots the real HTTP adapter, routing, and exception layer |
| `supertest` against `getHttpServer()` | Exercises guards, pipes, interceptors, and filters end to end |
| `app.close()` | Runs shutdown hooks and releases handles between tests |
| `onApplicationShutdown` | Closes pools, consumers, and agents when the platform sends `SIGTERM` |

| What it does not do | What you do instead |
| --- | --- |
| Know which variables are required | Declare a schema and make the schema the single source of truth |
| Validate values used directly from `process.env` | Read them through the validated config object |
| Redact secrets from logs | Log the shape of the configuration, never the values |
| Keep environments identical | Diff the key sets in CI and fail when a required key is missing |
| Guarantee your tests use production wiring | Boot the real `AppModule` in e2e tests instead of hand-wiring a second app |
| Prove a global guard is registered | An e2e test that asserts the `403`, not a unit test on the guard class |
| Replace a container with an in-memory fake faithfully | Test containers for SQL and transaction behaviour |
| Make shutdown safe by itself | `enableShutdownHooks`, a drain window, and connection cleanup |
| Make a slow suite fast | Fewer full-app boots, shared modules, and parallelism where it is safe |
| Distinguish liveness from readiness | Two endpoints with different semantics |

> [!INFO]
> `ConfigService` reads the object returned by your `validate` function. A Zod object schema **strips** unknown keys by default, so a variable that is not in the schema disappears from `ConfigService` even though it is present in `process.env`. If a provider reads `process.env.X` directly after startup validation, it bypasses the gate entirely — which is how one missing secret reaches production while the schema says everything is checked.

## How configuration works

```mermaid title="Startup gates before a pod receives traffic"
flowchart TD
  Env[Platform environment and secrets] --> Merge[ConfigModule merges dotenv with process env]
  Merge --> Validate{Schema validation}
  Validate -->|invalid| Fail[Throw during bootstrap and exit non zero]
  Validate -->|valid| Cache[Validated object cached for ConfigService]
  Cache --> Graph[Providers constructed with typed config]
  Graph --> Ready[Readiness probe passes]
  Fail --> NoTraffic[Pod never becomes ready]
```

The order is the important part: validation runs before any provider is constructed, so a failed schema means no database pool, no consumers, and no traffic. The container restarts, the rollout stops, and the error names the missing key — instead of a pod that runs but lies.

```ts title="config/env.validation.ts" tab="Zod schema" group="config" groupTitle="Two ways to expose typed configuration"
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  REDIS_URL: z.string().url().optional(),
});

export type AppConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppConfig {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    // Name the failing keys; never print the values.
    console.error("Invalid environment configuration", result.error.flatten().fieldErrors);
    throw new Error("Invalid environment configuration");
  }

  return result.data;
}
```

```ts title="config/database.config.ts" tab="Namespaced config" group="config"
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType, registerAs } from "@nestjs/config";
import { createPool } from "../database/pool.js";

export const databaseConfig = registerAs("database", () => ({
  url: process.env.DATABASE_URL as string,
  poolSize: Number(process.env.DATABASE_POOL_SIZE ?? 10),
}));

@Injectable()
export class DatabaseService {
  constructor(
    // The namespace key is the injection token; the type is inferred from
    // the factory, so a renamed field is a compile error at every call site.
    @Inject(databaseConfig.KEY)
    private readonly config: ConfigType<typeof databaseConfig>
  ) {}

  // url and poolSize are typed strings and numbers, not string | undefined.
  connect() {
    // One pool per process: poolSize is the ceiling PostgreSQL counts against
    // max_connections when this app scales to nine replicas.
    return createPool(this.config.url, { max: this.config.poolSize });
  }
}
```

```ts title="app.module.ts"
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { validateEnv } from "./config/env.validation.js";
import { databaseConfig } from "./config/database.config.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
      load: [databaseConfig],
    }),
  ],
})
export class AppModule {}
```

Without a namespace, the same dependency reads named keys from `ConfigService` — fine for one or two values, harder to keep typed as the surface grows:

```ts title="database.service.ts"
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class DatabaseService {
  constructor(private readonly config: ConfigService) {
    // getOrThrow fails fast in a unit test that forgot to set the variable,
    // instead of handing an undefined URL to the driver.
    const url = this.config.getOrThrow<string>("DATABASE_URL");
    // createPool(url) — validated at boot, so this cannot be undefined.
  }
}
```

Rules that prevent most configuration bugs:

- Validate once at startup. Do not scatter `process.env` reads through providers.
- Use `getOrThrow` for required values, and a namespace token when a group of keys travels together.
- Keep the schema and the namespace factories over the same key set, or the schema becomes a partial gate.
- Keep secrets out of source control and logs. Configuration objects should expose what is needed, not dump everything.
- Separate config by concern (database, auth, queue) rather than one giant service.
- Default only values that are safe to default. A port is fine; a signing key is not.
- Tests should set explicit env values, not depend on the developer's machine.

> [!WARNING]
> A `validate` function that returns the parsed object controls what `ConfigService` can see. Adding `STRIPE_KEY` to the environment but not to the schema produces a service that reads `undefined` while the deploy looks healthy — the same class of failure as the `JWT_SECRET` incident, just quieter. Treat a schema change as part of the change that introduces the variable.

## How the testing module works

`Test.createTestingModule` compiles a real injector. It is not a mocking framework: it builds the same provider graph that `NestFactory.create` builds, with `overrideProvider` and `useValue` available as substitution points. That is why constructor injection, scopes, and module visibility are all exercised by tests that use it.

```mermaid title="Testing module wiring"
flowchart LR
  Test[Test.createTestingModule] --> Module[Testing module]
  Module --> Provider[OrdersService]
  Module --> Repo[OrdersRepository as mock]
  Repo --> Stub[jest.fn stubs]
  Provider --> Assert[Assert calls and results]
```

Three levels are worth distinguishing:

| Level | What it boots | What it proves |
| --- | --- | --- |
| Pure unit test | A class constructed by hand | The algorithm, nothing else |
| Module test | `Test.createTestingModule` with explicit providers | Injection, scopes, and provider interaction |
| e2e test | The real `AppModule` over HTTP | Routing, guards, pipes, interceptors, filters, serialization |

Most "it worked in tests" incidents come from stopping at level two and assuming level three.

```ts title="orders.service.spec.ts" tab="Unit" group="tests" groupTitle="Unit test and e2e test of the same endpoint"
import { Test } from "@nestjs/testing";
import { OrdersService } from "./orders.service.js";
import { OrdersRepository } from "./orders.repository.js";

describe("OrdersService", () => {
  let service: OrdersService;
  const repository = {
    insert: jest.fn(),
    findById: jest.fn(),
  };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: OrdersRepository, useValue: repository },
      ],
    }).compile();

    service = moduleRef.get(OrdersService);
  });

  it("persists a valid order", async () => {
    repository.insert.mockResolvedValue({ id: "o1" });

    await expect(service.placeOrder({ total: 100 })).resolves.toEqual({ id: "o1" });
    expect(repository.insert).toHaveBeenCalledWith({ total: 100 });
  });
});
```

```ts title="users.e2e-spec.ts" tab="e2e" group="tests"
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../app.module.js";

describe("POST /users", () => {
  let app: INestApplication;

  beforeAll(async () => {
    // The real module, so the APP_PIPE, APP_GUARD and APP_FILTER providers
    // under test are exactly the ones production uses. No manual wiring here:
    // duplicating it in the test is how the missing guard stayed invisible.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    // Releases the HTTP server, timers, and every provider's shutdown hook.
    await app.close();
  });

  it("rejects an invalid email", async () => {
    await request(app.getHttpServer())
      .post("/users")
      .send({ email: "not-an-email", name: "Ada" })
      .expect(422);
  });

  it("rejects unknown fields", async () => {
    await request(app.getHttpServer())
      .post("/users")
      .send({ email: "ada@example.com", name: "Ada", isAdmin: true })
      .expect(422); // forbidNonWhitelisted, not silent stripping
  });
});
```

This is a unit test at the service boundary. It is fast and focused, and it breaks when the service's contract changes.

Use `supertest` against a compiled testing module to exercise routing, guards, pipes, and filters together. Prefer integration tests for behavior that depends on the pipeline: guards, validation, serialization, and error shapes. Unit tests do not prove those wires are connected.

Note the status code: `ValidationPipe` returns `400` by default, and the `422` asserted above comes from `errorHttpStatusCode: 422` on the `APP_PIPE` provider. Pick one code for validation failures and enforce it in one place, or half your clients will handle one and ignore the other.

## Replacing external systems

| Dependency | Test strategy |
| --- | --- |
| Database | Test container (Postgres/MySQL) for integration; in-memory fake for unit tests |
| Redis | Test container or an in-memory implementation with the same interface |
| HTTP clients | Mock the provider token; assert request/response mapping |
| Queue | In-memory queue or a test broker |
| Clock | Inject a clock provider; never use `Date.now()` directly in business logic |

Override providers at the module boundary, not by monkey-patching imports. The container is the seam.

```ts title="orders.service.spec.ts" tab="Provider override" group="doubles" groupTitle="Two ways to replace a dependency"
import { Test } from "@nestjs/testing";
import { OrdersService } from "./orders.service.js";
import { OrdersRepository } from "./orders.repository.js";

// The override replaces the token, so the real class never runs and the test
// asserts the interaction instead of the SQL.
const moduleRef = await Test.createTestingModule({
  providers: [
    OrdersService,
    {
      provide: OrdersRepository,
      useValue: { insert: jest.fn().mockResolvedValue({ id: "o1" }) },
    },
  ],
}).compile();
```

```ts title="orders.repository.fake.ts" tab="Hand-written fake" group="doubles"
import type { Order, OrdersRepository } from "./orders.repository.js";

// A fake implements the same contract with real behaviour, so tests cover
// idempotency and lookups instead of asserting a call was made.
export class InMemoryOrdersRepository implements OrdersRepository {
  private readonly rows = new Map<string, Order>();

  async insert(order: Order): Promise<Order> {
    this.rows.set(order.id, order);
    return order;
  }

  async findById(id: string): Promise<Order | undefined> {
    return this.rows.get(id);
  }
}
```

Use a mock when you want to assert an interaction, a fake when you want the test to behave. For anything that depends on real SQL semantics — transactions, isolation levels, `ON CONFLICT` — neither is enough; use a test container and run the real driver. The [ACID and isolation levels lesson](/topics/acid-properties) covers what a fake cannot reproduce.

## Lifecycle and shutdown

Kubernetes sends `SIGTERM` and then waits a grace period. The sequence that avoids dropped requests is: stop accepting new connections, finish in-flight requests, close downstream resources, exit.

```ts title="database.service.ts"
import { Injectable, OnApplicationShutdown } from "@nestjs/common";

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  async onApplicationShutdown() {
    await this.pool.end();
  }
}
```

```ts title="main.ts"
const app = await NestFactory.create(AppModule);
app.enableShutdownHooks();
await app.listen(3000);
```

- `enableShutdownHooks()` responds to `SIGTERM` and `SIGINT`.
- Close database pools, queue consumers, and HTTP agents before exit.
- Stop accepting new requests first, then drain in-flight work with a timeout.
- A health endpoint should distinguish "process alive" from "dependencies reachable."

The readiness half matters as much as the shutdown half: a pod that reports ready while its pool is still connecting receives traffic it cannot serve.

```ts title="health.controller.ts"
import { Controller, Get, Inject, ServiceUnavailableException } from "@nestjs/common";
import type { Pool } from "pg";

@Controller("health")
export class HealthController {
  constructor(@Inject("DATABASE_CONNECTION") private readonly pool: Pool) {}

  // Liveness: is the process up? Never checks dependencies, or a database
  // blip would restart every pod at once.
  @Get("live")
  live() {
    return { status: "ok" };
  }

  // Readiness: can this pod serve traffic? Failing removes it from the load
  // balancer without killing it.
  @Get("ready")
  async ready() {
    try {
      await this.pool.query("SELECT 1");
    } catch {
      throw new ServiceUnavailableException("database_unreachable");
    }
    return { status: "ready" };
  }
}
```

> [!WARNING]
> `app.enableShutdownHooks()` does not extend the platform's grace period. If the grace period is 30 seconds and a request is still running at 30 seconds, the process is `SIGKILL`ed and the response is lost. Set the drain timeout below the grace period, and set the upstream proxy's read timeout below that — the ordering in the [Nginx lesson](/topics/nginx-in-production) is the other half of the same budget.

## Production notes

- Fail the container at boot when configuration is invalid; do not serve traffic with a broken graph.
- Log the resolved non-secret configuration shape once, without values for secrets.
- Diff configuration keys per environment in CI and fail the pipeline when a required key is missing from a target environment.
- Keep one schema and one `.env.example`; both are documentation that can be checked.
- Run the same e2e suite in CI that you run locally. Temporary databases make this practical.
- Boot the real `AppModule` in at least one e2e test per feature module, so the `APP_*` providers are covered.
- Use `app.getHttpServer()` and a random port in tests to avoid conflicts.
- Keep test doubles close to the interface they replace. A mock that accepts anything proves nothing.
- Test error paths and shutdown behavior, not only successful requests.
- Call `app.close()` in every suite; a leaked app keeps timers and open handles alive and turns Jest into a hanging process.
- Make the readiness check the gate for migrations or cache warm-up, not the liveness check.
- Keep secrets out of snapshots and failure output. A jest snapshot of a config object is a leaked secret in git.

## Bottlenecks

- **Full-app boots in e2e tests.** Each `Test.createTestingModule({ imports: [AppModule] })` rebuilds the graph, including async factories. Ten suites that each boot the app add minutes; share one app per file and close it once.
- **Suite parallelism against one database.** Jest workers multiplied by pool size exceeds `max_connections` quickly. The symptom is intermittent `too many clients already` and flaky tests that pass in isolation.
- **Config fan-out.** Every module reading `process.env` directly makes configuration untestable and hides coupling; the cost shows up as tests that need a specific shell environment.
- **Slow async factories at boot.** A remote secret fetch or a migration check inside a factory delays readiness on every pod, on every scale-up.
- **Shutdown duration.** Draining connections sequentially with no timeout turns a deploy into a rolling timeout; a stuck consumer blocks the exit until the grace period kills it.
- **Test setup per test case.** Rebuilding mocks in `beforeEach` for a large module turns a 40 ms test into a 400 ms test, which is the difference between a two-minute and a twenty-minute pipeline.
- **Snapshot churn.** Large response snapshots make every formatting change a test failure, so the suite gets updated reflexively and stops being read.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Strong env validation | Fail fast, typed access | More startup wiring, one more file per concern |
| Zod schema at the boundary | One gate, clear error messages | Unknown keys are stripped unless declared |
| Namespaced config | Typed groups, discoverable keys | More indirection than `config.get("X")` |
| Real database in integration tests | Realistic SQL and transactions | Slower, requires containers |
| Mocked providers in unit tests | Fast and isolated | Can drift from real behavior |
| Booting `AppModule` in e2e | Covers the real pipeline wiring | Slow boot, needs every dependency configured |
| Global config module | Convenient injection | Easy to hide dependencies |
| Readiness probe that checks dependencies | Traffic only reaches working pods | One dependency blip removes capacity from the pool |
| Liveness probe that checks nothing | No restart storms | A wedged process stays "alive" until readiness notices |

## Common mistakes

- Reading `process.env` directly in providers after startup validation.
- Adding a variable to the environment but not to the schema, then reading it through `ConfigService`.
- Defaulting a secret to an empty string so the app boots with a broken signer.
- Forgetting to await `app.init()` or `app.close()` in tests, leaking handles.
- Re-wiring pipes, guards, or filters by hand in an e2e test, so the test proves a graph production does not use.
- Mocking the service under test instead of its dependencies.
- Using an in-memory database for behavior that depends on production-specific SQL.
- Asserting the default `400` in one test and `422` in another, so the contract is whatever the last PR did.
- Skipping shutdown hooks, so the process hangs or drops connections.
- Treating a passing unit test as proof that guards, pipes, and filters are wired correctly.
- Checking dependencies in the liveness probe and restarting every pod during a database failover.
- Committing a snapshot that contains a token, a connection string, or a customer record.

## Metrics to watch

- **Boot validation failures per deploy**, which should be zero in production and common in CI.
- **Time from container start to ready**, per release, including async factory time.
- **`401` and `403` ratio by pod, immediately after a rollout.** The Overview incident appeared as one pod with a `401` rate an order of magnitude above its peers; that per-pod split is the diagnostic.
- **Configuration key drift** between environments, counted in CI, not discovered in production.
- **Test suite wall time** and the slowest ten tests, reviewed when the number grows rather than after it hurts.
- **Flake rate**, tests that fail and pass without a code change, per week.
- **e2e route coverage**: which routes have an HTTP-level test that asserts the pipeline, versus only a service-level test.
- **Shutdown duration** and the count of requests dropped during rollout.
- **Open handles after the suite** — a non-zero exit or a Jest warning means something was not closed.

## Key takeaways

- Validate configuration once, inject it everywhere, and fail fast; a schema that strips keys is only a partial gate.
- `getOrThrow` and namespace tokens turn missing configuration into a compile-time or boot-time error instead of a runtime surprise.
- The testing module exercises the real DI graph; override providers at the boundary.
- Unit tests cover logic; e2e tests cover the Nest pipeline. Boot the real `AppModule` to prove global providers are registered.
- Use mocks for interactions, fakes for behaviour, and test containers for SQL semantics.
- Readiness and shutdown are one contract: stop accepting traffic, drain, close resources, exit — with every timeout below the one above it.

## Next

You have covered the backend seed path: runtime → event loop → I/O → streams → scaling → Express → NestJS. Put the production side together with [Nginx in production](/topics/nginx-in-production) for the edge that fronts this app, then revisit the [guided lesson hub](/topics) or practice the [authored questions](/questions).
