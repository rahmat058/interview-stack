---
title: Design a ticket booking system for flash sales
summary: Waiting rooms, seat holds, no-oversell guarantees, reservation expiry, payment retries, and PostgreSQL plus MongoDB models under extreme concurrency.
difficulty: advanced
topic: design-a-ticket-booking-system-for-flash-sales
catalogTracks: [backend-system-design]
tags: [system-design, hld, flash-sale, concurrency, booking, postgresql, mongodb]
objectives:
  - Protect the inventory database from a traffic spike
  - Hold seats without overselling under concurrency
  - Expire abandoned holds and retry payment safely
  - Model reservations in PostgreSQL and events in MongoDB
---

## Overview

A flash sale concentrates enormous demand onto a small inventory in seconds. The system must admit users fairly, hold seats atomically, expire unpaid holds, and keep retries idempotent. The database should see a controlled trickle, not the full spike.

## Requirements

- Browse an event and select seats.
- Hold seats for a short window, for example 10 minutes.
- Confirm payment and issue tickets.
- Release expired holds automatically.
- Prevent overselling, including under retries.
- Fair admission during extreme spikes.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Concurrent users | 1M | Waiting room and queue |
| Seats | 100k | Small inventory, high contention |
| Peak requests | 50k/s | Rate limiting and admission control |
| Hold duration | 10 min | Expiry worker and idempotent release |
| Payment p99 | 2 s | Async confirmation and retries |

## API design

```http title="Booking API"
POST /api/v1/events/:eventId/holds
{ "seatIds": ["A1", "A2"], "userId": "u1" }
201 Created
{ "holdId": "h_123", "expiresAt": "2026-05-01T12:10:00Z" }

POST /api/v1/holds/:holdId/confirm
Idempotency-Key: pay-9001-1
{ "paymentToken": "tok_visa" }
200 OK
{ "orderId": "o_9001", "status": "confirmed" }

DELETE /api/v1/holds/:holdId
204 No Content
```

## Data model

### PostgreSQL

```sql title="postgres/booking.sql"
CREATE TABLE seats (
  id         BIGSERIAL PRIMARY KEY,
  event_id   UUID NOT NULL,
  label      TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'available'
               CHECK (status IN ('available', 'held', 'sold')),
  version    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (event_id, label)
);

CREATE TABLE holds (
  id          UUID PRIMARY KEY,
  event_id    UUID NOT NULL,
  user_id     UUID NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'confirmed', 'expired', 'released')),
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE hold_seats (
  hold_id UUID NOT NULL REFERENCES holds (id) ON DELETE CASCADE,
  seat_id BIGINT NOT NULL REFERENCES seats (id),
  PRIMARY KEY (hold_id, seat_id),
  UNIQUE (seat_id)
);

CREATE TABLE orders (
  id              UUID PRIMARY KEY,
  hold_id         UUID NOT NULL UNIQUE REFERENCES holds (id),
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_minor    BIGINT NOT NULL,
  status          TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX holds_expiry_idx ON holds (expires_at) WHERE status = 'active';
```

The unique constraint on `hold_seats.seat_id` is the no-oversell guarantee. Even if two transactions race, only one insert succeeds. The version column supports optimistic checks when needed.

### MongoDB

```ts title="mongo/booking-event.model.ts"
import { Schema, model } from "mongoose";

const BookingEventSchema = new Schema(
  {
    holdId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    type: { type: String, required: true },
    payload: { type: Schema.Types.Mixed },
    occurredAt: { type: Date, default: Date.now },
  },
  { collection: "booking_events" }
);

BookingEventSchema.index({ holdId: 1, occurredAt: 1 });

export const BookingEvent = model("BookingEvent", BookingEventSchema);
```

Keep the authoritative seat state in PostgreSQL. MongoDB is a good append-only event log for audit, analytics, and replay.

## Architecture

```mermaid title="Flash-sale booking architecture"
flowchart TD
  Users[Users] --> Waiting[Waiting room]
  Waiting --> Gateway[API gateway]
  Gateway --> Booking[Booking service]
  Booking --> DB[(PostgreSQL seats and holds)]
  Booking --> Redis[(Redis rate limits and locks)]
  Booking --> Queue[Payment queue]
  Queue --> Payment[Payment worker]
  Payment --> Provider[Payment provider]
  Expiry[Expiry worker] --> DB
  Booking --> Events[(MongoDB event log)]
```

The waiting room issues admission tokens at a controlled rate. Only admitted users reach the booking API. Redis handles rate limits and short-lived coordination, but the seat constraint lives in PostgreSQL.

## Seat hold flow

```mermaid title="Hold and confirm a seat"
sequenceDiagram
  participant U as User
  participant B as Booking service
  participant D as PostgreSQL
  participant Q as Payment queue
  participant P as Provider
  U->>B: hold seats
  B->>D: BEGIN
  B->>D: insert hold and hold_seats
  D-->>B: unique seat constraint wins
  B->>D: update seats to held
  B->>D: COMMIT
  B-->>U: hold with expiry
  U->>B: confirm with idempotency key
  B->>Q: enqueue payment
  Q->>P: charge
  P-->>Q: success
  Q->>D: mark order confirmed and seats sold
```

## Concurrency and expiry

- **No oversell** — insert into `hold_seats` with a unique seat constraint inside a transaction. On conflict, return `409 Seat already held`.
- **Fairness** — the waiting room assigns admission tokens with a queue, not a first-come HTTP race.
- **Expiry** — a worker polls the partial index on `holds.expires_at` and releases seats whose holds are past due.
- **Payment retries** — the idempotency key on `orders` makes confirm safe to retry.
- **Lock hotspots** — avoid one global lock per event. The unique constraint is finer-grained and scales better.

```ts title="express/booking.service.ts"
export async function holdSeats(input: HoldInput) {
  return withTransaction(db, async (client) => {
    const hold = await client.query(
      `INSERT INTO holds (id, event_id, user_id, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')
       RETURNING id, expires_at`,
      [input.holdId, input.eventId, input.userId]
    );

    for (const seatId of input.seatIds) {
      await client.query(
        `INSERT INTO hold_seats (hold_id, seat_id) VALUES ($1, $2)`,
        [input.holdId, seatId]
      );
      await client.query(
        `UPDATE seats SET status = 'held' WHERE id = $1 AND status = 'available'`,
        [seatId]
      );
    }

    return hold.rows[0];
  });
}
```

Any unique violation rolls the whole transaction back, so a partial hold cannot leak.

## Bottlenecks and trade-offs

| Bottleneck | Mitigation |
| --- | --- |
| Traffic spike | Waiting room and admission tokens |
| Seat contention | Unique constraint and short transactions |
| Payment latency | Async confirmation and idempotent retries |
| Abandoned holds | Expiry worker and partial index |
| Hot event rows | Partition by event and keep transactions small |

| Decision | Strength | Cost |
| --- | --- | --- |
| Waiting room | Protects the database | Extra queue infrastructure |
| Unique seat constraint | Strong no-oversell guarantee | Conflict handling in the app |
| Async payment | Absorbs provider latency | More states to reconcile |
| MongoDB event log | Audit and replay | Eventual analytics |

## Common mistakes

- Checking availability with a read, then updating without a constraint.
- Holding the entire event with one global lock.
- Forgetting to release seats after payment failure.
- Retrying confirm without an idempotency key.
- Letting the waiting room be bypassable through a direct API call.

## Key takeaways

- Protect inventory with a database constraint, not application logic alone.
- Admit users through a waiting room so the database sees a controlled rate.
- Expire holds and reconcile payments explicitly.
- Keep transactions short and the event log append-only.

## Next

Read [Design Uber](/topics/design-uber) for another high-volume, stateful system.
