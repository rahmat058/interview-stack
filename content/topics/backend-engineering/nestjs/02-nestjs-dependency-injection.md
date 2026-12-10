---
title: Dependency injection and request lifecycle
summary: How the NestJS injector resolves providers, scopes them, and wires a request through the pipeline.
difficulty: intermediate
catalogTracks: [backend-system-design]
tags: [nestjs, dependency-injection, providers, scopes]
objectives:
  - Explain how constructor injection resolves a provider
  - Choose between singleton, request, and transient scopes
  - Use custom providers and testing overrides confidently
---

## Overview

NestJS ships an inversion-of-control container. Instead of constructing dependencies yourself, you declare them in a constructor and the injector supplies them. The container reads module metadata, builds a graph, and creates each provider once per scope.

Dependency injection is not just a style preference. It changes how you test, how you manage state, and whether a request-scoped object can leak between users.

## Why it matters

The container explains several real behaviors:

- why a service is shared across requests by default
- why storing `request.user` on a singleton service is a security bug
- why a request-scoped provider makes its entire dependency chain request-scoped
- why an interface token needs `@Inject("TOKEN")` and a provider definition

Interviewers often ask about scopes because they reveal whether you understand state isolation.

## How resolution works

```mermaid title="Constructor injection resolves through the module graph"
flowchart LR
  CTRL[OrdersController] -->|constructor asks for| TOKEN[OrdersService token]
  TOKEN --> MOD[OrdersModule providers]
  MOD --> FACT[Instantiate once\nsingleton]
  FACT --> CTRL
  CTRL --> REPO[OrdersRepository]
  REPO --> DB[(Database pool)]
```

When Nest bootstraps:

1. It scans module metadata for controllers and providers.
2. It builds a dependency graph from constructor parameter types and explicit tokens.
3. It instantiates providers in dependency order.
4. It caches singleton instances and injects them wherever requested.

If a dependency is missing, bootstrap fails with a clear "Nest can't resolve dependencies" error. That is a wiring error, not a runtime bug.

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

## Provider scopes

| Scope | Lifetime | Use when | Watch out for |
| --- | --- | --- | --- |
| `DEFAULT` (singleton) | One instance per application | Stateless services, repositories, config | Never store request data |
| `REQUEST` | One instance per request | Request context, tenant-aware clients | Propagates up the dependency chain |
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

Request scope is convenient but costly: every provider that injects it also becomes request-scoped, and Nest creates a new instance graph per request. Prefer passing an explicit context object or using `AsyncLocalStorage` for logging and tracing.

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
| `useValue` | Provide a ready value (config, mock) |
| `useFactory` | Compute the value, optionally async |
| `useExisting` | Alias one token to another |

Factories can be async. Nest waits for them during bootstrap, which is useful for database connections and secret managers.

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

Use it as a warning sign. Most cycles indicate that a shared concern should move to a third module or that event-based decoupling would be cleaner.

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

You can replace any provider without touching the implementation.

## Production notes

- Keep singletons stateless. Put request data in arguments, not fields.
- Prefer a request-scoped client only when the client itself depends on request identity. Otherwise pass context explicitly.
- Validate configuration in a factory and fail fast; do not let `undefined` secrets reach providers.
- Use tokens for interfaces and third-party clients so tests can substitute them.
- Avoid service locator patterns (`moduleRef.get` inside business logic); they hide dependencies.
- Watch bootstrap time as the graph grows; async factories should not perform heavy work unnecessarily.

## Trade-offs

| Decision | Benefit | Cost |
| --- | --- | --- |
| Constructor injection | Explicit dependencies | More boilerplate |
| Request scope | Per-request isolation | New instance graph per request |
| Singleton scope | Performance and simplicity | Shared mutable state risk |
| Custom tokens | Testable interfaces | More wiring metadata |

## Common mistakes

- Injecting an interface without a token. TypeScript types are erased.
- Storing request state on a singleton.
- Making a provider request-scoped without realizing it propagates.
- Using `forwardRef` everywhere instead of fixing the module boundary.
- Creating providers with `new` inside another provider, bypassing the container.

## Key takeaways

- The injector builds providers from module metadata and constructor types.
- Singletons are the default and must remain stateless.
- Request scope isolates state but costs instantiation per request.
- Tokens and custom providers make interfaces and tests possible.

## Next

Continue with [guards, pipes, interceptors, and filters](/topics/nestjs-guards-pipes-interceptors-filters) to see the full request pipeline.
