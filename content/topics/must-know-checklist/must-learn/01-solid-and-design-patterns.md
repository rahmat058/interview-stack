---
title: SOLID, design patterns, and TDD
summary: The five SOLID principles, immutability, factory, decorator, singleton, observer, and a test-first workflow with TypeScript examples.
difficulty: intermediate
catalogTracks: [must-know-checklist, backend-system-design]
tags: [solid, design-patterns, tdd, immutability, clean-code, typescript]
objectives:
  - Apply SOLID to a small service design
  - Recognize when a design pattern earns its complexity
  - Use immutability to reduce shared-state bugs
  - Write a failing test, implement, and refactor
---

## Overview

SOLID and design patterns are vocabulary for talking about change. The point is not to use every pattern; it is to notice when a class is doing too much, when a dependency is hard to replace, or when a new variant keeps breaking existing code.

## SOLID

| Principle | Meaning | Smell |
| --- | --- | --- |
| Single responsibility | One reason to change | A class that validates, persists, and emails |
| Open/closed | Extend without modifying | A growing `switch` on type |
| Liskov substitution | Subtypes honor the contract | A subclass that throws on a supported method |
| Interface segregation | Small, focused interfaces | A class forced to implement unused methods |
| Dependency inversion | Depend on abstractions | Directly constructing a database client in a service |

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

## Design patterns

```mermaid title="Pattern selection"
flowchart TD
  Problem[Change scenario] --> Create{Object creation varies}
  Create -->|yes| Factory[Factory]
  Create -->|no| Behavior{Add behavior without editing}
  Behavior -->|yes| Decorator[Decorator]
  Behavior -->|no| Notify{One change notifies many}
  Notify -->|yes| Observer[Observer]
  Notify -->|no| Shared{One shared instance}
  Shared -->|yes| Singleton[Singleton]
```

- **Factory** — centralize object creation and return an interface.
- **Decorator** — wrap an object to add behavior while preserving its interface.
- **Singleton** — one instance for process-wide resources. Prefer dependency injection over a global.
- **Observer** — publish events to subscribers; useful for domain events and UI state.

```ts title="patterns/decorator.ts"
export class LoggingNotifier implements Notifier {
  constructor(private readonly inner: Notifier) {}

  async send(to: string, message: string) {
    console.log("sending notification");
    return this.inner.send(to, message);
  }
}
```

```ts title="patterns/factory.ts"
export function createNotifier(channel: "email" | "sms"): Notifier {
  return channel === "email" ? new EmailNotifier() : new SmsNotifier();
}
```

```ts title="patterns/observer.ts"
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

## TDD

1. Write a failing test for the smallest behavior.
2. Implement the minimum to pass.
3. Refactor with the test as a safety net.

```ts title="cart.test.ts"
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

Test behavior, edge cases, and contracts. Do not chase coverage percentages at the expense of meaningful assertions.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Abstraction | Replaceable dependencies | More indirection |
| Pattern | Shared vocabulary | Over-engineering |
| Immutability | Predictable state | Copying cost |
| Singleton | Convenient shared resource | Hidden global state |
| Strict TDD | Fast feedback | Can slow exploration |

## Common mistakes

- Adding a pattern before the second use case exists.
- Using a singleton for everything.
- Testing implementation details instead of behavior.
- Mutating shared objects across async boundaries.
- Treating SOLID as a rule to maximize class count.

## Key takeaways

- SOLID is about minimizing the blast radius of change.
- Choose patterns when a second variant appears, not preemptively.
- Immutability reduces concurrency and caching bugs.
- TDD is a feedback loop, not a coverage target.

## Next

Read [Concurrency, messaging, caching, and security](/topics/concurrency-messaging-caching-security) for the production concerns around these designs.
