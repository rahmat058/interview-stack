---
title: Configuration and testing
summary: Validate environment configuration, test modules and providers, and shut down a NestJS app cleanly.
difficulty: intermediate
catalogTracks: [backend-system-design]
tags: [nestjs, configuration, testing, lifecycle]
objectives:
  - Validate environment variables at startup with typed access
  - Test providers and controllers with the Nest testing module
  - Handle lifecycle hooks and graceful shutdown
---

## Overview

A NestJS application is only as reliable as its configuration and its tests. Configuration should fail fast at boot, not at the first request that touches a missing secret. Tests should exercise the same dependency graph that production uses, with external systems replaced at the provider boundary.

## Why it matters

Most production incidents in a DI framework come from one of three places:

- a missing or malformed environment variable discovered at runtime
- a test that mocks the wrong layer and therefore proves nothing
- a process that exits without finishing in-flight work or closing connections

Nest provides first-class tools for all three. Using them is mostly a matter of wiring.

## Configuration

```ts title="config/env.validation.ts"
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
    console.error("Invalid environment configuration", result.error.flatten().fieldErrors);
    throw new Error("Invalid environment configuration");
  }

  return result.data;
}
```

```ts title="app.module.ts"
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { validateEnv } from "./config/env.validation.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
    }),
  ],
})
export class AppModule {}
```

```ts title="database.service.ts"
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class DatabaseService {
  constructor(private readonly config: ConfigService) {
    const url = this.config.getOrThrow<string>("DATABASE_URL");
    // createPool(url) — validated at boot, so this cannot be undefined.
  }
}
```

Rules that prevent most configuration bugs:

- Validate once at startup. Do not scatter `process.env` reads through providers.
- Use `getOrThrow` for required values.
- Keep secrets out of source control and logs. Configuration objects should expose what is needed, not dump everything.
- Separate config by concern (database, auth, queue) rather than one giant service.
- Tests should set explicit env values, not depend on the developer's machine.

## Testing providers

The Nest testing module creates a real injector, so constructor injection and scopes are exercised.

```mermaid title="Testing module wiring"
flowchart LR
  Test["Test.createTestingModule"] --> Module["Testing module"]
  Module --> Provider["OrdersService"]
  Module --> Repo["OrdersRepository (mock)"]
  Repo --> Stub["jest.fn() stubs"]
  Provider --> Assert["Assert calls and results"]
```

```ts title="orders.service.spec.ts"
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

This is a unit test at the service boundary. It is fast and focused, and it breaks when the service's contract changes.

## Testing controllers and the HTTP layer

Use `supertest` against a compiled testing module to exercise routing, guards, pipes, and filters together:

```ts title="users.e2e-spec.ts"
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../app.module.js";

describe("POST /users", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rejects an invalid email", async () => {
    await request(app.getHttpServer())
      .post("/users")
      .send({ email: "not-an-email", name: "Ada" })
      .expect(422);
  });
});
```

Prefer integration tests for behavior that depends on the pipeline: guards, validation, serialization, and error shapes. Unit tests do not prove those wires are connected.

## Replacing external systems

| Dependency | Test strategy |
| --- | --- |
| Database | Test container (Postgres/MySQL) for integration; in-memory fake for unit tests |
| Redis | Test container or an in-memory implementation with the same interface |
| HTTP clients | Mock the provider token; assert request/response mapping |
| Queue | In-memory queue or a test broker |
| Clock | Inject a clock provider; never use `Date.now()` directly in business logic |

Override providers at the module boundary, not by monkey-patching imports. The container is the seam.

## Lifecycle and shutdown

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

## Production notes

- Fail the container at boot when configuration is invalid; do not serve traffic with a broken graph.
- Log the resolved non-secret configuration shape once, without values for secrets.
- Run the same e2e suite in CI that you run locally. Temporary databases make this practical.
- Use `app.getHttpServer()` and a random port in tests to avoid conflicts.
- Keep test doubles close to the interface they replace. A mock that accepts anything proves nothing.
- Test error paths and shutdown behavior, not only successful requests.

## Trade-offs

| Decision | Benefit | Cost |
| --- | --- | --- |
| Strong env validation | Fail fast, typed access | More startup wiring |
| Real database in integration tests | Realistic SQL and transactions | Slower, requires containers |
| Mocked providers in unit tests | Fast and isolated | Can drift from real behavior |
| Global config module | Convenient injection | Easy to hide dependencies |

## Common mistakes

- Reading `process.env` directly in providers after startup validation.
- Forgetting to await `app.init()` or `app.close()` in tests, leaking handles.
- Mocking the service under test instead of its dependencies.
- Using an in-memory database for behavior that depends on production-specific SQL.
- Skipping shutdown hooks, so the process hangs or drops connections.
- Treating a passing unit test as proof that guards, pipes, and filters are wired correctly.

## Key takeaways

- Validate configuration once, inject it everywhere, and fail fast.
- The testing module exercises the real DI graph; override providers at the boundary.
- Unit tests cover logic; e2e tests cover the Nest pipeline.
- Shutdown hooks and connection cleanup are part of production correctness.

## Next

You have covered the backend seed path: runtime → event loop → I/O → streams → scaling → Express → NestJS. Revisit the [guided lesson hub](/topics) or practice the [authored questions](/questions).
