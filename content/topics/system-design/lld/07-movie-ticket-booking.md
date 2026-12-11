---
title: Design a movie ticket booking system
summary: Seat maps, temporary holds, payment confirmation, concurrency, and Express plus NestJS implementations with PostgreSQL and MongoDB.
difficulty: advanced
topic: design-a-movie-ticket-booking-system
catalogTracks: [backend-system-design]
tags: [system-design, lld, booking, seats, concurrency, express, nestjs, postgresql, mongodb]
objectives:
  - Model shows, seats, holds, and orders
  - Prevent double booking with database constraints
  - Expire unpaid holds and release seats
  - Implement the flow in Express and NestJS
---

## Overview

A movie ticket system shows seat maps, lets a user hold seats, and confirms the booking after payment. The central invariant is that a seat can be sold once per show. Temporary holds make the user experience smooth without locking seats forever.

## Requirements

- List movies, theaters, shows, and seat maps.
- Hold one or more seats for a short window.
- Confirm payment and issue tickets.
- Release expired holds.
- Prevent double booking.
- Support cancellations and refunds.

## Core entities

```mermaid title="Booking domain model"
classDiagram
  class Movie {
    +id
    +title
  }
  class Show {
    +id
    +movieId
    +startsAt
    +priceMinor
  }
  class Seat {
    +id
    +showId
    +label
    +status
  }
  class Hold {
    +id
    +userId
    +expiresAt
  }
  class Order {
    +id
    +holdId
    +status
    +idempotencyKey
  }
  Movie --> Show
  Show --> Seat
  Hold --> Seat
  Order --> Hold
```

## Hold flow

```mermaid title="Hold then confirm"
sequenceDiagram
  participant U as User
  participant H as Hold service
  participant D as PostgreSQL
  participant P as Payment
  U->>H: hold seats
  H->>D: begin
  H->>D: insert hold and hold_seats
  D-->>H: unique constraint wins
  H->>D: commit
  H-->>U: hold expiresAt
  U->>H: confirm with idempotency key
  H->>P: charge
  P-->>H: success
  H->>D: mark seats sold and order confirmed
```

## Express implementation

```ts title="express/booking/hold.service.ts"
import { Pool } from "pg";

export class HoldService {
  constructor(private readonly db: Pool) {}

  async hold(showId: string, userId: string, seatIds: string[]) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const hold = await client.query(
        `INSERT INTO holds (show_id, user_id, expires_at)
         VALUES ($1, $2, now() + interval '10 minutes') RETURNING id, expires_at`,
        [showId, userId]
      );
      for (const seatId of seatIds) {
        await client.query(
          `INSERT INTO hold_seats (hold_id, seat_id) VALUES ($1, $2)`,
          [hold.rows[0].id, seatId]
        );
      }
      await client.query("COMMIT");
      return hold.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
```

## NestJS implementation

```ts title="nestjs/booking/hold.service.ts"
import { Inject, Injectable, ConflictException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/pg.provider";

@Injectable()
export class HoldService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async hold(showId: string, userId: string, seatIds: string[]) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `INSERT INTO holds (show_id, user_id, expires_at)
         VALUES ($1, $2, now() + interval '10 minutes') RETURNING id, expires_at`,
        [showId, userId]
      );
      const values = seatIds.map((_, index) => `($1, $${index + 2})`).join(", ");
      await client.query(
        `INSERT INTO hold_seats (hold_id, seat_id) VALUES ${values}`,
        [rows[0].id, ...seatIds]
      );
      await client.query("COMMIT");
      return rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictException("SEAT_ALREADY_HELD");
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
```

## PostgreSQL persistence

```sql title="postgres/booking.sql"
CREATE TABLE shows (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  movie_id    UUID NOT NULL,
  starts_at   TIMESTAMPTZ NOT NULL,
  price_minor BIGINT NOT NULL
);

CREATE TABLE seats (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id  UUID NOT NULL REFERENCES shows (id) ON DELETE CASCADE,
  label    TEXT NOT NULL,
  status   TEXT NOT NULL DEFAULT 'available'
             CHECK (status IN ('available', 'held', 'sold')),
  UNIQUE (show_id, label)
);

CREATE TABLE holds (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id    UUID NOT NULL REFERENCES shows (id),
  user_id    UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status     TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE hold_seats (
  hold_id UUID NOT NULL REFERENCES holds (id) ON DELETE CASCADE,
  seat_id UUID NOT NULL REFERENCES seats (id),
  PRIMARY KEY (hold_id, seat_id),
  UNIQUE (seat_id)
);

CREATE TABLE orders (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hold_id         UUID NOT NULL UNIQUE REFERENCES holds (id),
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_minor    BIGINT NOT NULL,
  status          TEXT NOT NULL
);

CREATE INDEX holds_expiry_idx ON holds (expires_at) WHERE status = 'active';
```

The `UNIQUE (seat_id)` constraint is the no-double-booking guarantee. The expiry worker uses the partial index to release seats.

## MongoDB persistence

```ts title="mongo/booking-event.model.ts"
import { Schema, model } from "mongoose";

const BookingEventSchema = new Schema(
  {
    showId: { type: String, required: true, index: true },
    holdId: { type: String, index: true },
    userId: String,
    eventType: { type: String, required: true },
    seatIds: [String],
    payload: { type: Schema.Types.Mixed },
    occurredAt: { type: Date, default: Date.now },
  },
  { collection: "booking_events" }
);

export const BookingEvent = model("BookingEvent", BookingEventSchema);
```

Use MongoDB for the event trail and analytics. Seat state is authoritative in PostgreSQL.

## Expiry and idempotency

```ts title="express/booking/expiry.worker.ts"
export async function expireHolds(db: Pool) {
  const { rows } = await db.query(
    `UPDATE holds SET status = 'expired'
      WHERE status = 'active' AND expires_at < now()
      RETURNING id`
  );
  if (rows.length) {
    await db.query(
      `DELETE FROM hold_seats WHERE hold_id = ANY($1::uuid[])`,
      [rows.map((row) => row.id)]
    );
  }
}
```

Confirm must use an idempotency key on `orders`; a retried confirm returns the existing order instead of charging twice.

## Concurrency and edge cases

- **Two users, one seat** — the unique constraint on `hold_seats.seat_id` decides the winner.
- **Expired hold confirmation** — reject if `expires_at < now()`.
- **Payment timeout** — keep the hold active until expiry, then release.
- **Partial seat failure** — the hold transaction rolls back entirely.
- **Cancellation** — mark the order cancelled and return seats to `available` only if policy allows.

## Tests

- Concurrent holds for the same seat yield one success and one conflict.
- Expired holds release seats.
- Confirm with the same idempotency key returns the same order.
- Partial seat failure leaves no hold.
- Cancellation follows the refund policy.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Temporary holds | Good UX | Expiry worker |
| Unique seat constraint | Strong invariant | Conflict handling |
| DB transaction | Atomic hold | Lock contention |
| Event log | Audit | Extra storage |

## Key takeaways

- The seat constraint is the source of truth for double booking.
- Holds need an expiry and a release path.
- Confirm must be idempotent.
- Keep seat state in PostgreSQL and events in MongoDB.

## Next

Read [Design a notification system](/topics/design-a-notification-system) for delivery state and retries.
