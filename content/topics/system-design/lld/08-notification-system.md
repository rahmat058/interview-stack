---
title: Design a notification system
summary: A marketplace sending 2.3 million notifications a day — notification intent versus delivery attempts, channel senders behind one interface, preference and quiet-hour fan-out, atomic claiming, error classification, jittered backoff, provider idempotency, and the delivery metrics that catch a duplicate-email storm.
difficulty: advanced
topic: design-a-notification-system
catalogTracks: [backend-system-design]
tags: [system-design, lld, notifications, idempotency, retries, delivery, express, nestjs, postgresql, mongodb]
objectives:
  - Separate notification intent from delivery attempts
  - Model channel senders behind a common interface
  - Implement idempotent creation and retryable delivery
  - Claim due work atomically without double sending
  - Classify provider errors into retry, drop, and dead-letter paths
  - Persist state in PostgreSQL and MongoDB
---

## Overview

A notification system accepts an intent such as "tell user 42 that order 9001 shipped" and delivers it over email, SMS, push, or in-app. The low-level design focuses on the sender interface, delivery state, and retry safety. For the platform-scale version, see [Design a scalable notification platform](/topics/design-a-scalable-notification-platform).

The production example in this lesson is a marketplace at `notify.marketplace.example.com`. It sends about 2.3 million notifications a day across four channels: transactional email through an ESP, SMS through a regional aggregator, mobile push through APNs and FCM, and in-app messages written to a feed table. Peak is 40,000 intents a minute for ten minutes when a flash sale ends and every seller sends a "your order shipped" event at once. SMS is the expensive channel at roughly 0.04 per message, so a duplicate storm is a direct cash loss.

Two failures shaped this design.

> [!WARNING]
> The first version retried any send that did not return `200` within 2 seconds. During an ESP outage, 11,000 emails had already been accepted by the provider but timed out on our side, so we retried them all. Users received between two and five copies of the same shipping email, and the support queue took three days to clear. The fix was to send a provider idempotency key derived from the delivery id, and to classify timeouts as "unknown" rather than "retryable".

> [!INFO]
> Preferences are checked when the notification is created, not inside the sender. A sender that silently drops a delivery because the user opted out produces a `delivered` metric that is really a `suppressed` metric, and the next person to debug "why did SMS spend drop 40 percent" has no evidence to work with.

## What this design does — and what it does not do

| The design does | Why it belongs here |
| --- | --- |
| One notification intent plus one row per channel | Each channel retries and fails independently |
| Fan-out at create time | Preferences, quiet hours, and suppression apply once |
| A sender interface per channel | Providers are swappable and testable |
| Atomic claim of due deliveries | Two workers never send the same row |
| Error classification | Retryable and permanent failures need different paths |
| Jittered exponential backoff | A provider outage does not become a thundering herd |
| Provider idempotency keys | A retried send does not become a second message |
| A dead-letter state with a replay path | Poison messages stop costing money |
| Delivery status per channel | Support can answer "did it arrive" |

| The design does not do by itself | Use instead |
| --- | --- |
| Rendering templates in every locale | A template service or a rendering library with versioned templates |
| Provider failover between two ESPs | A routing layer with per-channel health and fallback |
| Deliverability, SPF, DKIM, and DMARC | DNS and email domain configuration |
| Push token lifecycle and app uninstalls | A device registry with token refresh callbacks |
| Per-tenant rate limits and spend caps | A quota service or a token bucket per channel |
| Bounce and complaint processing | A webhook receiver that writes suppression records |
| Exactly-once delivery | Nothing does this; every design here is at-least-once |
| Campaign scheduling and audience building | A marketing automation system |
| Unsubscribe compliance pages | A preference centre with signed links |

## How it works

The units matter more than the code:

- **Notification** — the intent. `user_id`, `event`, `payload`, `idempotency_key`. Created once.
- **Delivery** — one row per channel per notification. It owns `status`, `attempts`, `next_attempt_at`, `last_error`, and a provider reference. The unit of retry.
- **Attempt** — a send invocation. Not usually a table row, except as a log line or an event.
- **Sender** — the adapter for one channel. Returns a classified result, never a bare throw.

Create fans out synchronously because it is one insert plus a small number of inserts, and because a preference decision at create time is cheaper and easier to audit than a preference check inside a worker. The worker loop then claims due deliveries, sends them, and writes the outcome.

```mermaid title="Notification model"
classDiagram
  class Notification {
    +id
    +userId
    +event
    +status
  }
  class Delivery {
    +id
    +notificationId
    +channel
    +status
    +attempts
    +nextAttemptAt
  }
  class NotificationSender {
    <<interface>>
    +send(delivery) Result
  }
  class EmailSender
  class SmsSender
  class PushSender
  class NotificationService {
    +create(input)
    +deliver(deliveryId)
  }
  Notification --> Delivery
  NotificationService --> NotificationSender
  NotificationSender <|.. EmailSender
  NotificationSender <|.. SmsSender
  NotificationSender <|.. PushSender
```

```mermaid title="Delivery state per channel"
stateDiagram-v2
  [*] --> pending
  pending --> sending: worker claims
  sending --> delivered: provider accepted
  sending --> retrying: transient error
  sending --> dead: permanent error
  sending --> unknown: timeout
  unknown --> delivered: provider reconciled
  unknown --> retrying: provider never saw it
  retrying --> sending: backoff elapsed
  retrying --> dead: attempts exhausted
  pending --> suppressed: preference or quiet hours
```

`unknown` is the state that separates a toy from a production system. A timeout tells you nothing about whether the provider accepted the message, so the only safe move is to keep the delivery id and ask the provider, or to resend with the same idempotency key so the provider discards the duplicate.

```mermaid title="Create, claim, send, record"
sequenceDiagram
  participant A as API
  participant D as PostgreSQL
  participant W as Delivery worker
  participant S as Channel provider
  A->>D: insert notification and deliveries
  A-->>A: preferences and quiet hours decide channels
  W->>D: claim due deliveries with SKIP LOCKED
  D-->>W: rows marked sending
  W->>S: send with provider idempotency key
  alt provider accepted
    S-->>W: 202 with provider reference
    W->>D: mark delivered
  else transient failure
    S-->>W: 503 or 429
    W->>D: mark retrying with backoff and jitter
  else permanent failure
    S-->>W: 400 invalid recipient
    W->>D: mark dead
  end
```

## Requirements

- Create a notification for a user and event.
- Deliver over multiple channels.
- Respect per-channel preferences.
- Retry transient failures with backoff.
- Expose delivery status.
- Suppress duplicate requests.
- Survive a provider outage without duplicate messages.
- Stop retrying failures that can never succeed.

## Create: idempotent fan-out

```ts tab="Express service" group="notification-create" groupTitle="Create, fan out, and claim in both frameworks"
import { Pool } from "pg";

export class NotificationService {
  constructor(
    private readonly db: Pool,
    private readonly senders: Record<string, NotificationSender>
  ) {}

  async create(input: CreateNotification) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `INSERT INTO notifications (user_id, event, idempotency_key, payload)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, event, idempotency_key) DO NOTHING
         RETURNING id`,
        [input.userId, input.event, input.idempotencyKey, input.payload]
      );
      const notificationId =
        rows[0]?.id ??
        (await client.query(
          `SELECT id FROM notifications WHERE user_id = $1 AND event = $2 AND idempotency_key = $3`,
          [input.userId, input.event, input.idempotencyKey]
        )).rows[0].id;

      // Fan-out happens once, at create time. A retried create is a no-op
      // because every delivery insert conflicts on notification_id + channel.
      for (const channel of input.channels) {
        await client.query(
          `INSERT INTO deliveries (notification_id, channel)
           VALUES ($1, $2) ON CONFLICT (notification_id, channel) DO NOTHING`,
          [notificationId, channel]
        );
      }
      await client.query("COMMIT");
      return { notificationId };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async deliver(deliveryId: string) {
    const { rows } = await this.db.query(
      `SELECT * FROM deliveries WHERE id = $1 FOR UPDATE SKIP LOCKED`,
      [deliveryId]
    );
    const delivery = rows[0];
    if (!delivery) return;

    const sender = this.senders[delivery.channel];
    try {
      await sender.send(delivery);
      await this.db.query(
        `UPDATE deliveries SET status = 'delivered', delivered_at = now() WHERE id = $1`,
        [deliveryId]
      );
    } catch (error) {
      await this.db.query(
        `UPDATE deliveries
            SET status = 'retrying', attempts = attempts + 1,
                next_attempt_at = now() + (interval '1 second' * power(2, attempts))
          WHERE id = $1`,
        [deliveryId]
      );
    }
  }
}
```

```ts tab="NestJS service" group="notification-create"
import { Inject, Injectable } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/pg.provider";
import { SENDERS, NotificationSender } from "./senders";

@Injectable()
export class NotificationService {
  constructor(
    @Inject(PG_POOL) private readonly db: Pool,
    @Inject(SENDERS) private readonly senders: Record<string, NotificationSender>
  ) {}

  async create(input: CreateNotification) {
    const { rows } = await this.db.query(
      `INSERT INTO notifications (user_id, event, idempotency_key, payload)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, event, idempotency_key) DO NOTHING
       RETURNING id`,
      [input.userId, input.event, input.idempotencyKey, input.payload]
    );
    return rows[0] ?? this.findExisting(input);
  }

  async deliver(deliveryId: string) {
    const { rows } = await this.db.query(
      `SELECT * FROM deliveries WHERE id = $1 FOR UPDATE SKIP LOCKED`,
      [deliveryId]
    );
    if (!rows[0]) return;
    await this.senders[rows[0].channel].send(rows[0]);
  }

  private async findExisting(input: CreateNotification) {
    const { rows } = await this.db.query(
      `SELECT id FROM notifications WHERE user_id = $1 AND event = $2 AND idempotency_key = $3`,
      [input.userId, input.event, input.idempotencyKey]
    );
    return rows[0];
  }
}
```

```ts tab="Sender interface" group="notification-create"
export type Channel = "email" | "sms" | "push" | "in_app";

export interface DeliveryAttempt {
  id: string;
  notificationId: string;
  channel: Channel;
  recipient: string;
  payload: Record<string, unknown>;
  attempt: number;
}

export type SendResult =
  | { ok: true; providerRef: string }
  | { ok: false; kind: "transient"; reason: string }
  | { ok: false; kind: "permanent"; reason: string };

export interface NotificationSender {
  readonly channel: Channel;
  send(delivery: DeliveryAttempt): Promise<SendResult>;
}

/**
 * The adapter owns the provider contract, including its idempotency key: the
 * delivery id is stable across retries, so a provider that supports deduplication
 * will drop the second copy instead of sending it.
 */
export class EmailSender implements NotificationSender {
  readonly channel = "email" as const;

  constructor(private readonly endpoint: string, private readonly apiKey: string) {}

  async send(delivery: DeliveryAttempt): Promise<SendResult> {
    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
        "idempotency-key": `delivery:${delivery.id}`,
      },
      body: JSON.stringify({
        to: delivery.recipient,
        template: delivery.payload.template,
        data: delivery.payload.data,
      }),
    });

    if (response.ok) {
      const body = (await response.json()) as { id: string };
      return { ok: true, providerRef: body.id };
    }

    // 429 and 5xx are worth retrying; a 400 for a malformed or suppressed
    // recipient never will be.
    const kind = response.status === 429 || response.status >= 500 ? "transient" : "permanent";
    return { ok: false, kind, reason: `provider_${response.status}` };
  }
}
```

The channel list arrives already resolved. The API reads `preferences` and the suppression list, drops channels the user opted out of, applies quiet hours, and passes the surviving set as `input.channels`. Doing that here rather than inside a sender is what makes "no SMS was sent" an auditable decision with a row that says `suppressed`, instead of a mystery in the spend report.

Note the `status` check in `deliver`: it reads the row, calls the provider, then writes. That sequence is only safe if exactly one worker holds the row. The `FOR UPDATE SKIP LOCKED` in the Express version runs in its own implicit transaction and the lock dies when the statement returns, which is why the production loop below claims a batch with a single `UPDATE ... RETURNING` instead.

## Delivery: claim atomically, then send

```ts tab="Naive deliver" group="notification-delivery" groupTitle="Claiming work without double sending"
async function deliverOne(db: Pool, deliveryId: string) {
  // Two problems visible in six lines:
  // 1. FOR UPDATE inside an implicit transaction releases the lock immediately,
  //    so a second worker can claim the same row while the send is in flight.
  // 2. A timeout is treated as a failure, so a send the provider accepted is
  //    retried and delivered twice.
  const { rows } = await db.query(
    `SELECT * FROM deliveries WHERE id = $1 FOR UPDATE SKIP LOCKED`,
    [deliveryId]
  );
  if (!rows[0]) return;

  const sender = senders[rows[0].channel];
  await sender.send(rows[0]);

  await db.query(`UPDATE deliveries SET status = 'delivered' WHERE id = $1`, [deliveryId]);
}
```

```ts tab="Atomic claim" group="notification-delivery"
import { Pool } from "pg";

interface ClaimedDelivery {
  id: string;
  notification_id: string;
  channel: string;
  attempts: number;
  recipient: string;
  payload: Record<string, unknown>;
}

/**
 * One statement claims the row and stamps it 'sending'. A worker that dies
 * mid-send leaves a 'sending' row whose lease has expired, and the next claim
 * picks it up again. At-least-once is the guarantee; the provider idempotency
 * key is what makes the duplicate harmless.
 */
export async function claimDue(
  db: Pool,
  workerId: string,
  limit = 50
): Promise<ClaimedDelivery[]> {
  const { rows } = await db.query(
    `WITH due AS (
       SELECT d.id FROM deliveries d
        WHERE d.status IN ('pending', 'retrying')
          AND (d.next_attempt_at IS NULL OR d.next_attempt_at <= now())
          AND (d.lease_expires_at IS NULL OR d.lease_expires_at < now())
        ORDER BY d.next_attempt_at NULLS FIRST
        FOR UPDATE SKIP LOCKED
        LIMIT $1
     )
     UPDATE deliveries d
        SET status = 'sending',
            attempts = d.attempts + 1,
            worker_id = $2,
            lease_expires_at = now() + interval '2 minutes'
       FROM due
      WHERE d.id = due.id
      RETURNING d.id, d.notification_id, d.channel, d.attempts, d.recipient, d.payload`,
    [limit, workerId]
  );
  return rows as ClaimedDelivery[];
}
```

```ts tab="Retry policy" group="notification-delivery"
import { Pool } from "pg";
import { SendResult } from "./senders";

const MAX_BACKOFF_SECONDS = 300;

/**
 * Backoff is exponential with full jitter, capped at five minutes. Without
 * jitter, 11,000 deliveries that failed at the same instant retry at the same
 * instant, which turns a recovering provider straight back into an outage.
 */
export async function recordOutcome(
  db: Pool,
  deliveryId: string,
  result: SendResult,
  maxAttempts = 6
) {
  if (result.ok) {
    await db.query(
      `UPDATE deliveries
          SET status = 'delivered', provider_ref = $2, delivered_at = now(),
              lease_expires_at = NULL, last_error = NULL
        WHERE id = $1`,
      [deliveryId, result.providerRef]
    );
    return;
  }

  if (result.kind === "permanent") {
    await db.query(
      `UPDATE deliveries
          SET status = 'dead', last_error = $2, lease_expires_at = NULL
        WHERE id = $1`,
      [deliveryId, result.reason]
    );
    return;
  }

  await db.query(
    `UPDATE deliveries
        SET status = CASE WHEN attempts >= $3 THEN 'dead' ELSE 'retrying' END,
            last_error = $2,
            lease_expires_at = NULL,
            next_attempt_at = now() + make_interval(
              secs => LEAST(power(2, attempts) * (0.5 + random() * 0.5), $4)
            )
      WHERE id = $1`,
    [deliveryId, result.reason, maxAttempts, MAX_BACKOFF_SECONDS]
  );
}
```

```ts tab="Tests" group="notification-delivery"
import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { NotificationService } from "../express/notifications/notification.service";
import { claimDue, recordOutcome } from "../express/notifications/dispatcher";

const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL });

test("the same idempotency key creates one notification and one delivery per channel", async () => {
  const service = new NotificationService(db, {});
  const input = {
    userId: "user-1",
    event: "order_shipped",
    idempotencyKey: "ship:9001",
    payload: { template: "order_shipped", data: { orderId: "9001" } },
    channels: ["email", "push"] as const,
  };

  const [a, b] = await Promise.all([
    service.create({ ...input, channels: [...input.channels] }),
    service.create({ ...input, channels: [...input.channels] }),
  ]);

  assert.equal(a.notificationId, b.notificationId);
  const { rows } = await db.query(
    `SELECT count(*)::int AS deliveries FROM deliveries WHERE notification_id = $1`,
    [a.notificationId]
  );
  assert.equal(rows[0].deliveries, 2);
});

test("a claimed row is invisible to a second worker", async () => {
  const first = await claimDue(db, "worker-1", 10);
  const second = await claimDue(db, "worker-2", 10);
  const overlap = first.filter((row) => second.some((other) => other.id === row.id));
  assert.deepEqual(overlap, []);
});

test("a permanent error goes straight to dead", async () => {
  const [claimed] = await claimDue(db, "worker-1", 1);
  await recordOutcome(db, claimed.id, { ok: false, kind: "permanent", reason: "invalid_recipient" });
  const { rows } = await db.query(`SELECT status FROM deliveries WHERE id = $1`, [claimed.id]);
  assert.equal(rows[0].status, "dead");
});

test("a transient error schedules a retry in the future", async () => {
  const [claimed] = await claimDue(db, "worker-1", 1);
  await recordOutcome(db, claimed.id, { ok: false, kind: "transient", reason: "provider_503" });
  const { rows } = await db.query(
    `SELECT status, next_attempt_at > now() AS scheduled FROM deliveries WHERE id = $1`,
    [claimed.id]
  );
  assert.equal(rows[0].status, "retrying");
  assert.equal(rows[0].scheduled, true);
});
```

## Persistence

```sql tab="PostgreSQL" group="notification-store" groupTitle="Relational state and the document alternative"
CREATE TABLE notifications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL,
  event           TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload         JSONB NOT NULL,
  status          TEXT NOT NULL DEFAULT 'queued',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, event, idempotency_key)
);

CREATE TABLE deliveries (
  id               BIGSERIAL PRIMARY KEY,
  notification_id  UUID NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  channel          TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending',
  attempts         INTEGER NOT NULL DEFAULT 0,
  next_attempt_at  TIMESTAMPTZ,
  last_error       TEXT,
  delivered_at     TIMESTAMPTZ,
  -- Send-time copies. A delivery must stay sendable even if the notification
  -- row is edited or archived, and the worker should not have to join to send.
  recipient        TEXT NOT NULL,
  payload          JSONB NOT NULL DEFAULT '{}',
  -- Lease, so a crashed worker's work is reclaimable without losing the send.
  worker_id        TEXT,
  lease_expires_at TIMESTAMPTZ,
  provider_ref     TEXT,
  UNIQUE (notification_id, channel)
);

-- Due index: the claim query only ever looks at pending and retrying rows.
CREATE INDEX deliveries_due_idx ON deliveries (next_attempt_at)
  WHERE status IN ('pending', 'retrying');

-- Stuck-lease index: alerting and recovery read only 'sending' rows.
CREATE INDEX deliveries_lease_idx ON deliveries (lease_expires_at)
  WHERE status = 'sending';

CREATE TABLE preferences (
  user_id  UUID NOT NULL,
  channel  TEXT NOT NULL,
  opted_in BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, channel)
);
```

```ts tab="MongoDB" group="notification-store"
import { Schema, model } from "mongoose";

const DeliverySchema = new Schema(
  {
    channel: String,
    status: { type: String, default: "pending" },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: Date,
    lastError: String,
  },
  { _id: false }
);

const NotificationSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    event: String,
    idempotencyKey: String,
    payload: { type: Schema.Types.Mixed },
    deliveries: [DeliverySchema],
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "notifications" }
);

NotificationSchema.index(
  { userId: 1, event: 1, idempotencyKey: 1 },
  { unique: true }
);

export const Notification = model("Notification", NotificationSchema);
```

The relational model wins when deliveries are claimed concurrently, because a partial index plus `SKIP LOCKED` gives you a queue with no extra infrastructure. The document model wins when a notification is read as a whole — a support screen showing "this user's last 20 notifications and what happened to each" is one document read. It loses on exactly the workload you care about most: two workers claiming different deliveries of the same notification update the same document, and one of them retries on write conflict.

The `deliveries` row carries its own `recipient` and `payload` copy on purpose. A delivery must stay sendable even if the notification row was edited or archived a month later, and a worker that has to join back to `notifications` to send cannot claim a batch with one statement.

## Retry and preference rules

- Retry only transient errors (`429`, `5xx`, timeouts). Do not retry invalid recipients.
- Backoff exponentially with jitter; after max attempts, move to a dead-letter state.
- Check preferences before enqueueing, not inside the sender.
- Use a deterministic delivery id so a queue replay does not send twice.
- Treat a timeout as `unknown`. Resolve it by asking the provider or by resending with the same idempotency key.
- Keep a quiet-hours rule per channel: SMS at 03:00 is a support ticket, not an engagement.
- Cap spend per channel per hour. A retry loop against a paid SMS provider is a budget incident with a status page.
- Collapse duplicates for the same user and event inside a short window: "3 items shipped" beats three separate emails 40 seconds apart.

> [!WARNING]
> A dead-letter queue without a replay tool is a data-loss mechanism. If nothing can move a `dead` delivery back to `pending` with a fixed recipient, the only recovery from a bad template deploy is a manual database update. Ship the replay path in the same release as the DLQ.

## Production notes

- **Per-channel isolation.** One worker pool per channel. A slow SMS aggregator must not delay push notifications, and a push outage must not consume the workers that email needs.
- **Leases over locks.** `sending` plus `lease_expires_at` recovers from a worker crash without a transaction held open across the provider call. Pick a lease longer than the provider timeout and shorter than the stale-work alert.
- **Provider status reconciliation.** For deliveries stuck in `unknown`, a scheduled job queries the provider by idempotency key. That job is the difference between "we do not know" and "we sent it twice".
- **Suppression list.** Bounces, complaints, and hard unsubscribes belong in a suppression table checked at create time, before the delivery row exists.
- **Template versioning.** Store the template id and version on the delivery. A template change rolled out mid-campaign must not rewrite what a retry sends.
- **Backpressure.** If due deliveries exceed a healthy queue depth for more than a few minutes, shed low-priority events (marketing) and keep transactional ones.
- **Cost telemetry.** Tag every send with channel and event so a duplicate storm shows up as a spend graph before it shows up as a complaint.

## Bottlenecks

- **Provider rate limits.** The ESP and the SMS aggregator enforce their own quotas. Workers that ignore `429` and retry immediately turn a soft limit into a block.
- **Claim contention.** Every worker scans the same partial index. Keep the index partial and the batch small; a full scan over `deliveries` becomes the bottleneck long before the provider does.
- **Table growth.** `deliveries` grows by channel count times notification count. Partition by month and archive delivered rows after the retention window.
- **Payload size.** Embedding a rendered email body in `deliveries` makes the due-index scan heavy. Store the template id and data, and render at send time.
- **One slow channel.** A 30-second SMS timeout with 50 concurrency stalls 50 workers. Split pools per channel and set provider timeouts explicitly.
- **Fan-out width.** A broadcast to 2 million users is 2 million delivery inserts. Batch by chunk and schedule with `next_attempt_at` so the queue drains at a controlled rate.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Separate deliveries | Independent retries | More rows |
| Embedded deliveries in Mongo | One read | Update contention |
| Sender interface | Easy to add channels | Provider quirks |
| Idempotency key | No duplicates | Storage and conflict handling |
| Async queue | Reliable retries | Eventual delivery |
| Synchronous send on request | Simple, immediate | Request latency and no retry |
| Retry everything | Never loses a message | Duplicates and endless retries |
| Classified errors | Precise retry policy | Provider-specific mapping |
| Dead letter with replay | Recoverable | More operational surface |
| In-app feed table | Cheap and durable | Another read path for the client |

## Common mistakes

- Retrying a timeout without a provider idempotency key, then blaming the provider for duplicates.
- Holding a row lock across the provider call and calling it a lease.
- Checking preferences inside the sender, which hides suppression in the delivery metrics.
- Retrying `400 invalid recipient` until the attempts counter runs out.
- Fixed-delay retries with no jitter, so the whole backlog retries in lockstep.
- One worker pool for all channels, so the slowest provider sets the throughput of the fastest.
- Storing the rendered body in the queue row and outgrowing the index.
- No `unknown` state, so every timeout is either a duplicate or a lost message.
- A dead-letter state with no replay tool.
- Fanning out on every retry instead of at create time, which multiplies rows.

## Metrics to watch

| Metric | Why it matters | Alert threshold |
| --- | --- | --- |
| Created versus delivered counts per channel | Leaks at any stage of the pipeline | gap above 1 percent |
| Duplicate rate per provider | Idempotency is broken or missing | above 0.01 percent |
| `dead` rate by error kind | Bad recipients, templates, or credentials | above 1 percent of sends |
| Time in `sending` | Provider latency or stuck leases | p99 above the provider timeout |
| `unknown` deliveries older than 10 minutes | Nothing is reconciling | anything above zero |
| Retry depth distribution | Backoff is too short or too long | p95 above 4 attempts |
| Queue depth of due deliveries | Backlog and fan-out bursts | above a 5-minute drain |
| SMS spend per hour | Retry storm or cost attack | above the daily budget divided by 24 |
| Preference suppression rate | Fan-out logic is ignoring preferences | sudden drop to zero |

Verification before a release: a test that creates the same notification twice and asserts one row per channel, a test that runs two workers against the same due batch and asserts no shared delivery, and a shadow send that runs the retry classifier against recorded provider responses.

## Key takeaways

- Notification intent and delivery attempts are separate units.
- The sender interface keeps channels replaceable, and the provider idempotency key is what makes a retry safe.
- Idempotency and retries are required for reliability, and at-least-once is the realistic guarantee.
- Check preferences before enqueueing.
- Claim work atomically and use a lease instead of a long-held lock.
- Classify errors, jitter the backoff, and keep a replay path for dead letters.

## Next

Read [Design an in-memory file system](/topics/design-an-in-memory-file-system) for a data-structure-heavy LLD.
