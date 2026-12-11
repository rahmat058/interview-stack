---
title: Design a scalable notification platform
summary: Fan-out, queues, channel workers, preferences, idempotency, retries with backoff, and PostgreSQL plus MongoDB delivery models.
difficulty: advanced
topic: design-a-scalable-notification-platform
catalogTracks: [backend-system-design]
tags: [system-design, hld, notifications, queues, fan-out, postgresql, mongodb]
objectives:
  - Separate the notification intent from per-channel delivery attempts
  - Choose fan-out on write versus fan-out on read
  - Design idempotent retries and a dead-letter path
  - Model preferences and delivery state in both PostgreSQL and MongoDB
---

## Overview

A notification platform accepts a request such as "notify user 42 about order 9001" and delivers it over email, SMS, push, or in-app channels. The platform must not lose the intent, must not spam users, must retry transient provider failures, and must expose delivery status.

The core design move is to split the **notification** (what the user should receive) from the **delivery attempt** (one provider call on one channel). That split makes retries, idempotency, and observability tractable.

## Functional requirements

- Accept notification requests from internal services.
- Deliver over email, SMS, push, and in-app channels.
- Respect per-user channel preferences and quiet hours.
- Template messages with variables.
- Retry transient failures and stop on permanent failures.
- Expose delivery status and provider responses.
- Suppress duplicates caused by request retries.

## Non-functional targets

| Property | Target | Consequence |
| --- | --- | --- |
| Throughput | 10M notifications/day, 5k/s peak | Queue-based, horizontally scaled workers |
| Duplicate rate | Effectively zero for the same event | Idempotency keys at the API boundary |
| Latency | Email p95 < 30 s, push p95 < 5 s | Separate queues per channel |
| Durability | Accepted notifications are never lost | Persist before acknowledging |
| Isolation | A slow provider cannot block other channels | One queue and worker pool per channel |

## Capacity estimates

| Metric | Estimate | Reasoning |
| --- | --- | --- |
| Intents | ~115/s average | 10M per day |
| Deliveries | ~230/s average | Some intents fan out to multiple channels |
| Peak queue depth | ~500k | Provider outage plus retry backlog |
| Storage | ~50 GB/year | Intent plus delivery documents |
| Retention | 90 days hot, 1 year cold | Support and audit needs |

## API design

```http title="Notification API"
POST /api/v1/notifications
Idempotency-Key: order-9001-shipped
Content-Type: application/json

{
  "userId": "42",
  "event": "order.shipped",
  "channels": ["email", "push"],
  "template": "order-shipped",
  "data": { "orderId": "9001", "trackingUrl": "https://carrier.example/t/abc" },
  "priority": "normal"
}

202 Accepted
{ "notificationId": "ntf_01HX...", "status": "queued" }

GET /api/v1/notifications/ntf_01HX...
200 OK
{
  "notificationId": "ntf_01HX...",
  "status": "partially_delivered",
  "deliveries": [
    { "channel": "email", "status": "delivered", "attempts": 1 },
    { "channel": "push", "status": "failed", "attempts": 3, "lastError": "token_expired" }
  ]
}
```

The API returns `202` after the intent is durable. It does not wait for provider calls. The idempotency key is scoped to the sender and event so a retried request cannot create a second notification.

## Data model

### PostgreSQL

```sql title="postgres/notifications.sql"
CREATE TABLE notifications (
  id              UUID PRIMARY KEY,
  user_id         UUID NOT NULL,
  event           TEXT NOT NULL,
  template        TEXT NOT NULL,
  payload         JSONB NOT NULL,
  idempotency_key TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'queued',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, event, idempotency_key)
);

CREATE TABLE notification_deliveries (
  id              BIGSERIAL PRIMARY KEY,
  notification_id UUID NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  channel         TEXT NOT NULL,
  provider        TEXT,
  status          TEXT NOT NULL DEFAULT 'pending',
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ,
  last_error      TEXT,
  delivered_at    TIMESTAMPTZ,
  UNIQUE (notification_id, channel)
);

CREATE INDEX deliveries_due_idx
  ON notification_deliveries (next_attempt_at)
  WHERE status IN ('pending', 'retrying');

CREATE TABLE notification_preferences (
  user_id     UUID NOT NULL,
  channel     TEXT NOT NULL,
  opted_in    BOOLEAN NOT NULL DEFAULT true,
  quiet_start TIME,
  quiet_end   TIME,
  PRIMARY KEY (user_id, channel)
);
```

The unique constraint on `(user_id, event, idempotency_key)` is the duplicate-suppression mechanism. The partial index on `next_attempt_at` makes the retry poller cheap.

### MongoDB

```ts title="mongo/notification.model.ts"
import { Schema, model } from "mongoose";

const DeliverySchema = new Schema(
  {
    channel: { type: String, required: true },
    provider: String,
    status: { type: String, default: "pending" },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: Date,
    lastError: String,
    deliveredAt: Date,
  },
  { _id: false }
);

const NotificationSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    event: { type: String, required: true },
    template: { type: String, required: true },
    payload: { type: Schema.Types.Mixed },
    idempotencyKey: { type: String, required: true },
    status: { type: String, default: "queued", index: true },
    deliveries: { type: [DeliverySchema], default: [] },
  },
  { timestamps: true }
);

NotificationSchema.index(
  { userId: 1, event: 1, idempotencyKey: 1 },
  { unique: true }
);

export const Notification = model("Notification", NotificationSchema);
```

Embedding deliveries works because the set is small and bounded by the number of channels. If deliveries carry large provider payloads or grow unbounded, promote them to their own collection.

## Architecture

```mermaid title="Notification platform architecture"
flowchart TD
  Service[Product services] --> API[Notification API]
  API --> DB[(PostgreSQL intents)]
  API --> Q[Queue per channel]
  Q --> EW[Email workers]
  Q --> SW[SMS workers]
  Q --> PW[Push workers]
  Q --> IW[In-app workers]
  EW --> EP[Email provider]
  SW --> SP[SMS provider]
  PW --> PP[Push provider]
  EP --> CB[Status callbacks]
  SP --> CB
  PP --> CB
  CB --> DB
  Q --> DLQ[Dead-letter queue]
```

One queue per channel isolates failures. A provider outage in SMS must not delay push notifications. Workers are stateless; scale them by queue depth.

## Fan-out and delivery flow

```mermaid title="From intent to delivery"
sequenceDiagram
  participant S as Service
  participant A as Notification API
  participant D as PostgreSQL
  participant Q as Queue
  participant W as Worker
  participant P as Provider
  S->>A: POST notification with idempotency key
  A->>D: insert notification and pending deliveries
  D-->>A: committed
  A->>Q: enqueue delivery jobs
  A-->>S: 202 accepted
  Q->>W: delivery job
  W->>D: mark attempt started
  W->>P: send message
  P-->>W: accepted or failed
  W->>D: update status and next attempt
```

**Fan-out on write** creates one delivery row per channel when the notification is accepted. It is simple, makes status easy to query, and lets each channel retry independently. It costs more rows up front.

**Fan-out on read** stores only the intent and resolves channels when a worker picks it up. It is cheaper for very broad broadcasts, but retries and status become harder to reason about. Use fan-out on write for transactional notifications and fan-out on read for large campaigns.

## Idempotency and retries

- Deduplicate at the API with the unique `(user_id, event, idempotency_key)` constraint.
- Give every delivery job a deterministic job id derived from the delivery row id so a queue replay does not send twice.
- Retry only transient failures: timeouts, `429`, and `5xx`. Do not retry invalid recipient addresses.
- Use exponential backoff with jitter. Cap attempts per channel, then move to the dead-letter queue.
- Record every attempt before calling the provider. If the worker crashes after the provider accepts but before the update, the next attempt may duplicate; provider-side idempotency keys reduce that window.

```ts title="express/notification-worker.ts"
export async function handleDelivery(job: DeliveryJob) {
  const delivery = await deliveries.claim(job.deliveryId);
  if (!delivery) return; // already delivered or claimed elsewhere

  try {
    const result = await providers[delivery.channel].send({
      to: delivery.recipient,
      template: job.template,
      data: job.payload,
      idempotencyKey: job.deliveryId,
    });
    await deliveries.markDelivered(delivery.id, result.providerMessageId);
  } catch (error) {
    await deliveries.markFailed(delivery.id, error, backoffFor(delivery.attempts));
  }
}
```

## Preferences and templates

Preferences are checked before enqueueing, not inside the provider worker. That keeps opted-out users out of the queue entirely. Quiet hours are evaluated in the user's timezone; non-urgent messages are delayed, urgent security messages bypass preferences only if policy allows.

Templates should be versioned and rendered in the worker, not the API. Rendering at send time ensures the latest approved copy is used, but it means the template service must be available when the job runs. Cache compiled templates and fail the job back to the queue on a template-service error.

## Observability

- Track **queue depth per channel**, **delivery success rate**, **retry rate**, and **dead-letter count**.
- Trace each notification id from API to provider callback.
- Alert on provider error-rate spikes and on queue age, not just queue size.
- Keep provider request ids on the delivery row for support investigations.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Fan-out on write | Simple status and retries | More rows up front |
| Fan-out on read | Cheaper broadcasts | Harder status and retries |
| Embed deliveries in Mongo | One read for status | Document growth and update contention |
| Separate delivery table | Clean retries and indexing | More joins |
| Per-channel queues | Failure isolation | More infrastructure |
| At-least-once delivery | Never lose a message | Duplicates without idempotency |

## Common mistakes

- Sending inside the API request and returning only after the provider responds.
- Retrying permanent failures such as invalid email addresses.
- Using one queue for all channels, so an SMS outage blocks push.
- Checking preferences after rendering and sending.
- Forgetting provider idempotency keys and creating duplicate sends during retries.

## Key takeaways

- Split intent from delivery; the delivery row is the retry and status unit.
- Persist before acknowledging, then enqueue.
- Isolate channels with separate queues and workers.
- Idempotency keys plus backoff with jitter turn an unreliable provider into a reliable platform.

## Next

Read [Design a payment processing system](/topics/design-a-payment-processing-system) for another exactly-once-effects problem, and [Design a distributed rate limiter](/topics/design-a-distributed-rate-limiter) to protect the public API.
