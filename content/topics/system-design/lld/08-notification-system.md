---
title: Design a notification system
summary: Notification and delivery models, channel senders, preferences, idempotency, retries, and Express plus NestJS implementations with PostgreSQL and MongoDB.
difficulty: advanced
topic: design-a-notification-system
catalogTracks: [backend-system-design]
tags: [system-design, lld, notifications, express, nestjs, postgresql, mongodb, idempotency]
objectives:
  - Separate notification intent from delivery attempts
  - Model channel senders behind a common interface
  - Implement idempotent creation and retryable delivery
  - Persist state in PostgreSQL and MongoDB
---

## Overview

A notification system accepts an intent such as "tell user 42 that order 9001 shipped" and delivers it over email, SMS, push, or in-app. The low-level design focuses on the sender interface, delivery state, and retry safety. For the platform-scale version, see [Design a scalable notification platform](/topics/design-a-scalable-notification-platform).

## Requirements

- Create a notification for a user and event.
- Deliver over multiple channels.
- Respect per-channel preferences.
- Retry transient failures with backoff.
- Expose delivery status.
- Suppress duplicate requests.

## Core entities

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

## Express implementation

```ts title="express/notifications/notification.service.ts"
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

## NestJS implementation

```ts title="nestjs/notifications/notification.service.ts"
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

## PostgreSQL persistence

```sql title="postgres/notifications.sql"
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
  id              BIGSERIAL PRIMARY KEY,
  notification_id UUID NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  channel         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ,
  last_error      TEXT,
  delivered_at    TIMESTAMPTZ,
  UNIQUE (notification_id, channel)
);

CREATE INDEX deliveries_due_idx ON deliveries (next_attempt_at)
  WHERE status IN ('pending', 'retrying');

CREATE TABLE preferences (
  user_id  UUID NOT NULL,
  channel  TEXT NOT NULL,
  opted_in BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, channel)
);
```

## MongoDB persistence

```ts title="mongo/notification.model.ts"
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

## Retry and preference rules

- Retry only transient errors (`429`, `5xx`, timeouts). Do not retry invalid recipients.
- Backoff exponentially with jitter; after max attempts, move to a dead-letter state.
- Check preferences before enqueueing, not inside the sender.
- Use a deterministic delivery id so a queue replay does not send twice.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Separate deliveries | Independent retries | More rows |
| Embedded deliveries in Mongo | One read | Update contention |
| Sender interface | Easy to add channels | Provider quirks |
| Idempotency key | No duplicates | Storage and conflict handling |
| Async queue | Reliable retries | Eventual delivery |

## Key takeaways

- Notification intent and delivery attempts are separate units.
- The sender interface keeps channels replaceable.
- Idempotency and retries are required for reliability.
- Check preferences before enqueueing.

## Next

Read [Design an in-memory file system](/topics/design-an-in-memory-file-system) for a data-structure-heavy LLD.
