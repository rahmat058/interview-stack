---
title: Design a movie ticket booking system
summary: A cinema chain on-sale night — seat maps, temporary holds, the unique-constraint arbiter that prevents double booking, two-phase payment confirmation, expiry sweepers that do not fight a confirm, Express plus NestJS implementations, and the contention and reconciliation metrics that keep an on-sale from melting.
difficulty: advanced
topic: design-a-movie-ticket-booking-system
catalogTracks: [backend-system-design]
tags: [system-design, lld, booking, seats, concurrency, idempotency, express, nestjs, postgresql, mongodb]
objectives:
  - Model shows, seats, holds, and orders as one state machine per seat
  - Prevent double booking with a database constraint instead of application checks
  - Confirm payment without holding a row lock across a provider call
  - Expire unpaid holds without racing a confirmation
  - Decide what belongs in PostgreSQL and what belongs in MongoDB
---

## Overview

A movie ticket system shows seat maps, lets a user hold seats, and confirms the booking after payment. The central invariant is that a seat can be sold once per show. Temporary holds make the user experience smooth without locking seats forever.

The production example in this lesson is a cinema chain with 320 screens selling through `tickets.cinema.example.com`. The show that matters is the Friday 20:00 opening weekend release: 1,400 screens-worth of seats go on sale at once, and the top title sells about 90,000 seats across 40,000 users in the first 60 seconds. A user selects up to six seats, holds them for 10 minutes, and pays. Seat state is authoritative in PostgreSQL; the event trail that feeds analytics and the anti-fraud team lives in MongoDB.

The hard part is not the seat map. It is that three actors touch the same seat at the same time — the user holding it, the user confirming payment for it, and the background sweeper releasing it — and exactly one of them may win.

> [!WARNING]
> The chain's first on-sale shipped the naive expiry sweeper below. It deleted `hold_seats` rows for anything past `expires_at`, and it ran every five seconds without locking the hold. A confirmation that had already captured the card found its seat released in the same second, the seat was resold, and two customers held tickets for the same seat at the same show. The fix is not a bigger timeout; it is a `confirming` state plus row locks, which is what this lesson builds.

## What this design does — and what it does not do

| The design does | Why it belongs here |
| --- | --- |
| A seat state machine per show | Available, held, sold, and released are the only legal states |
| A short hold with an explicit expiry | Users need time to pay without blocking a seat for an hour |
| A unique constraint as the arbiter | The database decides who wins, not a read-then-write check |
| A two-phase confirm | Payment is a network call and must not run inside a seat lock |
| Idempotent confirm | Card capture retries are normal and must not charge twice |
| A sweeper that respects `confirming` | Release and confirm must not race |
| A price snapshot on the order | A price change must not alter a booking in flight |
| An append-only event trail | Support, refunds, and fraud investigations need history |

| The design does not do by itself | Use instead |
| --- | --- |
| Card capture, 3-D Secure, and refunds | A payment provider with its own idempotency keys |
| Dynamic or tiered pricing | A pricing service, with the order storing the snapshot |
| A virtual waiting room for a hot on-sale | A queue in front of the API that admits users at a fixed rate |
| Seat recommendation and social grouping | Application logic over the seat map query |
| Ticket delivery, QR signing, and gate scanning | A ticketing service plus a signing key per show |
| Refund policy enforcement | A policy service with explicit rules per show type |
| Bot and scalper detection | A risk service watching account and payment patterns |
| Physical seat blocking for staff and press | An operator hold type with a longer expiry |
| Cross-show inventory planning | A scheduling service, not the booking transaction |

> [!INFO]
> The seat is the unit of contention, not the show. A single `UNIQUE (seat_id)` index in PostgreSQL will arbitrate 90,000 concurrent users correctly as long as each transaction touches a few rows. Contention becomes a problem at the row level and at the connection pool, never at the "how many users" level.

## How it works

A seat moves through a small state machine per show, and the hold is the object that owns the transition.

1. **Browse.** The seat map query reads seat status plus active holds. It is a read, and it is allowed to be a few hundred milliseconds stale.
2. **Hold.** The user's selected seats are inserted into `hold_seats`, whose `UNIQUE (seat_id)` constraint is the only double-booking check that matters. If two users race, one transaction gets `23505` and the other wins.
3. **Pay.** Confirm first moves the hold to `confirming` and creates a `pending_payment` order with an idempotency key, then commits. Only after that commit does it call the payment provider.
4. **Capture.** A second transaction locks the order, marks the hold `captured`, and flips the seats to `sold`.
5. **Release.** A sweeper expires `active` holds past `expires_at` and deletes their seat rows. It never touches a `confirming` hold; a separate reconciler resolves those.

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
    +status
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

```mermaid title="Seat state for one show"
stateDiagram-v2
  [*] --> available
  available --> held: hold transaction wins
  held --> sold: payment captured
  held --> available: hold expires or is cancelled
  held --> confirming: confirm begins and commits
  confirming --> sold: provider capture succeeds
  confirming --> available: capture fails and order refunds
```

The order of the two diagrams is the whole design. `held` to `confirming` happens inside a database transaction and is what protects the seat from the sweeper. `confirming` to `sold` happens after a network call that can time out, fail, or succeed silently — which is why the order row, not the hold, is the idempotency anchor.

```mermaid title="Hold, confirm, and expire on one seat"
sequenceDiagram
  participant U as User
  participant H as Booking API
  participant D as PostgreSQL
  participant P as Payment provider
  U->>H: hold seats
  H->>D: begin
  H->>D: insert hold and hold_seats
  D-->>H: unique constraint wins or conflicts
  H->>D: commit
  H-->>U: hold expiresAt
  U->>H: confirm with idempotency key
  H->>D: lock hold and set confirming
  H->>D: insert pending order and commit
  H->>P: capture payment
  P-->>H: captured
  H->>D: mark sold and order confirmed
  Note over H,D: sweeper skips holds in confirming
```

## Requirements

- List movies, theaters, shows, and seat maps.
- Hold one or more seats for a short window.
- Confirm payment and issue tickets.
- Release expired holds.
- Prevent double booking.
- Support cancellations and refunds.
- Keep a price snapshot on the order.
- Resolve an ambiguous payment result without charging twice.

## Holds: the constraint is the arbiter

The hold is one transaction: insert the hold, insert its seats. The `UNIQUE (seat_id)` constraint on `hold_seats` means the database, not the application, decides the winner. A pre-check such as "select seats where status = available" is a UX optimisation that lets you return a nicer error, never the correctness check.

```ts tab="Express service" group="booking-hold" groupTitle="Hold seats and confirm payment in both frameworks"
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
        // The UNIQUE (seat_id) index is the arbiter. The first insert wins and
        // every other concurrent hold for that seat fails with 23505.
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

```ts tab="NestJS service" group="booking-hold"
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

```ts tab="Seat map read" group="booking-hold"
import { Pool } from "pg";

/**
 * The read model the seat map renders. It merges the persisted seat status with
 * active holds so a held seat is visible before the sweeper releases it, and it
 * is deliberately allowed to be slightly stale: the hold transaction is the
 * only place where a booking decision is made.
 */
export async function seatMap(db: Pool, showId: string) {
  const { rows } = await db.query(
    `SELECT s.id, s.label, s.status,
            h.expires_at AS held_until
       FROM seats s
       LEFT JOIN hold_seats hs ON hs.seat_id = s.id
       LEFT JOIN holds h
              ON h.id = hs.hold_id
             AND h.status IN ('active', 'confirming')
             AND h.expires_at > now()
      WHERE s.show_id = $1
      ORDER BY s.label`,
    [showId]
  );

  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    status: row.status === "held" && !row.held_until ? "available" : row.status,
    heldUntil: row.held_until,
  }));
}
```

The `LEFT JOIN` with the expiry predicate is doing real work: a hold that expired 200 ms ago is still in the table until the sweeper runs, and the seat map should already show it as available. This is why the read is cheap and also why it must never be used to decide whether a hold succeeds.

## Persistence: seats in PostgreSQL, the trail in MongoDB

```sql tab="PostgreSQL" group="booking-store" groupTitle="Authoritative seats and the event trail"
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
               CHECK (status IN ('active', 'confirming', 'captured', 'expired', 'cancelled'))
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
                    CHECK (status IN ('pending_payment', 'confirmed', 'failed', 'cancelled')),
  provider_ref    TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX holds_expiry_idx ON holds (expires_at) WHERE status = 'active';
CREATE INDEX orders_reconcile_idx ON orders (created_at) WHERE status = 'pending_payment';
```

```ts tab="MongoDB" group="booking-store"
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

The `UNIQUE (seat_id)` constraint is the no-double-booking guarantee. The expiry worker uses the partial index to release seats. Note that `hold_seats` rows are kept after a successful capture: the row is what stops a second hold from being inserted on a sold seat, so deleting it on confirm would reopen the seat immediately.

## Confirm: two phases, one idempotency key

A confirm does three things in three different failure domains. Keep them in three steps and make each one safe to repeat.

```ts tab="Two-phase confirm" group="booking-confirm" groupTitle="Confirm payment without holding a lock across the provider call"
import { Pool } from "pg";
import { payments } from "./payments.client";

export class ConfirmService {
  constructor(private readonly db: Pool) {}

  async confirm(holdId: string, userId: string, idempotencyKey: string) {
    // Phase 1: reserve the decision. This is the only place a seat leaves 'held'.
    const prepared = await this.prepare(holdId, userId, idempotencyKey);
    if (prepared.replayed) return prepared;

    // Phase 2: the provider call. No database locks are held here, so a 4-second
    // provider does not block the show's seat rows for 4 seconds.
    let providerRef: string;
    try {
      providerRef = await payments.capture({
        amountMinor: prepared.amountMinor,
        idempotencyKey: `${idempotencyKey}:capture`,
        reference: prepared.orderId,
      });
    } catch (error) {
      await this.markFailed(prepared.orderId, (error as Error).message);
      throw error;
    }

    // Phase 3: commit the outcome.
    return this.finalize(prepared.orderId, prepared.holdId, providerRef);
  }

  private async prepare(holdId: string, userId: string, idempotencyKey: string) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");

      const existing = await client.query(
        `SELECT id, hold_id, amount_minor, status FROM orders WHERE idempotency_key = $1`,
        [idempotencyKey]
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return { ...existing.rows[0], orderId: existing.rows[0].id, replayed: true };
      }

      // FOR UPDATE on the hold serialises confirm against the sweeper, which
      // takes the same lock before it expires anything.
      const { rows } = await client.query(
        `SELECT h.id, h.user_id, h.status, h.expires_at, s.price_minor
           FROM holds h
           JOIN shows s ON s.id = h.show_id
          WHERE h.id = $1
          FOR UPDATE OF h`,
        [holdId]
      );
      const hold = rows[0];
      if (!hold) throw new Error("HOLD_NOT_FOUND");
      if (hold.user_id !== userId) throw new Error("HOLD_NOT_OWNED");
      if (hold.status === "expired" || hold.status === "cancelled") {
        throw new Error("HOLD_EXPIRED");
      }
      if (new Date(hold.expires_at).getTime() <= Date.now()) throw new Error("HOLD_EXPIRED");

      if (hold.status !== "active") {
        // The hold is confirming or captured, which means a first attempt
        // already got this far. A retry is a replay: return its order instead
        // of charging again. The row lock above guarantees this reads the
        // committed order and not a half-written one.
        const replay = await client.query(
          `SELECT id, amount_minor, status FROM orders WHERE hold_id = $1`,
          [holdId]
        );
        await client.query("COMMIT");
        if (!replay.rows[0]) throw new Error("HOLD_NOT_ACTIVE");
        return { ...replay.rows[0], orderId: replay.rows[0].id, holdId, replayed: true };
      }

      const count = await client.query(
        `SELECT count(*)::int AS seats FROM hold_seats WHERE hold_id = $1`,
        [holdId]
      );
      const amountMinor = hold.price_minor * count.rows[0].seats;

      await client.query(`UPDATE holds SET status = 'confirming' WHERE id = $1`, [holdId]);
      const order = await client.query(
        `INSERT INTO orders (hold_id, idempotency_key, amount_minor, status)
         VALUES ($1, $2, $3, 'pending_payment') RETURNING id`,
        [holdId, idempotencyKey, amountMinor]
      );
      await client.query("COMMIT");
      return { orderId: order.rows[0].id, holdId, amountMinor, replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async finalize(orderId: string, holdId: string, providerRef: string) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE orders SET status = 'confirmed', provider_ref = $2 WHERE id = $1`,
        [orderId, providerRef]
      );
      await client.query(`UPDATE holds SET status = 'captured' WHERE id = $1`, [holdId]);
      await client.query(
        `UPDATE seats SET status = 'sold'
          WHERE id IN (SELECT seat_id FROM hold_seats WHERE hold_id = $1)`,
        [holdId]
      );
      await client.query("COMMIT");
      return { orderId, status: "confirmed" };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async markFailed(orderId: string, reason: string) {
    // The hold is released here rather than by the sweeper, so the seats are
    // sellable again within milliseconds of a declined card.
    await this.db.query(
      `WITH released AS (
         UPDATE holds SET status = 'cancelled'
          WHERE id = (SELECT hold_id FROM orders WHERE id = $1)
            AND status = 'confirming'
          RETURNING id
       )
       DELETE FROM hold_seats WHERE hold_id IN (SELECT id FROM released)`,
      [orderId]
    );
    await this.db.query(
      `UPDATE orders SET status = 'failed' WHERE id = $1 AND status = 'pending_payment'`,
      [orderId]
    );
  }
}
```

```ts tab="Tests" group="booking-confirm"
import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { HoldService } from "../express/booking/hold.service";
import { ConfirmService } from "../express/booking/confirm.service";
import { expireHoldsSafely } from "../express/booking/expiry.worker";

const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const holds = new HoldService(db);
const confirmations = new ConfirmService(db);

test("two concurrent holds for one seat yield one winner", async () => {
  const results = await Promise.allSettled([
    holds.hold("show-1", "user-a", ["seat-1"]),
    holds.hold("show-1", "user-b", ["seat-1"]),
  ]);
  const won = results.filter((result) => result.status === "fulfilled");
  assert.equal(won.length, 1);
  const rejected = results.find((result) => result.status === "rejected");
  assert.match(String((rejected as PromiseRejectedResult).reason), /duplicate key/);
});

test("a retried confirm returns the same order and charges once", async () => {
  const [first, second] = await Promise.all([
    confirmations.confirm("hold-1", "user-a", "idem-1"),
    confirmations.confirm("hold-1", "user-a", "idem-1"),
  ]);
  assert.equal(first.orderId, second.orderId);
  const { rows } = await db.query(
    `SELECT count(*)::int AS orders FROM orders WHERE idempotency_key = 'idem-1'`
  );
  assert.equal(rows[0].orders, 1);
});

test("the sweeper never releases a hold that is confirming", async () => {
  await db.query(`UPDATE holds SET status = 'confirming' WHERE id = 'hold-2'`);
  await db.query(`UPDATE holds SET expires_at = now() - interval '1 minute' WHERE id = 'hold-2'`);
  await expireHoldsSafely(db);
  const { rows } = await db.query(
    `SELECT status, (SELECT count(*)::int FROM hold_seats WHERE hold_id = 'hold-2') AS seats
       FROM holds WHERE id = 'hold-2'`
  );
  assert.equal(rows[0].status, "confirming");
  assert.ok(rows[0].seats > 0);
});

test("an expired hold cannot be confirmed", async () => {
  await db.query(
    `UPDATE holds SET status = 'active', expires_at = now() - interval '1 minute'
      WHERE id = 'hold-3'`
  );
  await assert.rejects(
    () => confirmations.confirm("hold-3", "user-a", "idem-3"),
    /HOLD_EXPIRED/
  );
});
```

A few confirm details are worth stating explicitly, because they are the questions interviewers push on:

- **The provider call is outside the transaction.** Holding a `FOR UPDATE` lock on the hold across a 2-second provider call would serialise every confirm on that show behind the slowest provider response.
- **The hold is `confirming`, not `captured`, during the call.** That state is what the sweeper filters out. A hold stuck in `confirming` for more than a few minutes is a signal, not a normal state.
- **`orders.idempotency_key` is unique.** A retried confirm hits the existing order and returns it. The provider also gets an idempotency key, so a retried capture is deduplicated on both sides.
- **A retry that arrives after the hold moved on is a replay by hold id.** The `orders.hold_id` unique constraint means one hold can only ever produce one order, so the second attempt returns that order without a second charge.
- **Seats become `sold` only after capture.** If the process dies between capture and `finalize`, the reconciler finds a `pending_payment` order and either finalises it or refunds it. Never leave that decision to a user retry.

## Expiry: the naive sweeper and the safe one

The sweeper is where the original incident happened, so it deserves both versions side by side.

```ts tab="Naive sweeper" group="booking-expiry" groupTitle="Why the first expiry worker double booked a seat"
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

```ts tab="Safe sweeper" group="booking-expiry"
import { Pool } from "pg";

const BATCH = 500;

/**
 * Two fixes over the naive version:
 *
 * 1. The UPDATE and the DELETE run in one transaction.
 * 2. Each hold row is locked with SKIP LOCKED before it is expired, and the same
 *    lock is taken by the confirm path. Whichever transaction gets the lock
 *    first decides the seat: a confirm that wins flips the hold to 'confirming'
 *    and the sweeper skips it; a sweeper that wins makes the confirm fail with
 *    HOLD_EXPIRED instead of silently reselling a paid seat.
 */
export async function expireHoldsSafely(db: Pool) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `WITH due AS (
         SELECT id FROM holds
          WHERE status = 'active' AND expires_at < now()
          ORDER BY expires_at
          FOR UPDATE SKIP LOCKED
          LIMIT $1
       )
       UPDATE holds h SET status = 'expired'
         FROM due
        WHERE h.id = due.id
       RETURNING h.id`,
      [BATCH]
    );

    if (rows.length) {
      await client.query(
        `DELETE FROM hold_seats WHERE hold_id = ANY($1::uuid[])`,
        [rows.map((row) => row.id)]
      );
    }
    await client.query("COMMIT");
    return rows.length;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
```

Two extra operational rules make the sweeper boring:

- Run one sweeper per database, not one per API replica. If you must run several, `SKIP LOCKED` keeps them from colliding, but the batch size and interval then need to be tuned together.
- A separate reconciler handles the `confirming` and `pending_payment` states that are older than a few minutes. Those are ambiguous, not expired: the money may or may not have moved.

Confirm must use an idempotency key on `orders`; a retried confirm returns the existing order instead of charging twice.

## Concurrency and edge cases

- **Two users, one seat** — the unique constraint on `hold_seats.seat_id` decides the winner.
- **Expired hold confirmation** — reject if `expires_at < now()`.
- **Payment timeout** — keep the hold active until expiry, then release.
- **Partial seat failure** — the hold transaction rolls back entirely.
- **Cancellation** — mark the order cancelled and return seats to `available` only if policy allows.
- **Provider timeout with an unknown outcome** — leave the order `pending_payment` and let the reconciler ask the provider; never refund and resell on a guess.
- **Hold extension** — extend only while `status = 'active'` and only once per hold, or a script can keep a seat for hours.
- **Seat map staleness** — filter expired holds in the read query so a released seat does not sit greyed out for one sweeper interval.

## Production notes

- **Waiting room before the API.** An on-sale of 40,000 users in 60 seconds should be admitted by a queue at a fixed rate. Every booking request that reaches PostgreSQL costs a connection, and the pool, not the database, is the first thing to saturate.
- **Connection budget.** Size the pool by `users admitted per second × average transaction time`, not by concurrency. A 20-connection pool with a 5 ms hold transaction serves roughly 4,000 holds per second.
- **Price snapshots.** Copy the show price into the order at confirm. A pricing fix applied mid-on-sale must not silently change what a user already agreed to pay.
- **Clock discipline.** All expiry comparisons use the database clock, never the API server's. Two API replicas with 400 ms of skew have produced a seat released while the user was still on the payment page.
- **Refund policy.** Cancellations after `sold` are a refund flow, not a seat release. Reopening a seat to `available` after capture is a business decision with fraud implications.
- **Deploys.** The sweeper and the API must be compatible across a rolling deploy. Adding a new hold status is safe only if both old and new code treat unknown statuses as "do not touch".

> [!WARNING]
> Do not shorten the hold window to solve contention. A 2-minute hold converts a seat-lock problem into a payment-failure problem: users who lose their hold mid-3-D-Secure come back to a seat somebody else already bought, and support volume rises faster than the seat map clears. Keep the hold long enough to pay and make the sweeper honest instead.

## Bottlenecks

- **Hot show row locks.** All holds on one show touch the same `holds` insert path and the same seat rows. Splitting the seat map per screen helps only if the constraint is per seat, which it is.
- **Unique index contention.** Concurrent inserts for the same seat serialise on one index entry. That is the design; the cost is a small wait, not a correctness problem.
- **Connection pool exhaustion.** The first thing to break on an on-sale. Watch wait time, not error count.
- **Provider latency.** A 2-second capture with a `confirming` hold keeps a seat out of inventory for 2 seconds. Timeout the provider well below the hold expiry.
- **Sweeper batch size.** A 25,000-row expiry batch holds locks and bloats `hold_seats`. Batch in the hundreds and run often.
- **Seat map payload.** A 1,400-seat auditorium with per-seat objects is heavy on mobile. Return label plus status and let the client render geometry.
- **Idempotency table growth.** `orders` and `sale_attempts`-style tables grow forever. Archive by show date after the refund window.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Temporary holds | Good UX | Expiry worker |
| Unique seat constraint | Strong invariant | Conflict handling |
| DB transaction | Atomic hold | Lock contention |
| Event log | Audit | Extra storage |
| No holds, confirm only | Maximum sellable inventory | Terrible UX and payment failure rate |
| Long hold | Users finish payment | Seats idle out of inventory |
| Two-phase confirm | No lock across the provider | A `confirming` state to reconcile |
| Single confirm transaction | Simplest code | Holds a lock across a network call |
| Seat state plus hold rows | Fast map read | Two sources to keep consistent |
| Waiting room | Predictable load | Extra hop and a queue UI |

## Common mistakes

- Checking `status = 'available'` and inserting later, which lets two users pay for one seat.
- Calling the payment provider inside the seat transaction and holding row locks for seconds.
- Deleting `hold_seats` on successful confirm, which reopens a sold seat.
- A sweeper that only filters `status = 'active'` but does not lock the row first.
- Using the API server clock for expiry comparisons.
- One sweeper per API replica with no coordination and no `SKIP LOCKED`.
- No price snapshot on the order, so a repricing changes a booking in flight.
- Treating a provider timeout as a failure and reselling the seat before asking the provider.
- Letting a retried confirm without an idempotency key create a second order.
- Returning the whole auditorium geometry from the booking API on every poll.

## Metrics to watch

| Metric | Why it matters | Alert threshold |
| --- | --- | --- |
| Hold conflict rate | Contention on hot seats and shows | above 15 percent of hold attempts |
| Hold to confirm conversion | Payment friction and hold length | below 70 percent on a new release |
| Confirm p99 | Provider latency and lock waits | above 3 seconds |
| `pending_payment` older than 5 minutes | Ambiguous captures to reconcile | anything above zero |
| Holds in `confirming` older than 5 minutes | Stuck confirms | above 0.1 percent |
| Sweeper batch size and duration | Lock pressure on `holds` | batch above 1,000 |
| Pool wait time | Connection exhaustion before errors | p99 above 50 ms |
| Seats sold per show versus capacity | Oversell detector | any capacity breach |

Verification before a release: a test that runs two concurrent holds for the same seat and asserts exactly one winner, a test that runs the sweeper against a `confirming` hold and asserts the seats survive, and a replay of one show's ledger that asserts sold seats plus active hold seats never exceeds capacity.

## Key takeaways

- The seat constraint is the source of truth for double booking.
- Holds need an expiry and a release path.
- Confirm must be idempotent.
- Keep seat state in PostgreSQL and events in MongoDB.
- A `confirming` state plus row locks is what stops the sweeper from reselling a paid seat.
- Never hold a database lock across a payment provider call.

## Next

Read [Design a notification system](/topics/design-a-notification-system) for delivery state and retries.
