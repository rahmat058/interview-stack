---
title: Microservices, events, and resilience patterns
summary: Service boundaries, API gateways, synchronous versus asynchronous communication, sagas with compensation, CQRS, event sourcing, timeouts, retry budgets, circuit breakers, bulkheads, and the observability that makes a distributed system debuggable.
difficulty: advanced
catalogTracks: [software-engineering-core]
tags: [microservices, events, saga, cqrs, circuit-breaker, resilience, kafka, kubernetes, observability]
objectives:
  - Decide when a service boundary is justified, and when it is not
  - Choose synchronous versus event-driven communication for a workflow
  - Apply sagas, CQRS, and event sourcing deliberately, with compensation
  - Add timeouts, retry budgets, circuit breakers, and tracing that actually help
---

## Overview

In 2023, `shop.example.com` runs an order platform with 34 engineers, one deploy train at 17:00, and a 55-minute CI pipeline. Every team waits for the slowest test suite, so the platform ships twice a day and rollbacks take the whole system with them. The team extracts three services — pricing, inventory, and payments — with independent deploys. Velocity improves for two quarters.

Then checkout fails for 41 minutes on a Tuesday. The chain is `checkout → inventory → pricing → currency-rates`, all synchronous, none with a timeout. A currency-rate provider starts answering in 9 seconds instead of 40 ms. Every inventory call holds a connection for 9 seconds, the inventory pool saturates at its 50-connection limit, checkout threads queue behind it, and the load balancer starts returning 504s. A client retry loop triples the traffic into the already-saturated service. The root cause is a 40 ms external lookup three hops away from the failing endpoint.

Six weeks later the same chain looks different: every hop has a deadline derived from the caller's budget, the currency lookup is cached with a stale-while-revalidate window, the breaker opens after 20 failures and answers from a fallback rate, and checkout publishes `order.placed` so the invoice and notification paths are asynchronous. A provider slowdown now costs a fallback rate instead of the checkout endpoint.

That is what "microservices and resilience" actually means in practice: not the extraction, which is the easy part, but the deadline, fallback, and compensation design that keeps a distributed system from failing as one unit.

## What microservices and events do — and what they do not do

| Capability | What it buys | Production use |
| --- | --- | --- |
| Independent deploys | Small blast radius per change | Ship pricing without touching checkout |
| Service ownership | Clear on-call and data ownership | One team per service and database |
| Independent scaling | Scale the hot path only | Search pods separate from checkout |
| Failure isolation | A dead service degrades one feature | Recommendations down, checkout up |
| Events | Decoupling and fan-out | `order.placed` feeding five consumers |
| Polyglot stacks | The right runtime per problem | Node API plus a Python model server |
| Per-service data stores | Boundaries with teeth | PostgreSQL for orders, Mongo for content |

| What microservices do not do | Use instead |
| --- | --- |
| Fix a bad domain model | Modular monolith with clear modules |
| Reduce total complexity | It moves complexity from code to network and ops |
| Give you transactions across services | Sagas with compensations, or one service owning the invariant |
| Make deploys safe by themselves | Canaries, feature flags, and rollback drills |
| Remove the need for a shared schema | Versioned event contracts and a registry |
| Make debugging easier | Distributed tracing, correlation ids, structured logs |
| Replace a database constraint | Idempotent handlers plus durable state |
| Scale a team automatically | Ownership boundaries and a platform team |

> [!INFO]
> The first question is never "how many services?" but "which invariant must have exactly one owner?" If two services write the same table, or one service's correctness depends on another's internal schema, the boundary is decorative. Services should be split around data ownership, not around layers or frameworks.

## How it works

### Service boundaries

Domain-driven design helps find boundaries: bounded contexts, aggregates, and invariants. A service should own its data and expose a contract. If two services write the same tables, the boundary is fictional.

A workable test for a candidate boundary:

- Does it own its data, with no other service writing the same tables?
- Can it deploy without a coordinated release?
- Does it have a distinct scaling profile or failure mode?
- Can its on-call team answer a page without paging two other teams?

Three "yes" answers justify extraction. One "yes" with a shared database is a distributed monolith — the worst of both models.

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

### Communication

| Style | Use when | Cost |
| --- | --- | --- |
| REST/HTTP | Simple request-response | Chatty and timeouts |
| gRPC | Internal typed calls, streaming | Browser friction |
| Events | Decoupling and fan-out | Eventual consistency |
| Queues | Work distribution and bursts | Duplicate delivery |

Synchronous calls are easier to reason about but couple availability. Asynchronous events decouple but introduce eventual consistency, duplicates, and ordering concerns.

The rule that keeps this honest: **synchronous for questions, asynchronous for facts**. "What is the price of SKU-1 right now?" is a question and belongs in a call with a deadline. "This order was paid" is a fact and belongs in an event.

### Deadline propagation

Every inbound request gets a budget — say 800 ms at the edge. Each downstream call receives what is left, minus a margin:

| Hop | Budget | Timeout |
| --- | --- | --- |
| Edge to checkout | 800 ms | 800 ms |
| Checkout to inventory | 300 ms | 250 ms |
| Inventory to pricing | 150 ms | 120 ms |
| Pricing to currency rates | 80 ms | 60 ms, or a cached fallback |

Without propagation, each hop invents its own timeout, the totals exceed the client's patience, and the client aborts while the server keeps working — burning capacity on responses nobody will read.

### Sagas and compensation

A saga is a sequence of local transactions with compensating actions for failures. Example: reserve inventory, charge payment, create shipment; if payment fails, release inventory.

- **Choreography** — services react to events. Simple, but flow is implicit.
- **Orchestration** — a coordinator drives steps. Explicit, but a central component.

Every step must be idempotent, and the saga must persist its state so it can resume after a crash.

```mermaid title="Saga with a compensating step"
sequenceDiagram
  participant O as Orchestrator
  participant I as Inventory
  participant P as Payments
  participant S as Shipping
  O->>I: reserve order 42
  I-->>O: reserved
  O->>P: charge order 42
  P-->>O: declined
  O->>I: release order 42
  I-->>O: released
  O->>O: mark saga failed and notify
```

The compensation is not a rollback. It is a new forward action that undoes the business effect, and it can fail too — which is why the saga state machine needs a `compensating` state, retries, and an operator-visible stuck list.

### CQRS and event sourcing

- **CQRS** separates writes from reads. It fits complex domains and read-heavy projections, but adds synchronization and eventual consistency.
- **Event sourcing** stores the event log as the source of truth and derives state by replay. It gives a full audit trail and temporal queries, but requires versioning, snapshots, and projection rebuilds.

Do not adopt either pattern for a simple CRUD app. They are tools for specific consistency and audit requirements.

### Resilience primitives

- **Timeouts** — never wait forever.
- **Retries** — only for transient failures, with exponential backoff and jitter.
- **Circuit breaker** — stop calling a failing dependency and fail fast.
- **Bulkhead** — isolate resource pools so one dependency cannot exhaust everything.
- **Idempotency** — retries and duplicate events must be safe.

Retry budgets matter more than retry counts. If each of three hops retries three times, one client request can become 27 backend requests, and the retry storm arrives exactly when the dependency is weakest. Cap retries at one hop, use jitter, and let the breaker remove the hopeless calls.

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

A per-process breaker gives per-process protection. With 40 pods, 5 failures each means 200 failures before the system as a whole stops hammering the dependency; that is usually acceptable, but it is not a global circuit. Global breakers need shared state and a gossip or control-plane path, which is a different design decision.

## Implementation

The same checkout hop in both frameworks: a deadline, a breaker, and a fallback that keeps the feature degraded instead of failing.

```ts tab="Express" group="checkout" groupTitle="A resilient downstream call"
import express from "express";
import { CircuitBreaker } from "./resilience/breaker";

const breaker = new CircuitBreaker(20, 30_000);
export const app = express();

app.post("/api/v1/checkout", async (req, res) => {
  try {
    const response = await breaker.run(() =>
      fetch(`${process.env.INVENTORY_URL}/reserve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderId: req.body.orderId, items: req.body.items }),
        // Deadline for this hop only; the client budget is the outer limit.
        signal: AbortSignal.timeout(250),
      })
    );

    if (!response.ok) {
      // 4xx is the caller's problem; never retry it.
      return res.status(409).json({ error: { code: "inventory_conflict" } });
    }

    return res.status(201).json({ status: "reserved" });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return res.status(503).json({ error: { code: "inventory_timeout" }, retryAfter: 2 });
    }

    if (error instanceof Error && error.message === "CIRCUIT_OPEN") {
      // Fail fast with a degraded path instead of queuing behind a dead service.
      return res.status(503).json({ error: { code: "inventory_unavailable" }, retryAfter: 10 });
    }

    throw error;
  }
});
```

```ts tab="NestJS" group="checkout"
import { HttpService } from "@nestjs/axios";
import { HttpException, Injectable } from "@nestjs/common";
import { firstValueFrom, timeout } from "rxjs";
import { CircuitBreaker } from "./resilience/breaker";

@Injectable()
export class InventoryClient {
  private readonly breaker = new CircuitBreaker(20, 30_000);

  constructor(private readonly http: HttpService) {}

  async reserve(orderId: string, items: string[]) {
    return this.breaker.run(async () => {
      const response = await firstValueFrom(
        this.http
          .post(`${process.env.INVENTORY_URL}/reserve`, { orderId, items })
          .pipe(timeout(250))
      );
      return response.data;
    });
  }
}

@Injectable()
export class CheckoutService {
  constructor(private readonly inventory: InventoryClient) {}

  async checkout(orderId: string, items: string[]) {
    try {
      await this.inventory.reserve(orderId, items);
      return { status: "reserved" as const };
    } catch (error) {
      // Map a dependency failure to a stable, retryable API error code.
      throw new HttpException(
        { error: { code: "inventory_unavailable", retryAfter: 5 } },
        503
      );
    }
  }
}
```

```ts tab="Orchestration" group="saga" groupTitle="Saga as an explicit state machine"
import { Pool } from "pg";

const db = new Pool({ connectionString: process.env.DATABASE_URL });

type SagaState = "started" | "reserved" | "charged" | "compensating" | "failed" | "completed";

export async function advanceSaga(sagaId: string) {
  // Claim the row for 30 seconds so two workers cannot advance the same saga.
  const { rows } = await db.query(
    `UPDATE sagas
        SET locked_until = now() + interval '30 seconds'
      WHERE id = $1
        AND state NOT IN ('completed', 'failed')
        AND (locked_until IS NULL OR locked_until < now())
      RETURNING id, state, payload`,
    [sagaId]
  );

  const saga = rows[0];
  if (!saga) return;

  try {
    switch (saga.state as SagaState) {
      case "started":
        await reserveInventory(saga.payload);
        await setState(sagaId, "reserved");
        break;

      case "reserved":
        await chargePayment(saga.payload);
        await setState(sagaId, "charged");
        break;

      case "charged":
        await createShipment(saga.payload);
        await setState(sagaId, "completed");
        break;

      case "compensating":
        // Compensation is a forward action and can fail; retry it like any step.
        await releaseInventory(saga.payload);
        await setState(sagaId, "failed");
        break;
    }
  } catch (error) {
    const terminal = isPermanent(error);
    await db.query(
      `UPDATE sagas SET state = $2, last_error = $3, attempts = attempts + 1 WHERE id = $1`,
      [sagaId, terminal ? "compensating" : saga.state, String(error)]
    );
  }
}

async function setState(sagaId: string, state: SagaState) {
  await db.query(`UPDATE sagas SET state = $2, updated_at = now() WHERE id = $1`, [
    sagaId,
    state,
  ]);
}
```

```ts tab="Choreography" group="saga"
// Each service reacts to events; the workflow lives in the topology, not a coordinator.
import { consumer } from "./events";

consumer.subscribe("order.placed", async (event) => {
  const reserved = await reserveInventory(event.orderId, event.items);

  if (!reserved) {
    // Compensation is triggered by publishing the failure, not by a call stack.
    await producer.send({
      topic: "inventory.events.v1",
      messages: [{ key: event.orderId, value: JSON.stringify({ type: "inventory.rejected", orderId: event.orderId }) }],
    });
    return;
  }

  await producer.send({
    topic: "inventory.events.v1",
    messages: [{ key: event.orderId, value: JSON.stringify({ type: "inventory.reserved", orderId: event.orderId }) }],
  });
});
```

Orchestration is easier to reason about and to inspect; choreography has fewer moving parts but the flow only exists in the wiring. Most systems start with choreography because it is less code, and move the critical money path to orchestration once the first stuck saga appears.

> [!WARNING]
> A retry without idempotency is a duplicate side effect with extra steps. If `chargePayment` succeeds but the response is lost, the retry charges again. Every saga step needs either an idempotency key sent to the provider or a state check (`SELECT ... WHERE state = 'reserved' FOR UPDATE`) before the side effect. "At-least-once" is the delivery model you actually have; "exactly-once" must be built in the handler.

## Deployment and operations

- **Docker** packages a service and its runtime.
- **Kubernetes** schedules containers, provides service discovery, and rolls out versions.
- **Service mesh** adds mTLS, retries, and traffic splitting at the network layer.
- **Distributed tracing** follows one request across services; correlate logs with trace ids.
- **Metrics and logs** need a shared schema, retention policy, and alert ownership.

Beyond that baseline:

- **One contract per service, versioned.** Breaking an event schema is a data migration, not a deploy.
- **Readiness separate from liveness.** A service that lost its database should leave the load balancer, not restart in a loop.
- **Deploy with canaries.** Route 5 % of traffic, compare error rate and p99, then widen.
- **Keep a runbook per service** with the dependency list, the dashboards, and the rollback command.
- **Own the consumer lag.** An event-driven service is only healthy if its consumers keep up.

## Bottlenecks

- **Synchronous chain depth.** Each hop multiplies latency and lowers availability.
- **Connection pool saturation.** The failure mode of a slow dependency is a full pool, not a slow query.
- **Retry storms.** Three hops with three retries each can multiply load by 27.
- **Event backlog.** A slow consumer turns into hours of lag and stale projections.
- **Shared database.** Every service on one primary reintroduces the monolith's coupling.
- **Chatty contracts.** An endpoint that needs six calls to render one screen.
- **Schema drift.** Producers and consumers on different event versions.
- **Saga stuck states.** Compensations that fail without an operator queue.
- **Trace sampling.** Full sampling at 12,000 rps costs more than the services.
- **Gateway as a chokepoint.** Auth, quota, and routing in one tier with no fail-open strategy.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Microservices | Independent deploys | Network and operational complexity |
| Events | Decoupling | Eventual consistency |
| Saga | Cross-service correctness | Compensation logic |
| CQRS | Read/write optimization | Synchronization |
| Event sourcing | Audit and replay | Versioning and snapshots |
| Circuit breaker | Fast failure | Tuning thresholds per dependency |
| Aggressive timeouts | Protects the caller | More false failures on slow tails |
| Global breaker | Protects the dependency | Coordination and shared state |
| Choreography | Less coupling, less code | Implicit flow |
| Orchestration | Explicit, inspectable | A central component to own |

## Common mistakes

- Splitting by technical layer instead of business capability.
- Sharing a database between services.
- Retrying without idempotency.
- Using events where a synchronous call is simpler.
- Adding distributed tracing after an incident instead of before.
- Setting timeouts longer than the caller's own deadline.
- Retrying a `4xx` that will never succeed.
- Compensating with a "rollback" call that assumes the original step never happened.
- Treating an event as a command and expecting ordering across partitions.
- Sizing connection pools per pod without multiplying by the pod count against a shared database.
- Letting one slow dependency and one shared pool take down unrelated features.

## Metrics to watch

- Request rate, error rate, and p50/p95/p99 latency per service and per dependency call.
- Timeout rate, retry rate, and retry success ratio per dependency.
- Circuit breaker state transitions and time spent open.
- Connection pool utilization, wait time, and rejections.
- Consumer lag and event age per topic and consumer group.
- Saga outcomes: completed, failed, compensating, and stuck beyond a threshold.
- Trace-derived critical path latency; which hop dominates the request.
- Deploy error-budget burn per service, compared with the pre-deploy baseline.
- Cross-zone and cross-region call share, which explains a large part of the tail.

## Key takeaways

- Boundaries should follow ownership, data, and release cadence.
- Synchronous calls couple availability; events decouple but complicate consistency.
- Sagas, CQRS, and event sourcing are targeted tools, not defaults.
- Timeouts, retries, breakers, and tracing are baseline resilience.
- Propagate a deadline; every hop must fit inside the caller's budget.
- Every retried step and every consumed event needs idempotency, not good intentions.

## Next

Read [Computer networking fundamentals](/topics/networking-fundamentals) for the layer beneath every service call.
