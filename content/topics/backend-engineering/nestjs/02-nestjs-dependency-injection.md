---
title: Dependency injection and request lifecycle
summary: How the NestJS injector resolves providers, scopes them, and wires a request through the pipeline — plus the multi-tenant incident that shows why singletons must stay stateless.
difficulty: intermediate
catalogTracks: [backend-system-design]
tags: [nestjs, dependency-injection, providers, scopes, async-local-storage, testing]
objectives:
  - Explain how constructor injection resolves a provider by token
  - Choose between singleton, request, and transient scopes with their real cost
  - Break a circular dependency without permanently damaging the module boundary
  - Override providers in tests so the container, not a monkey-patch, is the seam
---

## Overview

The production case is a multi-tenant billing API: 380 tenants, roughly 900 requests per second at the daily invoice run, running as eight Node processes behind an Nginx upstream. It used a request-scoped-looking service that was not actually scoped:

```ts
@Injectable()
export class TenantContext {
  currentTenantId?: string;
}
```

A guard assigned `context.currentTenantId` from the JWT on the way in, services read it, and everything worked in development because a single sequential request never interleaves. Then, during the invoice run, two requests from different tenants were in flight at the same time. Request A assigned tenant `t-17`, awaited the database, request B assigned tenant `t-42` on the same singleton, request A resumed and generated **t-42's invoice PDF for t-17's user**. One report of a cross-tenant data leak, one very long weekend.

That bug is not a NestJS bug. It is the container doing exactly what it was asked: one instance per application, shared by every request. Understanding the injector is what lets you see the bug before it reaches production.

NestJS ships an inversion-of-control container. Instead of constructing dependencies yourself, you declare them in a constructor and the injector supplies them. The container reads module metadata, builds a graph, and creates each provider once per scope.

## What the injector does — and what it does not do

| The injector does | Detail |
| --- | --- |
| Token-based resolution | Looks up a token in the module's provider map, then in imported exports, then global modules |
| Constructor injection | Reads parameter types from decorator metadata and injects by position |
| Explicit tokens | Honours `@Inject("TOKEN")`, class references, and symbols |
| Lifecycle ownership | Constructs, calls lifecycle hooks, and disposes providers |
| Scope management | One instance per app, per request, or per consumer |
| Async construction | Awaits async factory providers during bootstrap |
| Test-time substitution | Replaces any provider at the token boundary, without touching implementation |
| Graph validation | Fails bootstrap when the graph cannot be resolved |

| What it does not do | What you do instead |
| --- | --- |
| Inject an interface | Provide a token; TypeScript interfaces vanish at runtime |
| Isolate state between concurrent requests | Pass context explicitly, or use a request scope or `AsyncLocalStorage` |
| Detect that a singleton holds request state | Code review: no `request`, `user`, or tenant fields on singletons |
| Keep a dependency chain singleton when one leaf is request-scoped | Nothing. Scope propagates upward; the whole chain becomes per-request |
| Choose your transaction boundary | The service that owns the unit of work |
| Retry a failed async factory | Wrap the factory yourself with retry and a timeout |
| Prevent `new` calls inside providers | Discipline; a `new` bypasses the container and every mock |
| Detect a circular dependency semantically | `forwardRef` silences it; a design change removes it |
| Resolve by type at runtime | Metadata comes from `emitDecoratorMetadata`; disable it and injection breaks |
| Give you a composition root to read | The graph is the composition; print it in review or documentation |

> [!INFO]
> Resolution failures are **bootstrap** failures. `Nest can't resolve dependencies of the OrdersService (?, PAYMENT_CLIENT)` is printed before the port opens, so a bad merge fails the pod instead of one route at 3am. The flip side: a factory that defers its work — a lazy client, a proxy — can still fail at request time, because the container only guarantees the object exists.

## How resolution works

```mermaid title="Constructor injection resolves through the module graph"
flowchart LR
  CTRL[OrdersController] -->|constructor asks for| TOKEN[OrdersService token]
  TOKEN --> MOD[OrdersModule providers]
  MOD --> FACT[Instantiate once as a singleton]
  FACT --> CTRL
  CTRL --> REPO[OrdersRepository]
  REPO --> DB[(Database pool)]
```

When Nest bootstraps:

1. It scans module metadata for controllers, providers, and imports, starting at the root module.
2. It builds a dependency graph from constructor parameter types, `@Inject` tokens, and provider definitions.
3. It instantiates providers in dependency order, awaiting async factories.
4. It caches the instance under its token and injects the same reference wherever that token is requested.

A token is a class reference, a string, or a symbol. Nest resolves a class token by its type metadata; everything else needs `@Inject(...)` at the injection site and a `provide` entry at the definition site.

```mermaid title="What the container holds for a request-scoped provider at runtime"
sequenceDiagram
  participant R1 as Request A
  participant R2 as Request B
  participant C as Container
  participant S as Singleton service
  participant Q as Request-scoped service
  C->>S: one instance, shared forever
  R1->>C: resolve context tree
  C->>Q: instance for request A
  R2->>C: resolve context tree
  C->>Q: instance for request B
  R1->>S: same reference as request B
  R2->>S: same reference as request A
```

## Constructor injection

```ts title="orders/orders.service.ts"
import { Injectable, Inject } from "@nestjs/common";
import { OrdersRepository } from "./orders.repository.js";

@Injectable()
export class OrdersService {
  constructor(
    private readonly repository: OrdersRepository,
    @Inject("PAYMENT_CLIENT") private readonly payments: PaymentClient
  ) {}

  async placeOrder(input: PlaceOrderInput) {
    const order = await this.repository.insert(input);
    await this.payments.authorize(order.id, order.total);
    return order;
  }
}
```

Class dependencies are resolved from the emitted type metadata. Interfaces disappear at runtime, so an interface dependency needs an explicit token:

```ts title="orders/orders.module.ts"
@Module({
  controllers: [OrdersController],
  providers: [
    OrdersService,
    OrdersRepository,
    { provide: "PAYMENT_CLIENT", useClass: StripePaymentClient },
  ],
})
export class OrdersModule {}
```

The wiring itself, side by side. Express has a composition root you can read top to bottom; Nest has a graph the container builds.

```ts title="server.ts" tab="Express" group="wiring" groupTitle="Dependency wiring in both frameworks"
import express from "express";
import { createPool } from "./db/pool.js";
import { OrdersRepository } from "./orders/orders.repository.js";
import { OrdersService } from "./orders/orders.service.js";
import { createOrdersRouter } from "./orders/orders.routes.js";

// The composition root: every dependency is constructed once, by hand.
const pool = createPool(process.env.DATABASE_URL!);
const ordersRepository = new OrdersRepository(pool);
const ordersService = new OrdersService(ordersRepository);

const app = express();
app.use(express.json());
app.use("/orders", createOrdersRouter(ordersService));
app.listen(3000);
```

```ts title="orders/orders.module.ts" tab="NestJS" group="wiring"
import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module.js";
import { OrdersController } from "./orders.controller.js";
import { OrdersRepository } from "./orders.repository.js";
import { OrdersService } from "./orders.service.js";
import { StripePaymentClient } from "./stripe-payment.client.js";

@Module({
  // The pool token comes from one exporting module, so there is one pool.
  imports: [DatabaseModule],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    OrdersRepository,
    StripePaymentClient,
    // One class, two tokens. The interface token is what callers inject.
    { provide: "PAYMENT_CLIENT", useExisting: StripePaymentClient },
  ],
  exports: [OrdersService],
})
export class OrdersModule {}
```

The Nest version does not have a place where you can read the order of construction, which is the trade: you lose the readable composition root and gain a container that enforces it, overrides it in tests, and calls lifecycle hooks on every provider it created.

## Provider scopes

| Scope | Lifetime | Use when | Watch out for |
| --- | --- | --- | --- |
| `DEFAULT` (singleton) | One instance per application | Stateless services, repositories, config, clients | Never store request data |
| `REQUEST` | One instance per request | Request identity, tenant-aware clients, per-request caches | Propagates up the dependency chain |
| `TRANSIENT` | New instance per consumer | Stateful helpers that must not be shared | More allocations, harder tracing |

```ts title="request-context.service.ts"
import { Injectable, Scope } from "@nestjs/common";

@Injectable({ scope: Scope.REQUEST })
export class RequestContextService {
  private userId?: string;

  setUser(userId: string) {
    this.userId = userId;
  }

  getUser() {
    return this.userId;
  }
}
```

That version is correct — but expensive in a way that is easy to miss. The scope is contagious: every provider that injects `RequestContextService` becomes request-scoped, including the controller, and Nest builds a fresh instance tree for each request. In a service with a deep chain, one `Scope.REQUEST` leaf can turn a whole module into per-request allocation.

```ts title="notifications.service.ts" tab="Singleton" group="scope" groupTitle="Three ways to carry request identity"
import { Inject, Injectable } from "@nestjs/common";

export interface Mailer {
  send(input: { to: string; template: string }): Promise<void>;
}

@Injectable()
export class NotificationsService {
  // No request fields. Identity arrives as an argument, so two concurrent
  // requests can never observe each other's tenant.
  constructor(@Inject("MAILER") private readonly mailer: Mailer) {}

  async send(recipient: string, template: string) {
    await this.mailer.send({ to: recipient, template });
  }
}
```

```ts title="tenant-context.service.ts" tab="Request scope" group="scope"
import { CanActivate, ExecutionContext, Injectable, Scope } from "@nestjs/common";

@Injectable({ scope: Scope.REQUEST })
export class TenantContext {
  private store?: { tenantId: string; userId: string };

  set(store: { tenantId: string; userId: string }) {
    this.store = store;
  }

  get() {
    if (!this.store) throw new Error("Tenant context not initialised");
    return this.store;
  }
}

// The guard injects a request-scoped provider, so the guard itself becomes
// request-scoped. Any service that injects TenantContext does too.
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly tenant: TenantContext) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    if (!request.user?.tenantId) return false;

    this.tenant.set({ tenantId: request.user.tenantId, userId: request.user.id });
    return true;
  }
}
```

```ts title="request-context.ts" tab="AsyncLocalStorage" group="scope"
import { AsyncLocalStorage } from "node:async_hooks";
import { Injectable } from "@nestjs/common";

export interface RequestStore {
  requestId: string;
  tenantId: string;
}

@Injectable()
export class RequestContext {
  // Singleton. Each async chain gets its own store, so nothing is shared
  // between concurrent requests and no provider changes scope.
  private readonly storage = new AsyncLocalStorage<RequestStore>();

  run<T>(store: RequestStore, callback: () => T): T {
    return this.storage.run(store, callback);
  }

  get(): RequestStore | undefined {
    return this.storage.getStore();
  }
}
```

> [!WARNING]
> Never put `request`, `user`, `tenantId`, or any per-request value in a singleton provider's fields. It is the most common security bug in DI frameworks: it survives every local test, because a single sequential request never interleaves, and fails only under real concurrency with another customer's data in the response.

The rule of thumb: prefer **stateless singletons with explicit arguments**, use `AsyncLocalStorage` when you need ambient identity for logging and tracing, and use `Scope.REQUEST` only when the dependency itself is tied to request identity — a per-request transaction, or a client configured with the caller's credentials.

## Custom providers

```ts title="config.provider.ts"
export const configProvider = {
  provide: "APP_CONFIG",
  useFactory: () => ({
    port: Number(process.env.PORT ?? 3000),
    databaseUrl: process.env.DATABASE_URL,
  }),
};
```

| Form | Meaning |
| --- | --- |
| `useClass` | Instantiate a class as the token |
| `useValue` | Provide a ready value (config, mock, test clock) |
| `useFactory` | Compute the value, optionally async, with `inject` for its own dependencies |
| `useExisting` | Alias one token to another, so both tokens share one instance |

Factories can be async. Nest waits for them during bootstrap, which is useful for database connections and secret managers. They are also the right place for the validation that must not be repeated at runtime:

```ts title="database/database.providers.ts"
import { ConfigService } from "@nestjs/config";
import { createPool } from "./pool.js";

export const databaseProviders = [
  {
    provide: "DATABASE_CONNECTION",
    useFactory: async (config: ConfigService) => {
      const pool = createPool(config.getOrThrow<string>("DATABASE_URL"));

      // Prove the pool during bootstrap: a bad URL or an unreachable database
      // fails the pod here, not on the first customer request.
      await pool.query("SELECT 1");
      return pool;
    },
    inject: [ConfigService],
  },
];
```

`useExisting` matters more than it looks. Without it, `{ provide: "PAYMENT_CLIENT", useClass: StripePaymentClient }` alongside a plain `StripePaymentClient` provider creates two instances — two HTTP agents, two caches, two sets of metrics.

## Circular dependencies

If `A` needs `B` and `B` needs `A`, the container cannot resolve the graph. You can break the cycle with `forwardRef`:

```ts
@Injectable()
export class UsersService {
  constructor(
    @Inject(forwardRef(() => AuthService))
    private readonly auth: AuthService
  ) {}
}
```

`forwardRef` defers the reference so the class is defined by the time it is read, which fixes the module-evaluation crash and the resolver error. Modules need the same treatment:

```ts
@Module({
  imports: [forwardRef(() => AuthModule)],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
```

Use it as a warning sign. Most cycles mean that the shared concern should move to a third module, or that one direction should be an event instead of a call. One `forwardRef` is a pragmatic fix; six is a design you cannot reason about.

## The request lifecycle from the container's view

The container hands a request three kinds of things, and the difference matters for correctness:

1. **Singletons** are resolved once and reused. Any state on them is shared by every concurrent request.
2. **Request-scoped instances** are constructed when the request begins and discarded when it ends. Nest caches them per request, so two providers injecting the same request-scoped token inside one request see the same instance.
3. **Transient instances** are constructed once per consumer, so two providers injecting a transient token get different objects.

Because request scope propagates from the leaf upward, the scope of a controller is determined by the deepest request-scoped dependency in its chain, not by anything you write on the controller. That is why the cost of a single `Scope.REQUEST` service is usually found in a place you were not looking at.

## Testing overrides

The container is what makes Nest tests pleasant:

```ts title="orders.service.spec.ts"
const moduleRef = await Test.createTestingModule({
  providers: [
    OrdersService,
    { provide: OrdersRepository, useValue: { insert: jest.fn() } },
    { provide: "PAYMENT_CLIENT", useValue: { authorize: jest.fn() } },
  ],
}).compile();

const service = moduleRef.get(OrdersService);
```

You can replace any provider without touching the implementation. The catch is that the override must match the token exactly: a test that overrides `StripePaymentClient` proves nothing if the service injects `"PAYMENT_CLIENT"`. The [configuration and testing](/topics/nestjs-configuration-and-testing) lesson covers e2e wiring and test containers.

## Production notes

- Keep singletons stateless. Put request data in arguments, not fields.
- Prefer a request-scoped client only when the client itself depends on request identity. Otherwise pass context explicitly or use `AsyncLocalStorage`.
- Validate configuration in a factory and fail fast; do not let `undefined` secrets reach providers.
- Use tokens for interfaces and third-party clients so tests can substitute them.
- Use `useExisting` when one implementation should be reachable by two tokens.
- Avoid service locator patterns (`moduleRef.get` inside business logic); they hide dependencies from the constructor, the graph, and the reviewer.
- Watch bootstrap time as the graph grows; async factories should not perform heavy work unnecessarily, and four sequential remote lookups are four sequential seconds on every rollout.
- Give async factories an explicit retry and timeout. A factory that hangs forever leaves the pod in a starting state with no readiness signal.
- Register `AsyncLocalStorage` middleware early, before guards, so authorization and logging share the same request store.
- Watch garbage collection after adding a request-scoped provider; the instance tree is real allocation per request.

## Bottlenecks

- **Request-scope propagation.** One `Scope.REQUEST` leaf makes its whole chain per-request. The signal is allocation rate and GC time rising with request rate, not with data volume.
- **Bootstrap latency from async factories.** Providers are constructed in dependency order and awaited. Remote secret fetches and connection handshakes add up serially, delaying readiness and slowing every autoscale event.
- **Service locator calls.** `moduleRef.get(...)` inside a hot path is a map lookup plus repeated resolution; in a loop it becomes measurable, and it defeats compile-time visibility.
- **Shared mutable caches on singletons.** An unbounded `Map` on a singleton grows with tenants, then hits memory limits per process, and every process holds its own copy.
- **Two pools for one database.** A duplicated factory provider multiplies connections by process count and saturates PostgreSQL's connection limit before CPU is anywhere near busy.
- **Deep graphs on cold start.** Hundreds of providers is fine for memory, but synchronous construction work during bootstrap is paid by every pod and by every scale-up.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Constructor injection | Explicit dependencies, easy tests | More boilerplate than `import` |
| Request scope | Correct per-request isolation | New instance graph per request, propagated |
| AsyncLocalStorage | Ambient context without scope changes | Implicit dependency; must be initialised early |
| Singleton scope | Performance and simplicity | Shared mutable state risk |
| Custom tokens | Testable interfaces, swappable clients | More wiring metadata |
| `useExisting` | One instance behind several tokens | An extra line people forget |
| `forwardRef` | Unblocks a real cycle quickly | Hides a design problem; fragile evaluation order |
| Async factory | Fail fast at boot, ready connections | Serial startup cost, rollout latency |
| Service locator | Escape hatch for dynamic cases | Invisible dependencies; hard to test |

## Common mistakes

- Injecting an interface without a token. TypeScript types are erased.
- Storing request state on a singleton — the cross-tenant leak in the Overview.
- Making a provider request-scoped without realizing it propagates to the controller.
- Using `useClass` for a token that also exists as a class provider, creating two instances.
- Using `forwardRef` everywhere instead of fixing the module boundary.
- Creating providers with `new` inside another provider, bypassing the container.
- Overriding a different token in a test than the service injects, then trusting the green suite.
- Forgetting that `Scope.TRANSIENT` means one instance per consumer, not per call.
- Leaning on `moduleRef.get` inside business logic and losing both the graph and the mock.
- Leaving an async factory without a timeout, so a rollout hangs instead of failing.

## Metrics to watch

- **Heap allocation and GC time per 1k requests**, the clearest signal that request-scoped instantiation has spread.
- **Boot duration and time-to-ready** after adding async factories; compare the first pod of each deploy to the steady state.
- **Database connections per process** versus pool size. More than one pool per process is a wiring defect.
- **Provider count in the graph** and the number of `Scope.REQUEST` providers; both should be deliberate and small.
- **p99 latency by route** for controllers that became request-scoped, compared with their singleton baseline.
- **Startup and resolution errors per deploy**, which should fail fast and never appear as request-time 500s.
- **Cross-tenant assertions in tests** — an integration test that runs two concurrent requests with different identities and asserts isolation is the cheapest guard against the Overview incident.

## Key takeaways

- The injector builds providers from module metadata and constructor types, and fails at boot when the graph is unresolvable.
- Tokens are the seam: class references, strings, or symbols. Interfaces always need an explicit one.
- Singletons are the default and must remain stateless; request state belongs in arguments, a request scope, or `AsyncLocalStorage`.
- Request scope isolates state but is contagious and costs instantiation per request.
- `useExisting` and custom providers keep one instance behind several tokens and make tests possible.
- `forwardRef` fixes a crash, not a design; treat cycles as a boundary problem.
- The graph is the composition root: review it, time its boot, and keep it small enough to understand.

## Next

Continue with [guards, pipes, interceptors, and filters](/topics/nestjs-guards-pipes-interceptors-filters) to see the full request pipeline.
