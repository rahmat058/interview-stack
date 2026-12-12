---
title: Modules, controllers, and providers
summary: The three building blocks of a NestJS application, how the module graph is assembled at boot, and what the boundaries look like when a flat Express app becomes a service with nine feature modules.
difficulty: beginner
catalogTracks: [backend-system-design]
tags: [nestjs, modules, controllers, providers, dependency-injection, project-structure]
objectives:
  - Explain what each of the three core NestJS building blocks does
  - Trace the boot sequence from NestFactory.create to a mounted route
  - Register, export, and share providers without leaking module internals
  - Recognize the failure modes that appear when a module graph grows
---

## Overview

The production case for this lesson is a checkout API at `api.shop.example.com`. It started as one `server.js` with forty `app.get` and `app.post` calls, a shared `services/index.js`, and a `require` cycle between orders and inventory that took the process down during a deploy: `orders.js` imported `inventory.js`, which imported `orders.js` back, so one of the two exports was `undefined` at evaluation time and the first request after boot returned a 500.

Eighteen months later the same service handles about 1,200 requests per second at peak, has 55 routes, nine feature modules, and two teams committing to it on the same day. Nothing about the business logic changed. What changed is that the application now has explicit boundaries with names:

- **Modules** declare a boundary and wire dependencies.
- **Controllers** declare HTTP routes and translate request data.
- **Providers** (usually services) hold the application logic and are constructed by the dependency-injection container.

A root module boots the application. Feature modules group related controllers and providers. The framework handles instantiation, routing, and request plumbing, and — the part that matters under load — it fails at boot when the graph is wrong instead of at the first request.

## What the three building blocks do — and what they do not do

Each building block has a narrow job. Most structural mistakes come from asking one of them to do another one's job.

| Building block | What it does |
| --- | --- |
| Module | Declares the compilation unit: which controllers mount, which providers are constructible, what is public |
| Module `imports` | Makes another module's **exported** providers injectable here |
| Module `exports` | Publishes a provider as part of this module's public surface |
| `@Global()` module | Makes its exports injectable everywhere without an import |
| Dynamic module | `forRoot` / `register` returns a module configured with runtime options |
| Controller | Maps a method to a path and verb, binds `@Param`, `@Query`, `@Body`, `@Headers` |
| Controller return value | Serialized to JSON by default, or passed through an interceptor |
| Provider | Anything the injector can construct: service, repository, factory result, strategy |
| Provider token | The lookup key: a class reference, a string, or a symbol |
| Provider lifecycle | `onModuleInit`, `onApplicationBootstrap`, `onApplicationShutdown` hooks |

| What it does not do | Where the responsibility actually lives |
| --- | --- |
| Enforce that controllers stay thin | Code review, lint rules, and the service boundary |
| Prevent a circular import | Your module design; `forwardRef` only postpones the question |
| Make a forgotten provider injectable | Nothing — boot throws `Nest can't resolve dependencies` |
| Scope a provider to one request automatically | An explicit `Scope.REQUEST`, with a real cost |
| Validate a DTO because you declared a class | A `ValidationPipe` must be registered |
| Hide a `passwordHash` field from the response | A serializer interceptor or an explicit response DTO |
| Manage a transaction across two services | The service or repository that owns the unit of work |
| Isolate tenants | Tenant-aware design; a singleton is shared by everyone |
| Pool your database connections correctly | One provider per pool, exported; not one pool per module |
| Give you routes for free when you import a module | Routes mount from the whole graph; `imports` only affects DI |

> [!INFO]
> `imports` is a dependency-injection concern, not a routing concern. Every module reachable from the root module has its controllers mounted, whether or not anyone imports it for its exports. If a route is missing, the module is not in the graph; if injection fails, the export or import is missing.

## How the module graph is assembled

Nest does not interpret your classes at runtime so much as read the metadata the decorators left behind. `@Module()` stores its options on the class, and TypeScript's emitted design metadata gives the injector the constructor parameter types. Bootstrap then runs a fixed sequence.

```mermaid title="What Nest does between NestFactory.create and listen"
flowchart TD
  Boot[NestFactory.create AppModule] --> Scan[DependenciesScanner walks imports from root]
  Scan --> Meta[Read module metadata and constructor parameter types]
  Meta --> Graph[Build the provider token graph]
  Graph --> Init[InstanceLoader constructs providers in dependency order]
  Init --> Routes[RoutesResolver maps controller methods to paths]
  Routes --> Listen[app.listen binds the port]
  Scan --> Missing[Missing token or unresolved cycle]
  Missing --> Crash[Bootstrap throws before any traffic]
```

```mermaid title="A small feature module graph"
flowchart TD
  APP[AppModule] --> CATS[CatsModule]
  APP --> CONFIG[ConfigModule]
  APP --> CORE[CoreModule with global providers]
  CATS --> CC[CatsController]
  CATS --> CS[CatsService]
  CS --> CR[CatsRepository]
  CR --> DB[(Database pool)]
  CORE -. exports .-> APP
  CATS -. exports CatsService .-> OTHER[OtherModule that imports CatsModule]
```

The graph is resolved by token, and visibility follows three rules:

1. A provider is visible inside its own module.
2. It is visible in another module only if the owning module `exports` it and the consumer `imports` that module.
3. It is visible everywhere if the owning module is decorated `@Global()`.

Nothing flows downward. A parent module cannot see a child module's providers unless the child exports them, and a child cannot see the parent's providers at all. That one-way visibility is what makes a module a boundary rather than a folder.

> [!WARNING]
> Registering the same provider in two modules creates two instances, not one shared instance. Two `DatabaseModule` imports that each declare a `useFactory` pool will each open a pool, which is how a service ends up with 9 processes × 2 pools × 10 connections against a PostgreSQL `max_connections` of 100. Declare the pool once, export it, and import that module.

## A complete feature

The canonical shape: a service that owns the logic, a controller that owns the transport, and a module that owns the wiring.

```ts title="cats/cats.service.ts"
import { Injectable, NotFoundException } from "@nestjs/common";

export interface Cat {
  id: number;
  name: string;
  age: number;
}

@Injectable()
export class CatsService {
  private readonly cats: Cat[] = [];
  private nextId = 1;

  findAll(): Cat[] {
    return this.cats;
  }

  findOne(id: number): Cat {
    const cat = this.cats.find((item) => item.id === id);
    if (!cat) throw new NotFoundException(`Cat ${id} not found`);
    return cat;
  }

  create(name: string, age: number): Cat {
    const cat = { id: this.nextId++, name, age };
    this.cats.push(cat);
    return cat;
  }
}
```

```ts title="cats/cats.controller.ts"
import { Body, Controller, Get, Param, ParseIntPipe, Post } from "@nestjs/common";
import { CatsService } from "./cats.service.js";

@Controller("cats")
export class CatsController {
  constructor(private readonly catsService: CatsService) {}

  @Get()
  findAll() {
    return this.catsService.findAll();
  }

  @Get(":id")
  findOne(@Param("id", ParseIntPipe) id: number) {
    return this.catsService.findOne(id);
  }

  @Post()
  create(@Body() body: { name: string; age: number }) {
    return this.catsService.create(body.name, body.age);
  }
}
```

```ts title="cats/cats.module.ts"
import { Module } from "@nestjs/common";
import { CatsController } from "./cats.controller.js";
import { CatsService } from "./cats.service.js";

@Module({
  controllers: [CatsController],
  providers: [CatsService],
  exports: [CatsService],
})
export class CatsModule {}
```

```ts title="app.module.ts"
import { Module } from "@nestjs/common";
import { CatsModule } from "./cats/cats.module.js";

@Module({
  imports: [CatsModule],
})
export class AppModule {}
```

```ts title="main.ts"
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

void bootstrap();
```

The same boundary, expressed in both frameworks, shows what the container buys you:

```ts title="Express: orders.routes.ts" tab="Express" group="composition" groupTitle="One module boundary in Express and NestJS"
import { Router } from "express";
import type { OrdersService } from "./orders.service.js";

// The boundary is a convention: a router factory that receives its dependency.
// Nothing stops another file from importing OrdersService and calling `new`.
export function createOrdersRouter(orders: OrdersService): Router {
  const router = Router();

  router.get("/", async (_request, response) => {
    response.json(await orders.list());
  });

  router.post("/", async (request, response, next) => {
    try {
      response.status(201).json(await orders.place(request.body));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
```

```ts title="orders/orders.module.ts" tab="NestJS" group="composition"
import { Module } from "@nestjs/common";
import { InventoryModule } from "../inventory/inventory.module.js";
import { OrdersController } from "./orders.controller.js";
import { OrdersService } from "./orders.service.js";

@Module({
  // Only InventoryModule's exports are injectable inside OrdersModule.
  imports: [InventoryModule],
  controllers: [OrdersController],
  providers: [OrdersService],
  // Public surface: the only thing other modules may inject.
  exports: [OrdersService],
})
export class OrdersModule {}
```

In Express the boundary holds because everyone agrees to it. In Nest it holds because the injector enforces it: `OrdersService` cannot reach a non-exported provider of `InventoryModule` even if it imports the file.

## Providers are not just services

A provider is anything the injector can create and inject: a service, a repository, a factory result, a configuration object, or a strategy. The `@Injectable()` decorator marks a class as a candidate for injection. Custom provider syntax lets you choose how it is created, and the token is the key the container looks up.

```ts title="database/database.module.ts" tab="Class provider" group="wiring" groupTitle="The three provider forms you wire most often"
import { Module } from "@nestjs/common";
import { UsersRepository } from "./users.repository.js";

@Module({
  // Shorthand for { provide: UsersRepository, useClass: UsersRepository }.
  providers: [UsersRepository],
  exports: [UsersRepository],
})
export class DatabaseModule {}
```

```ts title="database/database.module.ts" tab="Factory provider" group="wiring"
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createPool } from "./pool.js";

@Module({
  providers: [
    {
      // A string token: the class, if any, is an implementation detail.
      provide: "DATABASE_CONNECTION",
      useFactory: async (config: ConfigService) =>
        createPool(config.getOrThrow("DATABASE_URL")),
      inject: [ConfigService],
    },
  ],
  exports: ["DATABASE_CONNECTION"],
})
export class DatabaseModule {}
```

```ts title="core/clock.provider.ts" tab="Value provider" group="wiring"
export const CLOCK = Symbol("CLOCK");

// A ready-made object. Tests can substitute a frozen clock without touching
// any business logic that injects CLOCK.
export const clockProvider = {
  provide: CLOCK,
  useValue: { now: () => new Date() },
};
```

A factory provider is awaited during bootstrap, so a failed database connection or a missing secret surfaces as a failed start rather than a 500 on the first request. That is the property worth designing for: **the graph is either valid or the process does not serve traffic.**

## The request lifecycle inside a module

Once the graph exists, a request moves through a fixed sequence for the matched controller method:

1. Nest receives the HTTP request on the underlying adapter.
2. Global and module middleware run. They see the raw request and have no handler context.
3. The router selects the controller method by path and verb.
4. Guards run and may reject the request before any parsing.
5. Interceptors run before the handler.
6. Pipes validate and transform the arguments the handler will receive.
7. The handler runs, calls providers, and returns a value.
8. Interceptors transform the returned value.
9. Exception filters shape anything that threw; otherwise Nest serializes the value as JSON.

Steps 4–8 are the subject of the [guards, pipes, interceptors, and filters](/topics/nestjs-guards-pipes-interceptors-filters) lesson. The structural point here is that every one of those extension points is declared at module, controller, or route scope, so the module is also the unit of cross-cutting policy.

Controllers should stay thin. A controller that formats responses, queries the database, and sends emails is a controller that cannot be reused or tested easily.

## Production notes

- Organize by feature, not by technical type. `users/`, `orders/`, and `billing/` age better than a global `controllers/` folder; the module boundary and the folder boundary should be the same line.
- One module per bounded context, not per entity. `OrdersModule` owning its repository, service, and controller is a unit you can move; a `RepositoriesModule` that owns fourteen unrelated repositories is a drawer.
- Export only what other modules genuinely need. Everything exported becomes part of the public surface you are promising not to rename.
- Keep `AppModule` small. It should import feature modules and register global infrastructure; business wiring belongs one level down.
- Prefer constructor injection over property injection; dependencies become explicit and testable.
- Use `@Global()` sparingly, and only for things with no meaningful boundary: config, logging, the clock. A global module hides a dependency that a new engineer cannot see in the file.
- Put global pipes, filters, and interceptors in one `CoreModule` using `APP_PIPE`, `APP_FILTER`, and `APP_INTERCEPTOR` providers so they are constructed by the container and are testable.
- Declare a shared resource exactly once. The pool, the Redis client, and the HTTP agent are singletons in the process; make that explicit with one exporting module.
- For configurable cross-cutting dependencies use a dynamic module (`JwtModule.registerAsync(...)`) rather than reading `process.env` inside the module body.
- Keep the module diagram in the repo. Ten modules is still readable; forty without a diagram is archaeology.

## Bottlenecks

- **Boot time.** The scanner walks every module, then the instance loader awaits async factories in dependency order. A graph with four remote secret lookups can add seconds to every rollout and to every autoscaling event. Recognize it by timing `NestFactory.create` separately from `listen`.
- **Connection multiplication.** A pool declared in more than one module multiplies connections by process count. `pg_stat_activity` showing 2–3× the expected connection count is the signal, and the ceiling is PostgreSQL's `max_connections`, not yours.
- **Request-scope propagation.** A single request-scoped provider pulls its whole dependency chain into per-request instantiation: new instances, more allocation, more GC. Recognize it by a heap-allocation ramp that tracks request rate rather than stored data.
- **Serialized singletons.** A singleton that guards an in-memory cache or a counter behind a lock serializes requests that the module graph otherwise scales. Under concurrency, throughput flattens while latency grows at the tail.
- **Controller-level middleware chains.** Every guard, interceptor, and pipe is work per request. Ten global interceptors on a 55-route API is a measurable per-request tax; measure before adding the eleventh.
- **The graph itself.** Circular imports resolved with `forwardRef` produce fragile evaluation order and slow boot, and can surface as `undefined` at runtime rather than a clean error.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Feature modules | Encapsulation, discoverability, a boundary you can enforce | More files than a flat Express app |
| DI container | Testability and lifecycle management | Indirection and a learning curve |
| Singleton providers | Cheap, predictable, cache-friendly | Shared mutable state is a security risk |
| Request-scoped providers | Per-request isolation | New instance graph per request, propagated upward |
| Global modules | Convenience, less import noise | Hidden coupling; a dependency you cannot see |
| `exports` as public API | Real encapsulation | One more file to edit when a boundary moves |
| Dynamic modules | Configure once, inject typed | More ceremony than reading `process.env` |
| Thin controllers, fat services | Reusable, testable logic | More files; the mapping is not obvious to newcomers |

## Common mistakes

- Declaring a provider but not exporting it, then importing the module elsewhere and wondering why injection fails.
- Treating `imports` and `providers` as interchangeable. `imports` is for modules, `providers` is for things the injector constructs here.
- Importing a module only to "get its routes". Routes mount from the graph regardless; `imports` controls visibility.
- Registering the same provider in two modules and silently creating two instances, two pools, or two caches.
- Storing request-specific state in a singleton service. The next request will read it.
- Putting database queries directly in controllers, so the query can only be tested through HTTP.
- Using `new SomeService()` inside another provider, which bypasses the container and every mock you wrote.
- Creating circular module dependencies without `forwardRef` or a shared module.
- Exporting a controller class and expecting it to do something; only providers are injectable.
- Adding `@Injectable()` to a class that is never in any module's `providers`, then debugging a resolver error that is not about the decorator.

## Metrics to watch

- **Boot duration** from process start to `listen`, p50 and p95 per deploy. A step change after a merge points at a new async factory.
- **Provider and module count** per module in review, plus the number of `@Global()` modules, which should be small and stable.
- **Database connections per process** versus the configured pool size. Anything above one pool per process is a wiring bug.
- **Heap used after boot** as a baseline, then heap growth per 1k requests. Growth that tracks request rate suggests request-scoped propagation or a leaking singleton.
- **Per-route p99** measured in a controller interceptor, so you can separate a slow handler from slow middleware.
- **404 rate by route** after a refactor: a missing module shows up as traffic to a route that no longer exists, not as an exception.
- **Rollout failure rate** on the first pod of a deploy. A boot-time resolver error should fail the pod, not a percentage of live requests.

## Key takeaways

- Modules declare boundaries; controllers define transport; providers hold logic.
- The module graph is resolved once at boot, and a wiring error fails the process instead of the request.
- A provider is module-scoped unless exported and imported; visibility is strictly one-way.
- `imports` controls injection, not routing.
- Declare shared resources once and export them; duplication multiplies pools, caches, and connections.
- DI is constructor-based and singleton by default, so singletons must stay stateless.
- Keep feature modules cohesive and controllers thin.

## Next

Continue with [dependency injection and providers](/topics/nestjs-dependency-injection) to control how those objects are created and scoped.
