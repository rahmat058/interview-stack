---
title: Microservices, events, and resilience patterns
summary: Service boundaries, API gateways, synchronous versus asynchronous communication, sagas, CQRS, event sourcing, circuit breakers, and observability.
difficulty: advanced
catalogTracks: [software-engineering-core]
tags: [microservices, events, saga, cqrs, circuit-breaker, kafka, kubernetes]
objectives:
  - Decide when a service boundary is justified
  - Choose synchronous versus event-driven communication
  - Apply sagas, CQRS, and event sourcing deliberately
  - Add timeouts, retries, circuit breakers, and tracing
---

## Overview

Microservices are an organizational and deployment pattern, not a default architecture. They buy independent deploys and failure isolation at the cost of network calls, distributed state, and operational complexity.

Start with a modular monolith. Extract a service when a boundary has a clear owner, a distinct scaling profile, or a release cadence that cannot be shared.

## Service boundaries

Domain-driven design helps find boundaries: bounded contexts, aggregates, and invariants. A service should own its data and expose a contract. If two services write the same tables, the boundary is fictional.

```mermaid title="Event-driven microservices"
flowchart TD
  Client[Client] --> Gateway[API gateway]
  Gateway --> Orders[Orders service]
  Gateway --> Users[Users service]
  Orders --> OrdersDb[(Orders DB)]
  Users --> UsersDb[(Users DB)]
  Orders --> Bus[Event bus]
  Bus --> Payments[Payments service]
  Bus --> Notifications[Notifications service]
  Payments --> PaymentsDb[(Payments DB)]
  Notifications --> NotificationsDb[(Notifications DB)]
```

## Communication

| Style | Use when | Cost |
| --- | --- | --- |
| REST/HTTP | Simple request-response | Chatty and timeouts |
| gRPC | Internal typed calls, streaming | Browser friction |
| Events | Decoupling and fan-out | Eventual consistency |
| Queues | Work distribution and bursts | Duplicate delivery |

Synchronous calls are easier to reason about but couple availability. Asynchronous events decouple but introduce eventual consistency, duplicates, and ordering concerns.

## Sagas and compensation

A saga is a sequence of local transactions with compensating actions for failures. Example: reserve inventory, charge payment, create shipment; if payment fails, release inventory.

- **Choreography** — services react to events. Simple, but flow is implicit.
- **Orchestration** — a coordinator drives steps. Explicit, but a central component.

Every step must be idempotent, and the saga must persist its state so it can resume after a crash.

## CQRS and event sourcing

- **CQRS** separates writes from reads. It fits complex domains and read-heavy projections, but adds synchronization and eventual consistency.
- **Event sourcing** stores the event log as the source of truth and derives state by replay. It gives a full audit trail and temporal queries, but requires versioning, snapshots, and projection rebuilds.

Do not adopt either pattern for a simple CRUD app. They are tools for specific consistency and audit requirements.

## Resilience

- **Timeouts** — never wait forever.
- **Retries** — only for transient failures, with exponential backoff and jitter.
- **Circuit breaker** — stop calling a failing dependency and fail fast.
- **Bulkhead** — isolate resource pools so one dependency cannot exhaust everything.
- **Idempotency** — retries and duplicate events must be safe.

```ts title="resilience/breaker.ts"
type State = "closed" | "open" | "half-open";

export class CircuitBreaker {
  private state: State = "closed";
  private failures = 0;
  private openedAt = 0;

  constructor(
    private readonly threshold = 5,
    private readonly cooldownMs = 30_000
  ) {}

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.state === "open" && Date.now() - this.openedAt < this.cooldownMs) {
      throw new Error("CIRCUIT_OPEN");
    }
    if (this.state === "open") this.state = "half-open";

    try {
      const result = await operation();
      this.failures = 0;
      this.state = "closed";
      return result;
    } catch (error) {
      this.failures += 1;
      if (this.failures >= this.threshold) {
        this.state = "open";
        this.openedAt = Date.now();
      }
      throw error;
    }
  }
}
```

## Deployment and operations

- **Docker** packages a service and its runtime.
- **Kubernetes** schedules containers, provides service discovery, and rolls out versions.
- **Service mesh** adds mTLS, retries, and traffic splitting at the network layer.
- **Distributed tracing** follows one request across services; correlate logs with trace ids.
- **Metrics and logs** need a shared schema, retention policy, and alert ownership.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Microservices | Independent deploys | Network and operational complexity |
| Events | Decoupling | Eventual consistency |
| Saga | Cross-service correctness | Compensation logic |
| CQRS | Read/write optimization | Synchronization |
| Event sourcing | Audit and replay | Versioning and snapshots |
| Circuit breaker | Fast failure | Tuning thresholds |

## Common mistakes

- Splitting by technical layer instead of business capability.
- Sharing a database between services.
- Retrying without idempotency.
- Using events where a synchronous call is simpler.
- Adding distributed tracing after an incident instead of before.

## Key takeaways

- Boundaries should follow ownership, data, and release cadence.
- Synchronous calls couple availability; events decouple but complicate consistency.
- Sagas, CQRS, and event sourcing are targeted tools, not defaults.
- Timeouts, retries, breakers, and tracing are baseline resilience.

## Next

Read [Computer networking fundamentals](/topics/networking-fundamentals) for the layer beneath every service call.
