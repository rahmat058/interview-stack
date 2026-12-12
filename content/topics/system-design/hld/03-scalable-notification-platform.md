---
title: Design a scalable notification platform
summary: Fan-out, per-channel queues, provider workers in Express and NestJS, preferences and quiet hours, idempotent retries with jitter, webhook callbacks, and PostgreSQL plus MongoDB delivery models.
difficulty: advanced
topic: design-a-scalable-notification-platform
catalogTracks: [backend-system-design]
tags: [system-design, hld, notifications, queues, fan-out, postgresql, mongodb, express, nestjs, idempotency]
objectives:
  - Separate the notification intent from per-channel delivery attempts
  - Choose fan-out on write versus fan-out on read
  - Design idempotent retries, backoff with jitter, and a dead-letter path
  - Model preferences and delivery state in both PostgreSQL and MongoDB
  - Isolate a failing provider so one channel cannot delay the others
  - Measure delivery health with queue age, attempt distribution, and callback lag
---

## Overview

A notification platform accepts a request such as "notify user 42 about order 9001" and delivers it over email, SMS, push, or in-app channels. The platform must not lose the intent, must not spam users, must retry transient provider failures, and must expose delivery status.

The core design move is to split the **notification** (what the user should receive) from the **delivery attempt** (one provider call on one channel). That split makes retries, idempotency, and observability tractable.

The production scenario in this lesson is the notification platform of a marketplace that ships 10 million notifications a day across email, SMS, push, and in-app inboxes. Two things happen every week. First, on a Friday evening the marketing service enqueues a 2-million-recipient campaign in ninety seconds, and the queue depth chart looks like a wall. Second, one SMS aggregator starts returning `503` for forty minutes, and every retry it refuses comes back as another job. The platform has to absorb the first without delaying a password reset, and survive the second without turning a provider incident into a dead-letter flood.

## What a notification platform does — and what it does not do

The platform owns orchestration and delivery state. It does not own the product event, the user's contact data, or the provider's reliability.

| A notification platform does | Why it matters in production |
| --- | --- |
| Accept an intent and persist it before acknowledging | A `202` that can be lost is a broken promise |
| Fan an intent out into one delivery per channel | Each channel retries, fails, and reports independently |
| Respect preferences and quiet hours before enqueueing | Opted-out users never consume worker capacity |
| Render versioned templates at send time | Copy fixes ship without backfilling rows |
| Retry transient failures with backoff and jitter | Provider blips recover without human intervention |
| Stop on permanent failures and dead-letter the rest | Invalid addresses must not loop forever |
| Correlate provider callbacks with delivery rows | "Delivered" is a provider fact, not an assumption |
| Expose status per channel | Support can answer "did the email go out" |

| A notification platform does not do by itself | Use instead |
| --- | --- |
| Decide that an event is worth notifying about | The product service that owns the event |
| Store the canonical email address or phone number | The identity or profile service |
| Guarantee the provider delivered to a human | Provider receipts plus engagement tracking |
| Replace a transactional email vendor | Provider SDKs and reputation management |
| Provide exactly-once delivery | At-least-once transport plus idempotent handlers |
| Handle marketing consent law by itself | A consent service with an auditable record |
| Serve as a general-purpose event bus | Kafka or the platform's existing broker |
| Send 2 million messages in a minute | A paced campaign scheduler that respects provider quotas |

> [!INFO]
> Almost every notification incident is a queue incident wearing a provider costume. Track queue **age**, not just queue depth: a backlog of 5,000 jobs that are all under a second old is healthy, and a backlog of 50 jobs that are 40 minutes old is an outage.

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

The peak number is not a traffic estimate, it is a design constraint: 500k queued deliveries at a 5k/s drain rate is a 100-second recovery, which is the budget for a provider failover before the freshness SLO is breached.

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

Two details worth defending in an interview: the `202` is returned only after the intent and its delivery rows are committed in the same transaction, and `priority` routes to a different queue rather than a different code path. A security alert and a shipping update must not compete for the same workers.

## How it works

The platform has three stages and each one has a different failure story:

1. **Accept and fan out.** The API validates the request, checks preferences, writes one `notifications` row plus one `notification_deliveries` row per requested channel in a single transaction, then enqueues one job per delivery row.
2. **Deliver.** A channel-specific worker claims a delivery, renders the template, calls the provider with a deterministic idempotency key, and records the attempt before and after the call.
3. **Reconcile.** Provider callbacks update the delivery state. A sweeper finds rows stuck in `sending` past a visibility timeout and returns them to `pending`.

```mermaid title="Delivery attempt lifecycle"
stateDiagram-v2
  [*] --> pending
  pending --> sending: worker claims
  sending --> delivered: provider accepted
  sending --> retrying: transient error
  sending --> failed: permanent error
  retrying --> sending: next_attempt_at due
  retrying --> dead_letter: attempts exhausted
  delivered --> bounced: provider callback
  bounced --> [*]
  dead_letter --> [*]
```

The transition that most designs miss is `sending` back to `pending`. A worker that crashes between the provider call and the database update leaves a row in `sending` forever unless a sweeper reclaims it after a timeout. Without that sweep, a rolling deploy silently drops the in-flight messages for the pods it killed.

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

Queues are also split by priority, not just channel: `email.transactional` and `email.bulk` share a provider but not a worker pool. That is what keeps a campaign from starving a password reset, and it is cheaper than a strict priority queue inside one worker.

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

There is a third case that is worth naming: a campaign to 2 million recipients is neither. Store the campaign and its audience segments, then let a scheduler generate delivery rows in paced batches. Fan-out on write at campaign scale creates a 2-million-row transaction and a 2-million-job enqueue burst, and both are avoidable.

## Data model

The intent is small and relational; the delivery is the retry unit and needs a partial index. Both models below work; the delivery document is the one that changes shape between engines.

```sql tab="PostgreSQL" group="notification-model" groupTitle="Intents, deliveries, and preferences"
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

```ts tab="MongoDB" group="notification-model"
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

The unique constraint on `(user_id, event, idempotency_key)` is the duplicate-suppression mechanism. The partial index on `next_attempt_at` makes the retry poller cheap.

Embedding deliveries works because the set is small and bounded by the number of channels. If deliveries carry large provider payloads or grow unbounded, promote them to their own collection.

| Concern | PostgreSQL | MongoDB |
| --- | --- | --- |
| Duplicate suppression | Unique constraint on the idempotency triple | Unique compound index on the same fields |
| Retry poller | Partial index where the status is pending or retrying | Compound index on `status, nextAttemptAt` |
| Status read | One join or a lateral aggregate | One document read |
| Concurrent delivery updates | Row-level update with a status guard | Atomic `$set` with a status filter |
| Retention | Partition by month and detach | TTL index on `createdAt` after archival |

> [!WARNING]
> Do not compute the unique idempotency key from the message body. Two legitimate notifications can share a body — "your order shipped" for two different orders — and a body hash silently drops one of them. Use the sender's explicit key, or `(userId, event, businessObjectId)`.

## Delivery workers

The worker owns the retry loop, so it is where duplicate sends and lost messages live. Both frameworks run the same shape: claim, render, send with a deterministic key, then record the outcome.

```ts tab="Express" group="delivery-worker" groupTitle="The same delivery worker in Express and NestJS"
import { Worker } from "bullmq";

const worker = new Worker(
  "email.transactional",
  async (job) => {
    const delivery = await deliveries.claim(job.data.deliveryId);
    if (!delivery) return; // already delivered, or claimed by another worker

    try {
      const rendered = await templates.render(delivery.template, job.data.payload);

      const result = await providers.email.send({
        to: delivery.recipient,
        subject: rendered.subject,
        html: rendered.html,
        // The provider deduplicates on this key when a retry follows a
        // response we never saw.
        idempotencyKey: job.data.deliveryId,
      });

      await deliveries.markDelivered(delivery.id, result.providerMessageId);
    } catch (error) {
      await deliveries.markFailed(delivery.id, error, backoffFor(delivery.attempts));
    }
  },
  { connection: redis, concurrency: 20 }
);
```

```ts tab="NestJS" group="delivery-worker"
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Job } from "bullmq";

@Processor("email.transactional", { concurrency: 20 })
export class EmailDeliveryProcessor extends WorkerHost {
  constructor(
    private readonly deliveries: DeliveriesService,
    private readonly templates: TemplatesService,
    private readonly providers: ProvidersService
  ) {
    super();
  }

  async process(job: Job<DeliveryJob>): Promise<void> {
    const delivery = await this.deliveries.claim(job.data.deliveryId);
    if (!delivery) return;

    try {
      const rendered = await this.templates.render(delivery.template, job.data.payload);

      const result = await this.providers.email.send({
        to: delivery.recipient,
        subject: rendered.subject,
        html: rendered.html,
        idempotencyKey: job.data.deliveryId,
      });

      await this.deliveries.markDelivered(delivery.id, result.providerMessageId);
    } catch (error) {
      // Never swallow: BullMQ records the failure and applies the backoff.
      await this.deliveries.markFailed(delivery.id, error);
      throw error;
    }
  }
}
```

The `claim` step is the concurrency control. Implement it as a status-guarded update — `UPDATE ... SET status = 'sending' WHERE id = $1 AND status IN ('pending', 'retrying') RETURNING *` — so two workers cannot both send the same delivery. In the NestJS version, rethrowing matters: BullMQ needs the exception to apply the configured backoff and to count the attempt.

## Retry policy

Retries are where a provider incident becomes an incident of your own. Retrying immediately, retrying everything, and retrying forever are the three classic versions of the same bug.

```ts tab="Naive" group="retry-policy" groupTitle="Retry policy, naive versus production"
// Three immediate retries, every error treated the same. During a provider
// outage this triples the load on a service that is already failing, and a
// hard-bounced address burns all three attempts before being marked failed.
async function withRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await work();
    } catch {
      continue;
    }
  }
  throw new Error("giving up");
}
```

```ts tab="Production" group="retry-policy"
const PERMANENT = new Set(["invalid_recipient", "suppressed", "invalid_token"]);

export function classify(error: ProviderError): "retry" | "dead" {
  if (PERMANENT.has(error.code)) return "dead";
  if (error.code === "rate_limited" || error.status >= 500) return "retry";
  if (error.status === 408 || error.name === "TimeoutError") return "retry";
  return "dead"; // unknown client errors do not improve with repetition
}

export function backoffFor(attempts: number): number {
  const base = Math.min(60_000, 500 * 2 ** attempts); // 0.5s, 1s, 2s ... cap 60s
  const jitter = Math.random() * base * 0.4; // spreads a retry stampede
  return Math.round(base + jitter);
}

export function nextAttempt(delivery: Delivery, error: ProviderError) {
  if (classify(error) === "dead" || delivery.attempts >= 5) {
    return { status: "dead_letter", nextAttemptAt: null };
  }
  return {
    status: "retrying",
    nextAttemptAt: new Date(Date.now() + backoffFor(delivery.attempts)),
  };
}
```

- Deduplicate at the API with the unique `(user_id, event, idempotency_key)` constraint.
- Give every delivery job a deterministic job id derived from the delivery row id so a queue replay does not send twice.
- Retry only transient failures: timeouts, `429`, and `5xx`. Do not retry invalid recipient addresses.
- Use exponential backoff with jitter. Cap attempts per channel, then move to the dead-letter queue.
- Record every attempt before calling the provider. If the worker crashes after the provider accepts but before the update, the next attempt may duplicate; provider-side idempotency keys reduce that window.
- Separate retry queues by channel. A shared retry queue lets a dead email provider delay SMS retries.

## Preferences and templates

Preferences are checked before enqueueing, not inside the provider worker. That keeps opted-out users out of the queue entirely. Quiet hours are evaluated in the user's timezone; non-urgent messages are delayed, urgent security messages bypass preferences only if policy allows.

Templates should be versioned and rendered in the worker, not the API. Rendering at send time ensures the latest approved copy is used, but it means the template service must be available when the job runs. Cache compiled templates and fail the job back to the queue on a template-service error.

```mermaid title="Decision order before a message is enqueued"
flowchart TD
  E[Product event] --> C{Consent and opt in}
  C -->|opted out| D[Drop and record reason]
  C -->|allowed| Q{Quiet hours in user timezone}
  Q -->|inside quiet hours and not urgent| H[Hold until quiet_end]
  Q -->|outside or urgent| T{Template approved}
  T -->|missing| F[Reject with configuration error]
  T -->|approved| N[Create delivery and enqueue]
```

Quiet hours have two traps that show up in review: the window wraps midnight (`22:00` to `07:00`), and it must be evaluated in the user's timezone, not the server's. A `TIME` column without a timezone is correct only if you always compare against the user's local time, which means resolving the timezone at evaluation time and handling the DST transition where an hour repeats or disappears.

## Provider callbacks

Delivered and bounced are provider facts. They arrive as signed webhooks, at least once and out of order.

```ts tab="Express" group="callback-handler" groupTitle="Verifying and deduplicating provider callbacks"
import express from "express";
import crypto from "node:crypto";

// Raw body is required for signature verification, so this route mounts its
// own parser before the JSON middleware.
app.post(
  "/webhooks/email",
  express.raw({ type: "application/json" }),
  async (request, response) => {
    const signature = request.header("x-provider-signature") ?? "";
    const expected = crypto
      .createHmac("sha256", process.env.PROVIDER_WEBHOOK_SECRET!)
      .update(request.body)
      .digest("hex");

    const valid =
      signature.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));

    if (!valid) return response.status(401).json({ error: "bad_signature" });

    const event = JSON.parse(request.body.toString("utf8"));

    // Provider callbacks are at least once and out of order: dedupe on the id.
    const applied = await deliveries.applyCallback({
      providerEventId: event.id,
      providerMessageId: event.message_id,
      status: event.type === "bounced" ? "bounced" : "delivered",
      occurredAt: new Date(event.created_at),
    });

    return response.status(202).json({ accepted: applied });
  }
);
```

```ts tab="NestJS" group="callback-handler"
import { Controller, Post, Req, Res, UnauthorizedException } from "@nestjs/common";
import type { Request, Response } from "express";
import crypto from "node:crypto";

@Controller("webhooks")
export class ProviderCallbackController {
  constructor(private readonly deliveries: DeliveriesService) {}

  @Post("email")
  async email(@Req() request: Request, @Res() response: Response) {
    const raw = request.body as Buffer; // rawBody enabled in bootstrap
    const expected = crypto
      .createHmac("sha256", process.env.PROVIDER_WEBHOOK_SECRET!)
      .update(raw)
      .digest("hex");

    const signature = request.header("x-provider-signature") ?? "";
    const valid =
      signature.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));

    if (!valid) throw new UnauthorizedException("bad_signature");

    const event = JSON.parse(raw.toString("utf8"));
    const applied = await this.deliveries.applyCallback({
      providerEventId: event.id,
      providerMessageId: event.message_id,
      status: event.type === "bounced" ? "bounced" : "delivered",
      occurredAt: new Date(event.created_at),
    });

    return response.status(202).json({ accepted: applied });
  }
}
```

Persist `provider_event_id` with a unique constraint and apply transitions in a comparable order. A late `delivered` arriving after `bounced` must not resurrect a dead delivery: store the events, but derive the current status from the highest-priority terminal state with the latest provider timestamp.

## Production notes

- **Persist before acknowledging.** The `202` is a durability promise. Write the intent and its deliveries in one transaction, then enqueue.
- **Enqueue after commit, or use an outbox.** A publish between the database commit and the queue write loses the notification. Either publish from an outbox relay or accept that the sweeper will pick up committed rows with no job.
- **Provider failover by channel.** Keep a secondary SMS provider configured with its own credentials, and switch on a circuit breaker rather than in a deploy.
- **Per-provider rate limits.** Providers cap messages per second and per day. A token bucket in front of each provider prevents a campaign from triggering a `429` storm that then becomes retries.
- **Suppression list.** Hard bounces and complaints must suppress the address across channels and campaigns. One leaked bounce loop can damage the sending domain's reputation for months.
- **Rolling deploys.** Stop claiming new jobs before shutdown, wait for in-flight jobs, then exit. BullMQ's graceful shutdown plus a visibility timeout on `sending` covers the pod that ignores `SIGTERM`.
- **Replay safety.** Every consumer must be safe to replay. Test it by replaying a day of dead-letter jobs in staging and comparing send counts.

## Bottlenecks

- **One queue for everything.** A campaign backlog starves transactional traffic. Split by channel and by priority; scale each worker pool from its own queue depth.
- **Provider throughput ceiling.** The provider, not your workers, is usually the limit. Watch provider `429` rate; adding workers past that point only adds retries.
- **Database update contention.** Every delivery updates a row. Batch attempts and status writes, and keep the row narrow so the index stays hot in memory.
- **Template service latency.** Rendering on every job makes the template service a per-message dependency. Compile and cache, and fail the job back to the queue when the render fails.
- **Sweeper cost.** A `sending`-timeout sweeper that scans without an index becomes the most expensive query in the system. Index `status, updated_at`.
- **Callback burst.** A provider recovering from an outage replays hours of callbacks at once. Dedupe by provider event id and absorb the burst with a queue, not a synchronous handler.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Fan-out on write | Simple status and retries | More rows up front |
| Fan-out on read | Cheaper broadcasts | Harder status and retries |
| Embed deliveries in Mongo | One read for status | Document growth and update contention |
| Separate delivery table | Clean retries and indexing | More joins |
| Per-channel queues | Failure isolation | More infrastructure |
| At-least-once delivery | Never lose a message | Duplicates without idempotency |
| Render at send time | Latest approved copy | Template service on the hot path |
| Render at accept time | Snapshot of what was promised | Copy fixes do not reach queued jobs |
| Synchronous provider call | Immediate status | Timeouts and a coupled API |

## Common mistakes

- Sending inside the API request and returning only after the provider responds.
- Retrying permanent failures such as invalid email addresses.
- Using one queue for all channels, so an SMS outage blocks push.
- Checking preferences after rendering and sending.
- Forgetting provider idempotency keys and creating duplicate sends during retries.
- Publishing to the queue before the database commit, or after it without an outbox.
- Treating a worker crash during a send as a non-event, leaving rows stuck in `sending`.
- Trusting a webhook body without verifying its signature.
- Applying callbacks in arrival order, so a late `delivered` overwrites `bounced`.
- Letting a campaign share a worker pool with password resets.

## Metrics to watch

| Metric | Why it matters |
| --- | --- |
| Queue age per channel and priority | The real health signal; depth alone hides slow drains |
| Delivery success rate by channel and provider | Provider incidents and template breakage |
| Attempt distribution | A rising share of second and third attempts is a retry storm forming |
| Dead-letter count and top error codes | Permanent failures that need a product or data fix |
| Provider `429` and `5xx` rate | Whether the ceiling is the provider or your workers |
| Callback lag and duplicate callback rate | Reconciliation health |
| Render latency and template error rate | The per-message dependency you forgot to watch |
| Time from accept to first attempt | The user-visible latency for push and in-app |
| Suppression list growth | Sending reputation, before it affects deliverability |

Alert on queue age above the channel SLO, dead-letter growth rate, and provider error-rate spikes. Keep queue depth on a dashboard but never page on it alone.

## Key takeaways

- Split intent from delivery; the delivery row is the retry and status unit.
- Persist before acknowledging, then enqueue through an outbox or a sweeper.
- Isolate channels with separate queues and workers, and separate transactional from bulk.
- Idempotency keys plus backoff with jitter turn an unreliable provider into a reliable platform.
- A `sending` state without a reclaim timeout is a message loss bug during deploys.
- Provider callbacks are at-least-once and out of order; dedupe and order them by provider timestamps.

## Next

Read [Design a payment processing system](/topics/design-a-payment-processing-system) for another exactly-once-effects problem, and [Design a distributed rate limiter](/topics/design-a-distributed-rate-limiter) to protect the public API. For queue mechanics and delivery guarantees, read [Kafka and RabbitMQ](/topics/kafka-and-rabbitmq).
