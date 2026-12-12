---
title: SOLID, design patterns, and TDD
summary: The five SOLID principles, immutability, factory, decorator, singleton, and observer, and a test-first workflow — applied to a production notification service with Express and NestJS wiring, a decorator chain, and the review checks that catch over-engineering.
difficulty: intermediate
catalogTracks: [must-know-checklist, backend-system-design]
tags: [solid, design-patterns, tdd, immutability, clean-code, typescript, dependency-injection, nestjs, express]
objectives:
  - Apply SOLID to a small service design
  - Recognize when a design pattern earns its complexity
  - Use immutability to reduce shared-state bugs
  - Write a failing test, implement, and refactor
  - Wire the same design by hand in Express and through a container in NestJS
---

## Overview

SOLID and design patterns are vocabulary for talking about change. The point is not to use every pattern; it is to notice when a class is doing too much, when a dependency is hard to replace, or when a new variant keeps breaking existing code.

The scenario in this lesson is the notification service at shop.example.com. It sends 1.2 million notifications a day across six channels: email, SMS, push, in-app, Slack for the support team, and a webhook to a fulfilment partner. Order events arrive from Kafka, the service renders a template, sends it, and records the result.

Before the refactor, one `NotificationService` did all of it: validate the user, choose the channel, render the template, send, retry, write an audit row, and increment a counter. Two incidents came out of that design:

- Adding Slack for the support team took three deploys and broke email. A `switch (channel)` grew a seventh branch, and a `throw` inside the new branch was reachable by an existing email path because the default case had been reordered.
- The service had nine constructor arguments. Every test constructed all nine, including a Redis client and an SMTP transport, so the unit test suite took 40 seconds and every test that touched the service needed a network stub.

The refactor did not add patterns for their own sake. It introduced one port (`Notifier`), one decorator chain (retry, metrics, logging), one factory for channel selection, and one observer for audit events. The class went from nine dependencies to one, the test suite from 40 seconds to 2, and the Slack channel shipped as a single new provider with no change to the send path.

## What patterns do — and what they do not do

| A pattern gives you | When it pays for itself |
| --- | --- |
| A seam where behaviour can be replaced | A test needs a fake, or a second channel appears |
| A name for a recurring shape | Reviewers can say "decorator" instead of describing the wrapper |
| Localised change | A new variant touches one file, not seven branches |
| A stable interface across implementations | Callers stop depending on provider specifics |
| A testable unit | The unit can be constructed without I/O |
| Shared vocabulary with the codebase | The design is legible to the next engineer |

| What patterns do not do | What actually solves it |
| --- | --- |
| Make slow code fast | Profiling, indexes, and less work |
| Replace a missing test | A failing test written before the change |
| Remove the need to understand the domain | Domain modelling and conversations with the people who run it |
| Guarantee correctness across processes | Idempotency keys and constraints in the database |
| Turn a monolith into good boundaries | Service and data ownership decisions |
| Survive a distributed failure | Timeouts, retries with backoff, and queues |
| Reduce the amount of code | Usually they add lines; they remove coupling |

> [!INFO]
> Single Responsibility is about *reasons to change*, not about size. `NotificationService` with one dependency and 40 lines can still have three reasons to change if it renders templates, decides policy, and talks to providers. Conversely a 300-line schema definition has one reason to change: the schema. Measure responsibility by who asks for the change, not by line count.

## How it works

Three mechanisms do most of the work.

**Dependency inversion.** The high-level policy depends on an interface it owns; the low-level provider implements that interface. The interface is a *port*, the implementation is an *adapter*, and something at the edge — the composition root — decides which adapter to use. That single decision point is what makes the design testable: a test is just another composition root.

**The decorator chain.** A decorator implements the same interface and wraps another implementation. Because the interface is preserved, decorators compose in any order, and each one owns exactly one concern. The order is a design decision: retry must wrap the provider call, and metrics must wrap retry so a retried send is counted once, not once per attempt.

**Inversion of control.** A container builds the graph from declarations instead of hand-written `new` calls. NestJS does this with `@Injectable()` and provider registrations; Express has no container, so the composition root is a plain factory function. Both produce the same object graph, and neither is more "correct" — one is convention, the other is explicit.

```mermaid title="Decorator chain for one notification"
flowchart LR
  S[NotificationService] --> R[Retry decorator]
  R --> M[Metrics decorator]
  M --> L[Logging decorator]
  L --> F[Fanout notifier]
  F --> E[Email channel]
  F --> P[SMS channel]
  F --> H[Push channel]
  F -.-> Q[Queue for slow channels]
```

The chain reads left to right in the order a call enters and returns. A failure inside `Email channel` unwinds through `Logging`, then `Metrics`, then `Retry`, which decides to try again — so `Metrics` records one logical send plus its attempts, and `Logging` records each attempt with the same correlation id.

```mermaid title="Pattern selection"
flowchart TD
  Problem[Change scenario] --> Create{Object creation varies}
  Create -->|yes| Factory[Factory]
  Create -->|no| Behavior{Add behavior without editing}
  Behavior -->|yes| Decorator[Decorator]
  Behavior -->|no| Notify{One change notifies many}
  Notify -->|yes| Observer[Observer]
  Notify -->|no| Shared{One shared instance}
  Shared -->|yes| Singleton
```

## SOLID

| Principle | Meaning | Smell |
| --- | --- | --- |
| Single responsibility | One reason to change | A class that validates, persists, and emails |
| Open/closed | Extend without modifying | A growing `switch` on type |
| Liskov substitution | Subtypes honor the contract | A subclass that throws on a supported method |
| Interface segregation | Small, focused interfaces | A class forced to implement unused methods |
| Dependency inversion | Depend on abstractions | Directly constructing a database client in a service |

The principles fail in a specific order in real code, and the fixes compound:

| Smell in the notification service | Principle violated | Fix that was actually applied |
| --- | --- | --- |
| `switch (channel)` with seven branches | Open/closed | Channel registry plus a factory |
| `Notifier.sendWithRetryAndMetrics` on every implementation | Interface segregation | Small `Notifier`, retry and metrics as decorators |
| `new SmtpTransport()` inside the service | Dependency inversion | Constructor injection of a `Notifier` port |
| `SlackNotifier extends EmailNotifier` and throws | Liskov substitution | Independent implementations of the same port |
| One class: render, decide, send, audit | Single responsibility | Renderer, policy, notifier, and audit observer |

```ts title="solid/notifications.ts"
export interface Notifier {
  send(to: string, message: string): Promise<void>;
}

export class EmailNotifier implements Notifier {
  async send(to: string, message: string) {
    // send email
  }
}

export class NotificationService {
  constructor(private readonly notifier: Notifier) {}

  async notifyUser(user: { email: string }, message: string) {
    await this.notifier.send(user.email, message);
  }
}
```

`NotificationService` depends on the `Notifier` abstraction. A test can pass a fake; production can pass email, SMS, or a composite notifier.

The port is narrow on purpose. If `Notifier` also declared `healthCheck`, `flush`, and `providerName`, every fake in every test would have to implement three methods it never calls — that is the interface segregation failure that makes test doubles expensive.

## Immutability

Prefer new values over in-place mutation. Immutable data is easier to reason about, cache, compare, and share across concurrent work.

```ts title="immutability/cart.ts"
type Cart = { items: ReadonlyArray<{ sku: string; quantity: number }> };

export function addItem(cart: Cart, sku: string): Cart {
  const existing = cart.items.find((item) => item.sku === sku);
  if (!existing) return { items: [...cart.items, { sku, quantity: 1 }] };
  return {
    items: cart.items.map((item) =>
      item.sku === sku ? { ...item, quantity: item.quantity + 1 } : item
    ),
  };
}
```

Immutability earns its cost in three places: React and other compare-by-reference UIs, cache keys derived from a value, and any handler that hands the same object to two concurrent consumers. Where the copy is genuinely expensive — a 20 MB image buffer — copy-on-write or an explicit mutable buffer with a documented owner is the right call. "Everything immutable" is not a principle, it is a hobby.

## Design patterns

- **Factory** — centralize object creation and return an interface.
- **Decorator** — wrap an object to add behavior while preserving its interface.
- **Singleton** — one instance for process-wide resources. Prefer dependency injection over a global.
- **Observer** — publish events to subscribers; useful for domain events and UI state.

```ts tab="Decorator" group="patterns-creational" groupTitle="The three patterns the notification service actually uses"
export class LoggingNotifier implements Notifier {
  constructor(private readonly inner: Notifier) {}

  async send(to: string, message: string) {
    console.log("sending notification");
    return this.inner.send(to, message);
  }
}
```

```ts tab="Factory" group="patterns-creational"
export function createNotifier(channel: "email" | "sms"): Notifier {
  return channel === "email" ? new EmailNotifier() : new SmsNotifier();
}
```

```ts tab="Observer" group="patterns-creational"
type Listener<T> = (event: T) => void;

export class Emitter<T> {
  private listeners = new Set<Listener<T>>();

  on(listener: Listener<T>) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: T) {
    for (const listener of this.listeners) listener(event);
  }
}
```

```ts tab="Fanout" group="patterns-creational"
// Composite: one Notifier, many channels. Adding Slack touches this list only.
export class FanoutNotifier implements Notifier {
  constructor(private readonly channels: Notifier[]) {}

  async send(to: string, message: string) {
    const results = await Promise.allSettled(
      this.channels.map((channel) => channel.send(to, message))
    );

    // One dead channel must not fail the whole notification; report it instead.
    for (const result of results) {
      if (result.status === "rejected") console.error(result.reason);
    }
  }
}
```

A factory that switches on a channel name is a registry waiting to happen. The production version keeps a `Map<string, Notifier>` populated at boot, so a new channel is a new entry and the send path never learns its name. That is the difference between "open for extension" as a slogan and as a deployable property.

## Wiring — Express versus NestJS

The same object graph, built two ways. The Express version is explicit and lives in one file; the NestJS version is declared and the container resolves it.

```ts tab="Express" group="patterns-wiring" groupTitle="Composition root in both frameworks"
// composition-root.ts — built once at boot, not per request.
import { Pool } from "pg";

export function buildContainer(config: Config) {
  const pool = new Pool({ connectionString: config.databaseUrl });

  const channels = [
    new EmailNotifier(config.smtp),
    new SmsNotifier(process.env.SMS_API_KEY!),
    new PushNotifier(pool),
  ];

  const notifier = new RetryNotifier(
    new MetricsNotifier(new LoggingNotifier(new FanoutNotifier(channels)), metrics),
    { attempts: 3, baseDelayMs: 200 }
  );

  const audit = new Emitter<{ orderId: string; channel: string }>();
  audit.on((event) => auditLog.write(event));

  return { notifier, audit, notifications: new NotificationService(notifier) };
}
```

```ts tab="NestJS" group="patterns-wiring"
// notifications.module.ts — the container does the same work from declarations.
import { Module } from "@nestjs/common";

export const NOTIFIER = Symbol("NOTIFIER");

@Module({
  providers: [
    {
      provide: NOTIFIER,
      useFactory: (config: ConfigService) =>
        new RetryNotifier(
          new FanoutNotifier([
            new EmailNotifier(config.getOrThrow("SMTP_URL")),
            new SmsNotifier(config.getOrThrow("SMS_API_KEY")),
          ]),
          { attempts: 3, baseDelayMs: 200 }
        ),
      inject: [ConfigService],
    },
    { provide: NotificationService, useFactory: (n: Notifier) => new NotificationService(n), inject: [NOTIFIER] },
  ],
  exports: [NOTIFIER, NotificationService],
})
export class NotificationsModule {}

@Injectable()
export class OrderEventsConsumer {
  constructor(@Inject(NOTIFIER) private readonly notifier: Notifier) {}
}
```

Both versions keep the wiring at the edge. The failure mode to avoid is a service that reaches for a container — `app.get(NOTIFIER)` inside a method — because that turns the dependency back into a global and makes the unit untestable again. Inject the port; never resolve it.

## TDD

1. Write a failing test for the smallest behavior.
2. Implement the minimum to pass.
3. Refactor with the test as a safety net.

```ts tab="Failing test" group="patterns-tdd" groupTitle="Test first, then a fake, then the refactor"
import { describe, expect, it } from "vitest";
import { addItem } from "./cart";

describe("addItem", () => {
  it("increments an existing item", () => {
    const cart = { items: [{ sku: "a", quantity: 1 }] };
    expect(addItem(cart, "a")).toEqual({ items: [{ sku: "a", quantity: 2 }] });
  });

  it("does not mutate the input", () => {
    const cart = { items: [{ sku: "a", quantity: 1 }] };
    addItem(cart, "a");
    expect(cart.items[0].quantity).toBe(1);
  });
});
```

```ts tab="Test double" group="patterns-tdd"
import { describe, expect, it, vi } from "vitest";

// The port is narrow, so the fake is two lines and needs no network.
export class RecordingNotifier implements Notifier {
  readonly sent: Array<{ to: string; message: string }> = [];
  async send(to: string, message: string) {
    this.sent.push({ to, message });
  }
}

describe("NotificationService", () => {
  it("routes to the configured port exactly once", async () => {
    const notifier = new RecordingNotifier();
    const service = new NotificationService(notifier);

    await service.notifyUser({ email: "buyer@example.com" }, "order paid");

    expect(notifier.sent).toEqual([
      { to: "buyer@example.com", message: "order paid" },
    ]);
  });

  it("propagates a send failure so the caller can retry", async () => {
    const failing = { send: vi.fn().mockRejectedValue(new Error("smtp 421")) };
    const service = new NotificationService(failing);

    await expect(
      service.notifyUser({ email: "buyer@example.com" }, "order paid")
    ).rejects.toThrow("smtp 421");
  });
});
```

```ts tab="Contract test" group="patterns-tdd"
// One suite that every adapter must pass: it is how Liskov violations get caught
// before a new channel reaches production.
export function notifierContract(name: string, create: () => Notifier) {
  describe(`Notifier contract: ${name}`, () => {
    it("resolves on success", async () => {
      await expect(create().send("buyer@example.com", "hello")).resolves.toBeUndefined();
    });

    it("rejects rather than swallowing a provider error", async () => {
      const notifier = create();
      await expect(notifier.send("invalid@@example.com", "hello")).rejects.toThrow();
    });
  });
}
```

Test behavior, edge cases, and contracts. Do not chase coverage percentages at the expense of meaningful assertions. A contract suite run against every adapter is worth more than 100 percent line coverage of one adapter, because it is the only test that keeps implementations substitutable.

> [!WARNING]
> An in-process `Emitter` is not a queue. A throwing listener aborts the remaining listeners in the synchronous `emit` loop, an unhandled rejection in a listener disappears, and every unprocessed event is lost when the process restarts or the deploy drains it. Use an in-process emitter for side effects that can be dropped — metrics, cache invalidation, local logging — and a durable queue for anything that must happen. If you keep the emitter, at least wrap each listener in `try/catch` and log the failure.

## Production notes

- One composition root per process, built at boot. Wiring inside a request handler re-creates clients and leaks connections.
- In NestJS, remember the default scope is a singleton. A `Scope.REQUEST` provider is re-created per request and the request scope bubbles up to everything that injects it, which quietly turns a cheap service into a per-request allocation.
- Decorator order is behaviour. Retry inside metrics means one metric per attempt; metrics inside retry means one per logical send. Write the order down in a comment, because it will be changed by someone who does not know.
- Keep decorators stateless. A decorator that caches a result needs an eviction policy and a key that includes the recipient.
- Name ports after the domain, not the provider: `Notifier`, not `SendgridClient`. The day the provider changes should be a one-file diff.
- Give each pattern an owner-visible reason in the commit message. "Added a factory" is not a reason; "adding Slack required editing the email branch" is.
- Watch listener counts on long-lived emitters. A subscription created per request without an unsubscribe is a memory leak that looks like a CPU problem.
- Keep the audit trail outside the send path. An observer that writes to the database must not be able to fail a notification that was already delivered.

## Bottlenecks

- **Indirection depth.** Each decorator is an async frame; a chain of six adds microseconds, but it also adds stack depth to every error and makes a p99 trace harder to read.
- **DI bootstrap cost.** Containers resolve the graph at boot; a factory that opens a connection or fetches a secret makes cold start slow and rollout time longer.
- **Per-request scopes.** Request-scoped providers multiply allocation and can defeat connection reuse when a client is provider-scoped.
- **Listener leaks.** Emitters that accumulate subscribers grow memory and slow `emit` linearly with listener count.
- **Class explosion.** Twenty tiny classes with one caller each raise navigation cost and make the file graph hard to follow without a diagram.
- **Copy cost of immutability.** Copying large arrays per update turns an O(1) mutation into O(n) work under load.
- **Test-suite runtime.** A contract suite run against every adapter multiplies CI time; parallelise per adapter.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Abstraction | Replaceable dependencies | More indirection |
| Pattern | Shared vocabulary | Over-engineering |
| Immutability | Predictable state | Copying cost |
| Singleton | Convenient shared resource | Hidden global state |
| Strict TDD | Fast feedback | Can slow exploration |
| Constructor injection | Explicit dependencies and easy fakes | Verbose constructors |
| DI container | Declarative graph, lifecycle management | Framework coupling and boot cost |
| Narrow port | Cheap test doubles | More interfaces as the domain grows |
| Decorator chain | Each concern isolated and reorderable | Harder stack traces |
| Contract tests | Substitutable adapters | Duplicated setup per adapter |

## Common mistakes

- Adding a pattern before the second use case exists.
- Using a singleton for everything.
- Testing implementation details instead of behavior.
- Mutating shared objects across async boundaries.
- Treating SOLID as a rule to maximize class count.
- Injecting a container and resolving dependencies inside business logic.
- Making a port so wide that every fake must implement methods it never uses.
- Putting retry inside the provider instead of in a decorator, so every new channel re-implements it.
- Subclassing to reuse code and then throwing in the base method's contract.
- Letting a per-request listener subscribe to a process-wide emitter without unsubscribing.
- Assuming an event emitter delivers reliably across a restart.
- Writing the test after the code and calling the outcome TDD.

## Review checklist

- Every provider in the graph can be constructed in a unit test without a network call.
- The port interfaces have one or two methods each; anything wider is split.
- No `switch` on a type has grown a branch in the last two deploys without a registry discussion.
- New channel added in the last quarter: count the files changed. More than three means the design is fighting the change.
- The decorator order is documented next to the composition root.
- `npx madge --circular src` reports no cycles; a cycle is the strongest signal that a boundary has eroded.
- Contract tests exist for every adapter of every port.
- The event emitter has a fixed set of subscribers created at boot, with no per-request subscription.
- Test names describe behaviour and failure, not method names.
- Every pattern in the codebase can be justified by a second use case that already exists.

## Key takeaways

- SOLID is about minimizing the blast radius of change.
- Choose patterns when a second variant appears, not preemptively.
- Immutability reduces concurrency and caching bugs.
- TDD is a feedback loop, not a coverage target.
- The composition root is where Express and NestJS agree: decide the graph once, at the edge.
- A narrow port plus decorators beats a wide interface plus subclasses every time.

## Next

Read [Concurrency, messaging, caching, and security](/topics/concurrency-messaging-caching-security) for the production concerns around these designs, then [Dependency injection and the request lifecycle](/topics/nestjs-dependency-injection) for how the container builds the graph at runtime.
