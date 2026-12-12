---
title: Design a payment processing system
summary: Payment intents, a state machine, idempotency keys, a double-entry ledger, the outbox pattern, webhook reconciliation, dual database models, and the failure behavior that keeps money correct under retries.
difficulty: advanced
topic: design-a-payment-processing-system
catalogTracks: [backend-system-design]
tags: [system-design, hld, payments, ledger, idempotency, outbox, postgresql, mongodb, express, nestjs]
objectives:
  - Model the payment lifecycle as an explicit state machine
  - Make retries safe with idempotency keys and unique constraints
  - Record money movement with a double-entry ledger
  - Reconcile provider webhooks without double-crediting or losing events
  - Recognize the failure modes that follow a provider timeout
  - Instrument correctness invariants, not just latency
---

## Overview

A payment system accepts money, moves it between accounts, and records what happened. Interviewers care about correctness under retries, provider timeouts, duplicate webhooks, and partial failures. A payment system that is fast but occasionally credits an account twice is worse than a slower system that is boringly correct.

This walkthrough designs a payment intent API, a state machine, a double-entry ledger, and an event-driven integration with an external provider.

The production scenario in this lesson is checkout for a marketplace that processes about 4,000 payments per second at peak on Black Friday, with a p99 API budget of 500 ms and an authorization success rate that the finance team watches hourly. Two years ago the system recorded a duplicate capture: a provider call timed out after 3 seconds, the client retried, and both requests captured against intents that had already succeeded. The customer was charged twice and refunded by hand three days later. Everything below is shaped by that incident.

## What a payment system does — and what it does not do

A payment system is a state machine plus an append-only record of value movement. Everything else — card data, fraud scoring, settlement — belongs to a provider, a risk vendor, or the finance team.

| A payment system does | Why it matters in production |
| --- | --- |
| Record intent, then drive state transitions | The state machine is the contract every client and webhook obeys |
| Move money as ledger entries, never as balance edits | Debits and credits can be re-derived and audited |
| Make every mutating request idempotent | Clients, load balancers, and mobile SDKs all retry |
| Persist before calling the provider | A crash after the call must leave a recoverable record |
| Treat provider timeouts as unknown, not failed | The provider may have authorized even when the response was lost |
| Publish events through an outbox | Billing and email cannot see a state that was never committed |
| Reconcile continuously | Webhooks get lost, delayed, and replayed |
| Keep an immutable event history | Disputes and refunds need the timeline, not the final row |

| A payment system does not do by itself | Use instead |
| --- | --- |
| Store or transmit raw card numbers | Provider tokenization and hosted fields |
| Decide whether a transaction is fraud | A risk engine plus provider radar rules |
| Guarantee the provider will not lose a request | Reconciliation and idempotent provider keys |
| Move money between bank accounts | The provider's settlement and payout APIs |
| Provide exactly-once delivery to consumers | At-least-once transport plus idempotent consumers |
| Replace a general ledger for accounting | The finance system, fed from the same ledger entries |
| Currency conversion at a fair rate | An FX service with an explicit quoted rate |
| Handle tax calculation | A tax service keyed by jurisdiction and product |

> [!INFO]
> "Exactly once" is not a transport property you can buy. What you can build is an **effectively-once** effect: at-least-once delivery, a deterministic key per business event, and a unique constraint that makes the second application a no-op. Every payment guarantee in this lesson is that pattern wearing a different hat.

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

Two transitions deserve special care in review. `processing` has no outgoing edge to `failed` on a timeout, because a timeout is `unknown`. And `partially_refunded` must remain open for further refunds, which means the refund path reads `captured_minor - refunded_minor` inside the same transaction that writes the ledger entries.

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

The key is scoped to the endpoint and the authenticated caller, and it is stored with a hash of the request body:

| Situation | Response |
| --- | --- |
| New key | Execute, store the result, return it |
| Same key, same body, original still running | `409 Conflict` with a retry hint, or wait on the stored lock |
| Same key, same body, original finished | Replay the stored response byte for byte |
| Same key, different body | `422 Unprocessable Entity`, and page the caller's team |

## How it works

The write path is one database transaction around one provider call, and the ordering is the design:

1. **Reserve the idempotency key** in a short transaction. Insert `(key, request_hash)`; a unique violation means a concurrent duplicate, so wait or return `409`.
2. **Lock and validate.** `SELECT ... FOR UPDATE` the payment row, check the current status against the state machine, and reject illegal transitions before touching the provider.
3. **Call the provider** with a provider-side idempotency key so a retry of the same logical operation is deduplicated on both sides.
4. **Commit the state change, the event, the ledger entries, and an outbox row** in one transaction. If any part fails, none of it is visible.
5. **Relay the outbox** to the event stream and mark rows published. Consumers are idempotent and can replay.
6. **Reconcile** anything stuck in `processing` by asking the provider what actually happened.

```mermaid title="Where the transaction boundary sits"
flowchart TD
  R[Client request with idempotency key] --> K[(Idempotency table)]
  K -->|new key| L[Lock payment row]
  K -->|replay| S[Return stored response]
  L --> V{Transition legal}
  V -->|no| E[409 or 422]
  V -->|yes| P[Provider call with provider key]
  P -->|authorized declined timeout| T[Single database transaction]
  T --> TS[State and event]
  T --> TL[Ledger entries]
  T --> TO[Outbox row]
  TO --> Q[Event stream]
```

> [!WARNING]
> A provider timeout is not a failure. The provider may have authorized and the response may have been lost in transit. Marking the payment `failed` on timeout and telling the customer to try again is how duplicate charges happen. Keep it in `processing`, then reconcile.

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
  P->>W: webhook payment_intent_succeeded
  W->>D: insert provider event id unique
  W->>D: reconcile state if needed
```

Webhooks are **at-least-once**. Store the provider event id with a unique constraint, and make the handler idempotent. If the webhook arrives before the API response, the reconciliation handler must be able to advance the state without duplicating ledger entries.

## Data model

Money state belongs in a relational database. The second tab exists because event and webhook payloads are genuinely document-shaped, and a team that already runs MongoDB will ask.

```sql tab="PostgreSQL" group="payment-model" groupTitle="Payment state, ledger, and idempotency"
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

```ts tab="MongoDB" group="payment-model"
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

The ledger invariant is that the sum of debits equals the sum of credits for every payment. Enforce it with a check inside the same transaction that writes the entries, or with a nightly invariant job.

MongoDB works well as an append-only event store or webhook log. Keep the authoritative balances and ledger in PostgreSQL unless you have a strong reason to do otherwise; relational constraints and transactions are valuable for money.

| Data | PostgreSQL | MongoDB |
| --- | --- | --- |
| Authoritative balances | Ledger rows plus a checked totals column | Avoid; transactions across documents are weaker |
| Event history | `payment_events` with `JSONB` payload | Append-only collection, natural fit |
| Webhook dedupe | Unique `(provider_event_id)` column | Unique sparse index on `providerEventId` |
| Idempotency records | `idempotency_keys` with a TTL cleanup job | TTL index, but no transactional replay guarantee |
| Ledger invariant | Deferred constraint or invariant job | Application check plus nightly reconciliation |

## Endpoint implementation

The confirm endpoint is where the idempotency key, the row lock, and the state machine meet. The lock is not optional: two concurrent confirms on the same intent must not both call the provider.

```ts tab="Express" group="payment-endpoint" groupTitle="Idempotent confirm with a row lock"
import { Router } from "express";

const router = Router();

router.post("/api/v1/payment-intents/:id/confirm", async (request, response) => {
  const key = request.header("idempotency-key");
  if (!key) return response.status(400).json({ error: "idempotency_key_required" });

  const requestHash = hashBody(request.body);

  // Reserve the key first: a concurrent retry sees the row and backs off.
  const reserved = await idempotency.reserve(key, requestHash);
  if (reserved.replay) return response.status(200).json(reserved.response);
  if (reserved.conflict) return response.status(422).json({ error: "key_reused" });
  if (reserved.inFlight) return response.status(409).json({ error: "in_progress" });

  try {
    const result = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `SELECT status, amount_minor, currency, provider_intent_id
           FROM payment_intents
          WHERE id = $1
            FOR UPDATE`,
        [request.params.id]
      );

      const payment = rows[0];
      if (!payment) throw new NotFoundError();
      if (payment.status !== "requires_payment_method") {
        throw new IllegalTransitionError(payment.status, "processing");
      }

      // The provider key is derived from the payment, not from a random id,
      // so a retried confirm is deduplicated on the provider side too.
      const authorization = await provider.authorize({
        amountMinor: payment.amount_minor,
        currency: payment.currency,
        paymentMethodId: request.body.paymentMethodId,
        idempotencyKey: `confirm:${request.params.id}`,
      });

      await tx.query(
        `UPDATE payment_intents
            SET status = $2, provider_intent_id = $3, updated_at = now()
          WHERE id = $1`,
        [request.params.id, "requires_capture", authorization.providerIntentId]
      );

      await tx.query(
        `INSERT INTO payment_events (payment_id, event_type, payload)
         VALUES ($1, 'payment.authorized', $2)`,
        [request.params.id, authorization]
      );

      return { id: request.params.id, status: "requires_capture" };
    });

    await idempotency.complete(key, result);
    return response.status(200).json(result);
  } catch (error) {
    // A declined authorization is a real outcome, not a retryable failure.
    if (error instanceof DeclinedError) {
      await idempotency.complete(key, { status: "failed", code: error.code });
      return response.status(402).json({ status: "failed", code: error.code });
    }

    await idempotency.release(key); // a timeout stays unknown; let the client retry
    throw error;
  }
});
```

```ts tab="NestJS" group="payment-endpoint"
import {
  Body,
  ConflictException,
  Controller,
  Headers,
  Param,
  Post,
  UnprocessableEntityException,
} from "@nestjs/common";

@Controller("api/v1/payment-intents")
export class PaymentIntentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly idempotency: IdempotencyService
  ) {}

  @Post(":id/confirm")
  async confirm(
    @Param("id") id: string,
    @Headers("idempotency-key") key: string,
    @Body() body: { paymentMethodId: string }
  ) {
    if (!key) throw new BadRequestException("idempotency_key_required");

    const reserved = await this.idempotency.reserve(key, hashBody(body));
    if (reserved.replay) return reserved.response;
    if (reserved.conflict) throw new UnprocessableEntityException("key_reused");
    if (reserved.inFlight) throw new ConflictException("in_progress");

    try {
      const result = await this.payments.confirm(id, body.paymentMethodId);
      await this.idempotency.complete(key, result);
      return result;
    } catch (error) {
      await this.idempotency.release(key);
      throw error;
    }
  }
}
```

The service holds the transaction and the provider call. Keeping the controller thin matters here because the same confirm logic is called by the reconciliation job, and duplicating it is how the two paths drift.

## Ledger posting

Balances are a derived value. If you update a balance directly and lose the entry, you cannot explain the number to an auditor or to a customer.

```sql tab="Naive" group="ledger-posting" groupTitle="Moving money with and without a ledger"
-- Direct balance edit: no counterpart entry, no currency guard, no audit trail,
-- and no way to prove the sum of the system still balances.
UPDATE accounts
   SET balance = balance + 129.00
 WHERE id = 'merchant_1';
```

```sql tab="Double-entry" group="ledger-posting"
BEGIN;

-- Lock the payment so two captures cannot both read the same captured_minor.
SELECT amount_minor, captured_minor, refunded_minor, currency, status
  FROM payment_intents
 WHERE id = $1
   FOR UPDATE;

-- Every movement debits one account and credits another for the same amount.
INSERT INTO ledger_entries (payment_id, account, direction, amount_minor, currency)
VALUES
  ($1, 'customer_receivable', 'debit',  $2, $3),
  ($1, 'merchant_payable',    'credit', $2, $3);

-- Totals are maintained in the same transaction as the entries they summarize.
UPDATE payment_intents
   SET captured_minor = captured_minor + $2,
       status = CASE
                  WHEN captured_minor + $2 = amount_minor THEN 'succeeded'
                  ELSE 'requires_capture'
                END,
       updated_at = now()
 WHERE id = $1
   AND captured_minor + $2 <= amount_minor;

INSERT INTO outbox (aggregate_id, event_type, payload)
VALUES ($1, 'payment.captured', $4);

COMMIT;
```

The `AND captured_minor + $2 <= amount_minor` predicate is a second guard against over-capture. Belt and braces: the row lock serializes the writers, and the predicate makes an over-capture fail closed if the lock is ever weakened by a future refactor.

> [!WARNING]
> Never derive an account balance by summing the ledger on the request path. Summation is correct but grows with history; a 3-year-old merchant with 40 million entries turns every read into a slow aggregate. Keep a materialized balance updated in the same transaction as the entries, and run a nightly job that recomputes it from the ledger and alerts on any difference.

## Idempotency and exactly-once effects

- Require `Idempotency-Key` on all mutating endpoints.
- Store the key, a hash of the request, and the response. On replay, return the stored response if the hash matches; reject if the same key is reused with a different body.
- Use `INSERT ... ON CONFLICT DO NOTHING` or a unique constraint to make duplicate inserts harmless.
- Make ledger writes keyed by `(payment_id, event_type, provider_event_id)` so a replayed event cannot create a second entry.
- Accept **at-least-once delivery** and design **effectively-once** side effects.
- Put a TTL on idempotency records, longer than your longest client retry window. Twenty-four hours is a common choice; a week is safer for mobile clients that retry after a reconnect.

## Outbox and reconciliation

The outbox pattern keeps the database and the message broker consistent:

1. In the payment transaction, insert the state change and an `outbox` row.
2. A relay polls unpublished rows, publishes them, and marks them published.
3. Consumers are idempotent and can replay safely.

A reconciliation job compares provider state with local state for payments stuck in `processing` or with a recent webhook gap. Reconciliation is not optional; providers time out, webhooks get lost, and networks partition.

```ts tab="Naive" group="reconciliation" groupTitle="Reconciliation, naive versus windowed"
// Pulls every row still marked processing, every minute, with no bound.
// On a bad day this is a full-table scan plus one provider call per row,
// and the provider rate limit turns the fix into a second outage.
async function reconcileNaive() {
  const { rows } = await db.query(
    `SELECT id, provider_intent_id FROM payment_intents WHERE status = 'processing'`
  );

  for (const row of rows) {
    const remote = await provider.retrievePaymentIntent(row.provider_intent_id);
    await applyProviderState(row.id, remote);
  }
}
```

```ts tab="Production" group="reconciliation"
const STALE_AFTER_MS = 60_000;
const BATCH = 200;

// Only rows that have been unknown for longer than the provider timeout,
// read in bounded pages, with a concurrency cap against the provider.
async function reconcileWindow(cursor: string | null) {
  const { rows } = await db.query(
    `SELECT id, provider_intent_id, updated_at
       FROM payment_intents
      WHERE status = 'processing'
        AND updated_at < now() - ($1 || ' milliseconds')::interval
        AND ($2::uuid IS NULL OR id > $2)
      ORDER BY id
      LIMIT $3`,
    [STALE_AFTER_MS, cursor, BATCH]
  );

  await mapWithConcurrency(rows, 5, async (row) => {
    const remote = await provider.retrievePaymentIntent(row.provider_intent_id);

    if (remote.status === "requires_capture" || remote.status === "succeeded") {
      // Reuse the same transition path as the API, so ledger entries and
      // events are written exactly as they would be on the happy path.
      await payments.applyAuthorized(row.id, remote, "reconciliation");
    } else if (remote.status === "canceled") {
      await payments.applyFailed(row.id, remote, "reconciliation");
    }
    // Anything else stays unknown; the next pass retries.
  });

  return rows.at(-1)?.id ?? null;
}
```

The reconciliation job must be **safe to run twice** and must share the transition code with the API. A second, hand-written state update inside the reconciler is the most common source of divergent ledger entries.

## Failure handling

- **Provider timeout** — keep the payment in `processing`, mark the attempt, and let reconciliation decide. Do not assume failure.
- **Duplicate webhook** — unique `provider_event_id` makes the second insert a no-op.
- **Partial capture** — track `captured_minor` and allow later captures until `amount_minor`.
- **Refund after partial capture** — refund only the captured amount, and write compensating ledger entries.
- **Currency mismatch** — reject at the API boundary; never convert silently.
- **Database failover** — retry the transaction; do not retry a provider call without an idempotency key.

| Failure | State after | Recovery |
| --- | --- | --- |
| Provider returns decline | `failed` | Terminal; the client chooses another method |
| Provider returns `5xx` | `processing` | Retry with the same provider key |
| Provider times out | `processing` | Reconciler reads the real status |
| Webhook lost | `processing` or `requires_capture` | Reconciler fills the gap |
| Webhook duplicated | Unchanged | Unique provider event id absorbs it |
| API crashes after commit | Correct state | Outbox relay still publishes |
| API crashes before commit | Previous state | Client retries with the same key |

## Security and PCI

- Never store raw card numbers. Use provider tokens.
- Encrypt sensitive fields at rest and restrict access to the ledger.
- Verify webhook signatures and reject unsigned events.
- Log request ids and payment ids, never full card data or secrets.
- Apply least privilege to the reconciliation job; it can read provider state but should not initiate arbitrary refunds.
- Give refunds their own authorization path and an explicit approval limit; a compromised admin session must not be able to refund a year of revenue.

## Production notes

- **Deploy order.** Run the database migration before the code that needs it, and make both directions compatible for one release. A payment schema change is a rolling deploy with old and new pods writing the same table.
- **Backfills are read-only first.** Recompute `captured_minor` from the ledger in a shadow column, compare, then switch reads. Never mutate money columns in a batch update without a diff report.
- **Provider credentials rotate.** Support two active API keys per provider and switch with a config change, not a deploy.
- **Webhook endpoints get replayed.** Providers replay events after an outage. Keep the handler cheap, deduplicated, and allowed to return `202` for an event that is already applied.
- **Clock discipline.** Store provider timestamps alongside your own. Correlation in an incident review is impossible when the only timestamp is yours.
- **Kill switch.** A per-provider and per-route switch that stops new authorizations while leaving captures and refunds available has saved more incidents than any retry policy.

## Bottlenecks

- **Row lock contention.** Every capture on one payment holds `FOR UPDATE`. Payments are independent, so the contention is per-row; a hot merchant with many concurrent operations on one order is the case to watch.
- **Provider latency and rate limits.** The provider is the slowest dependency in the request. p99 provider latency sets the API p99 unless you make authorization asynchronous.
- **Outbox relay lag.** A single-threaded relay becomes the ceiling for downstream consumers. Batch publishes and monitor the age of the oldest unpublished row.
- **Ledger table growth.** Entries are append-only forever. Partition by month and keep the hot partition's indexes in memory.
- **Idempotency table bloat.** Every retry writes a row. TTL cleanup, and an index on the key only.
- **Reconciliation cost.** A wide scan of `processing` rows competes with production traffic. Run it on a read replica for the scan and write only the transitions.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Synchronous provider call | Immediate status | Timeouts and partial failures |
| Asynchronous provider call | API stays fast | More state and reconciliation |
| Double-entry ledger | Auditable and balanced | More rows and invariants |
| Single ledger table | Simple reporting | Hot partitions at scale |
| Materialized balances | Fast reads | Must be recomputed and verified |
| Outbox | No lost events | Relay infrastructure and lag |
| MongoDB event store | Flexible event shapes | Weaker relational guarantees |
| Provider-side idempotency | Dedupe across retries | Depends on provider support and key scope |
| Reconciliation polling | Catches lost webhooks | Provider load and eventual consistency |

## Common mistakes

- Using floats for money.
- Treating a provider timeout as a failure and retrying without an idempotency key.
- Writing a webhook handler that is not idempotent.
- Publishing to a queue before the database commit, or after it without an outbox.
- Recording only the final status and losing the event history.
- Locking the payment row and then calling the provider while holding the lock longer than necessary.
- Letting the reconciler write state through a second code path.
- Summing the whole ledger to render a balance.
- Reusing an idempotency key across endpoints, so a confirm replay collides with a capture.
- Trusting a webhook signature comparison with `===` instead of a timing-safe comparison.

## Metrics to watch

| Metric | Why it matters |
| --- | --- |
| Authorization success rate by provider | The first number finance asks for during an incident |
| Provider p99 latency and timeout rate | Distinguishes your slowness from the provider's |
| Payments stuck in `processing` older than 5 minutes | The reconciliation backlog and a duplicate-charge risk |
| Reconciliation drift count | Rows where local and provider state disagree |
| Ledger imbalance count | Must be exactly zero; anything else is a paging alert |
| Outbox lag and unpublished row age | Downstream consumers are behind |
| Webhook lag and duplicate rate | Callback delivery health |
| Idempotency replay and conflict rates | Client behavior and key-scoping bugs |
| Api p99 by endpoint | The user-visible budget for confirm and capture |

Alert with no threshold on ledger imbalance: any nonzero value is a correctness incident. Alert on stuck payments, reconciliation drift, and outbox age. Ticket on elevated timeout rate without state divergence.

## Key takeaways

- Model payments as a state machine with validated transitions.
- Idempotency keys plus unique constraints make retries safe.
- A double-entry ledger is the audit trail; derive balances from entries, not from mutable totals alone.
- The outbox pattern is how you avoid dual-write inconsistency.
- Reconcile with the provider continuously, not only when something looks broken.
- A timeout is an unknown outcome, not a failure; the state machine must be able to express that.

## Next

Read [Design a scalable notification platform](/topics/design-a-scalable-notification-platform) for webhook-driven delivery, and [PostgreSQL transactions and isolation](/topics/acid-properties) for the database mechanics behind the ledger. For the failure modes this design guards against, see [Duplicate requests](/topics/duplicate-requests) and [Data loss risk](/topics/data-loss-risk).
