---
title: Design a payment processing system
summary: Payment intents, a state machine, idempotency keys, a double-entry ledger, the outbox pattern, webhooks, reconciliation, and dual database models.
difficulty: advanced
topic: design-a-payment-processing-system
catalogTracks: [backend-system-design]
tags: [system-design, hld, payments, ledger, idempotency, outbox, postgresql, mongodb]
objectives:
  - Model the payment lifecycle as an explicit state machine
  - Make retries safe with idempotency keys and unique constraints
  - Record money movement with a double-entry ledger
  - Reconcile provider webhooks without double-crediting or losing events
---

## Overview

A payment system accepts money, moves it between accounts, and records what happened. Interviewers care about correctness under retries, provider timeouts, duplicate webhooks, and partial failures. A payment system that is fast but occasionally credits an account twice is worse than a slower system that is boringly correct.

This walkthrough designs a payment intent API, a state machine, a double-entry ledger, and an event-driven integration with an external provider.

## Functional requirements

- Create a payment intent for an order.
- Authorize, capture, cancel, and refund payments.
- Support partial captures and partial refunds.
- Record every money movement in an immutable ledger.
- Receive provider webhooks and reconcile provider state.
- Expose payment status and a full event history.
- Make client retries idempotent.

## Non-functional targets

| Property | Target | Consequence |
| --- | --- | --- |
| Correctness | No double charge or double credit | Idempotency keys, unique constraints, ledger invariants |
| Durability | Every accepted event is stored | Write-ahead persistence before side effects |
| Availability | 99.95% API; provider outages degrade gracefully | Retry and reconciliation paths |
| Latency | p99 < 500 ms for API calls | Provider calls are asynchronous where possible |
| Auditability | Full history for every payment | Append-only events and ledger entries |

## Payment lifecycle

```mermaid title="Payment intent state machine"
stateDiagram-v2
  [*] --> requires_payment_method
  requires_payment_method --> processing: confirm
  processing --> requires_capture: authorized
  processing --> failed: provider declined
  requires_capture --> succeeded: captured
  requires_capture --> canceled: canceled
  succeeded --> refunded: refunded
  succeeded --> partially_refunded: partial refund
  failed --> [*]
  canceled --> [*]
  refunded --> [*]
```

The state machine is the contract. Every transition is validated, persisted, and emitted as an event. A webhook cannot jump a payment from `failed` to `succeeded`; it can only trigger a transition that the state machine allows.

## API design

```http title="Payments API"
POST /api/v1/payment-intents
Idempotency-Key: order-9001-attempt-1
Content-Type: application/json

{ "orderId": "9001", "amount": 12900, "currency": "USD", "customerId": "cus_123" }

201 Created
{ "id": "pi_01HX...", "status": "requires_payment_method", "amount": 12900, "currency": "USD" }

POST /api/v1/payment-intents/pi_01HX.../confirm
Idempotency-Key: confirm-pi_01HX...-1
{ "paymentMethodId": "pm_card_visa" }

200 OK
{ "id": "pi_01HX...", "status": "requires_capture" }

POST /api/v1/payment-intents/pi_01HX.../capture
Idempotency-Key: capture-pi_01HX...-1
{ "amount": 12900 }

200 OK
{ "id": "pi_01HX...", "status": "succeeded" }

POST /webhooks/provider
Stripe-Signature: ...
{ "type": "payment_intent.succeeded", "data": { "id": "pi_provider_123" } }
```

Amounts are integer minor units. Never use floating point for money. The `Idempotency-Key` is required on every non-GET endpoint.

## Data model

### PostgreSQL

```sql title="postgres/payments.sql"
CREATE TABLE payment_intents (
  id                UUID PRIMARY KEY,
  order_id          UUID NOT NULL,
  customer_id       UUID NOT NULL,
  amount_minor      BIGINT NOT NULL CHECK (amount_minor > 0),
  captured_minor    BIGINT NOT NULL DEFAULT 0,
  refunded_minor    BIGINT NOT NULL DEFAULT 0,
  currency          CHAR(3) NOT NULL,
  status            TEXT NOT NULL,
  provider_intent_id TEXT UNIQUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE payment_events (
  id           BIGSERIAL PRIMARY KEY,
  payment_id   UUID NOT NULL REFERENCES payment_intents (id),
  event_type   TEXT NOT NULL,
  payload      JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
  id           BIGSERIAL PRIMARY KEY,
  payment_id   UUID NOT NULL REFERENCES payment_intents (id),
  account      TEXT NOT NULL,
  direction    TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency     CHAR(3) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE idempotency_keys (
  key          TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  response     JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE outbox (
  id           BIGSERIAL PRIMARY KEY,
  aggregate_id UUID NOT NULL,
  event_type   TEXT NOT NULL,
  payload      JSONB NOT NULL,
  published_at TIMESTAMPTZ
);

CREATE INDEX outbox_unpublished_idx ON outbox (id) WHERE published_at IS NULL;
```

The ledger invariant is that the sum of debits equals the sum of credits for every payment. Enforce it with a check inside the same transaction that writes the entries, or with a nightly invariant job.

### MongoDB

```ts title="mongo/payment-event.model.ts"
import { Schema, model } from "mongoose";

const PaymentEventSchema = new Schema(
  {
    paymentId: { type: String, required: true, index: true },
    eventType: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    providerEventId: { type: String, unique: true, sparse: true },
    occurredAt: { type: Date, default: Date.now },
  },
  { collection: "payment_events" }
);

PaymentEventSchema.index({ paymentId: 1, occurredAt: 1 });

export const PaymentEvent = model("PaymentEvent", PaymentEventSchema);
```

MongoDB works well as an append-only event store or webhook log. Keep the authoritative balances and ledger in PostgreSQL unless you have a strong reason to do otherwise; relational constraints and transactions are valuable for money.

## Architecture

```mermaid title="Payment platform architecture"
flowchart TD
  Client[Client] --> API[Payments API]
  API --> DB[(PostgreSQL payments and ledger)]
  API --> Provider[Payment provider]
  Provider --> WH[Webhook receiver]
  WH --> DB
  API --> Outbox[Outbox table]
  Outbox --> Relay[Outbox relay]
  Relay --> Queue[Event queue]
  Queue --> Consumers[Billing and email consumers]
  Recon[Reconciliation job] --> Provider
  Recon --> DB
```

The API writes payment state and an outbox row in one database transaction. A relay publishes outbox rows to the queue later. This avoids the classic dual-write bug where the database commits but the message publish fails.

## Authorize and capture flow

```mermaid title="Authorize, capture, and webhook reconciliation"
sequenceDiagram
  participant C as Client
  participant A as Payments API
  participant D as PostgreSQL
  participant P as Provider
  participant W as Webhook receiver
  C->>A: confirm with idempotency key
  A->>D: lock payment and check state
  A->>P: authorize payment
  P-->>A: authorized
  A->>D: write event and state requires_capture
  A-->>C: 200 requires_capture
  C->>A: capture with idempotency key
  A->>P: capture payment
  P-->>A: captured
  A->>D: ledger entries plus state succeeded
  A-->>C: 200 succeeded
  P->>W: webhook payment_intent.succeeded
  W->>D: insert provider event id unique
  W->>D: reconcile state if needed
```

Webhooks are **at-least-once**. Store the provider event id with a unique constraint, and make the handler idempotent. If the webhook arrives before the API response, the reconciliation handler must be able to advance the state without duplicating ledger entries.

## Idempotency and exactly-once effects

- Require `Idempotency-Key` on all mutating endpoints.
- Store the key, a hash of the request, and the response. On replay, return the stored response if the hash matches; reject if the same key is reused with a different body.
- Use `INSERT ... ON CONFLICT DO NOTHING` or a unique constraint to make duplicate inserts harmless.
- Make ledger writes keyed by `(payment_id, event_type, provider_event_id)` so a replayed event cannot create a second entry.
- Accept **at-least-once delivery** and design **effectively-once** side effects.

## Outbox and reconciliation

The outbox pattern keeps the database and the message broker consistent:

1. In the payment transaction, insert the state change and an `outbox` row.
2. A relay polls unpublished rows, publishes them, and marks them published.
3. Consumers are idempotent and can replay safely.

A reconciliation job compares provider state with local state for payments stuck in `processing` or with a recent webhook gap. Reconciliation is not optional; providers time out, webhooks get lost, and networks partition.

## Failure handling

- **Provider timeout** — keep the payment in `processing`, mark the attempt, and let reconciliation decide. Do not assume failure.
- **Duplicate webhook** — unique `provider_event_id` makes the second insert a no-op.
- **Partial capture** — track `captured_minor` and allow later captures until `amount_minor`.
- **Refund after partial capture** — refund only the captured amount, and write compensating ledger entries.
- **Currency mismatch** — reject at the API boundary; never convert silently.
- **Database failover** — retry the transaction; do not retry a provider call without an idempotency key.

## Security and PCI

- Never store raw card numbers. Use provider tokens.
- Encrypt sensitive fields at rest and restrict access to the ledger.
- Verify webhook signatures and reject unsigned events.
- Log request ids and payment ids, never full card data or secrets.
- Apply least privilege to the reconciliation job; it can read provider state but should not initiate arbitrary refunds.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Synchronous provider call | Immediate status | Timeouts and partial failures |
| Asynchronous provider call | API stays fast | More state and reconciliation |
| Double-entry ledger | Auditable and balanced | More rows and invariants |
| Single ledger table | Simple reporting | Hot partitions at scale |
| Outbox | No lost events | Relay infrastructure and lag |
| MongoDB event store | Flexible event shapes | Weaker relational guarantees |

## Common mistakes

- Using floats for money.
- Treating a provider timeout as a failure and retrying without an idempotency key.
- Writing a webhook handler that is not idempotent.
- Publishing to a queue before the database commit, or after it without an outbox.
- Recording only the final status and losing the event history.

## Key takeaways

- Model payments as a state machine with validated transitions.
- Idempotency keys plus unique constraints make retries safe.
- A double-entry ledger is the audit trail; derive balances from entries, not from mutable totals alone.
- The outbox pattern is how you avoid dual-write inconsistency.
- Reconcile with the provider continuously, not only when something looks broken.

## Next

Read [Design a scalable notification platform](/topics/design-a-scalable-notification-platform) for webhook-driven delivery, and [PostgreSQL transactions and isolation](/topics/acid-properties) for the database mechanics behind the ledger.
