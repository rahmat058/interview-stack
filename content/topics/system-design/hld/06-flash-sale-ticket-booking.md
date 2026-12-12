---
title: Design a ticket booking system for flash sales
summary: A stadium on-sale where 1M users fight over 60k seats — waiting-room admission, seat claims that cannot oversell, PostgreSQL constraint design against MongoDB audit events, hold expiry with SKIP LOCKED, idempotent payment confirmation, and the metrics that prove the database saw a trickle instead of the spike.
difficulty: advanced
topic: design-a-ticket-booking-system-for-flash-sales
catalogTracks: [backend-system-design]
tags: [system-design, hld, flash-sale, concurrency, booking, postgresql, mongodb, waiting-room, idempotency]
objectives:
  - Protect the inventory database from a traffic spike with admission control
  - Hold seats without overselling under concurrency, using a database constraint
  - Expire abandoned holds and retry payment safely, including the late-webhook race
  - Model reservations in PostgreSQL and events in MongoDB
  - Recognize when the sale queue, not the database, is the bottleneck
---

## Overview

A flash sale concentrates enormous demand onto a small inventory in seconds. The system must admit users fairly, hold seats atomically, expire unpaid holds, and keep retries idempotent. The database should see a controlled trickle, not the full spike.

The scenario for this lesson is a stadium tour on-sale at `10:00:00` for a 60,000-seat venue. Around 1.2 million authenticated fans have the page open; the marketing email fires at 09:59. In the first ten seconds the edge sees roughly 400k requests, and 250k of them reach the seat map in the same minute. The inventory is tiny — 60k rows in `seats` — and every one of those rows is contested by hundreds of people at once.

That shape is what breaks naive designs. The dangerous failure is not "the site was slow for two minutes"; it is "the site was slow, and seat A1 was sold twice, so two verified customers arrive at the same seat and one of them has to be refunded at the door." Everything below is organized around making that specific outcome impossible while keeping the primary database at a few hundred writes per second.

> [!INFO]
> A flash sale is a queueing problem with a small database problem inside it. Sixty thousand rows fit in memory easily; what does not fit is 250k concurrent transactions against the same rows. The design work is throttling the door, not sharding `seats`.

## What this design does — and what it does not do

A booking system is a small state machine wrapped in a large traffic problem. Being explicit about the boundary keeps the interview focused.

| This design does | Why it belongs here |
| --- | --- |
| Admit users through a waiting room at a controlled rate | Keeps the database write rate below its ceiling during the spike |
| Claim seats with a database uniqueness guarantee | Enforces at-most-one active claim per seat, even under races and retries |
| Keep hold transactions short and bounded | Lock waits stay in milliseconds, so throughput stays high |
| Expire abandoned holds and release seats | Returns inventory to the sale without manual intervention |
| Confirm payment idempotently | A retried confirm cannot create a second order |
| Append every state change to an event log | Audit, support tooling, and post-sale reconciliation |
| Serve a cached availability count per section | Lets the seat map render without hitting the hot table |

| This design does not do by itself | Where it belongs |
| --- | --- |
| Guarantee the payment provider charged exactly once | Provider idempotency keys plus a reconciliation job |
| Detect bots, scalpers, and credential farms | Bot management, device fingerprinting, identity checks |
| Enforce a globally fair order across regions | Queue lanes per region and per sale cohort |
| Handle refunds, exchanges, and transfers | A separate order and refunds service |
| Render a usable seat map for 250k clients | Frontend: virtualized map, section-level counters |
| Price tiers, fees, and tax | The pricing/catalog service, read at hold time |
| Prevent staff overrides or blocked seats | An admin service that touches the same constraints |

> [!WARNING]
> Never call the payment provider inside the hold or confirm transaction. A 2-second provider call inside a transaction holds row locks on seats for 2 seconds each; at 1,000 requests per second the queue behind those locks collapses the database. Enqueue the payment, commit, then let a worker drive the provider call.

## Requirements

- Browse an event and select seats.
- Hold seats for a short window, for example 10 minutes.
- Confirm payment and issue tickets.
- Release expired holds automatically.
- Prevent overselling, including under retries.
- Fair admission during extreme spikes.
- Every state change is auditable after the sale.
- A client that loses connectivity can retry without creating a second hold or order.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Concurrent users | 1M | Waiting room and queue |
| Seats | 100k | Small inventory, high contention |
| Peak requests | 50k/s | Rate limiting and admission control |
| Hold duration | 10 min | Expiry worker and idempotent release |
| Payment p99 | 2 s | Async confirmation and retries |

The numbers interact in ways worth stating out loud:

- **Admission rate follows inventory, not traffic.** With a 10-minute hold TTL, the sale can turn over the whole venue at most `60,000 / 600 = 100` seats per second. If an average hold takes 2 seats, admitting about 50 hold requests per second saturates the sale for its entire duration. Admitting 5,000 per second does not sell seats faster; it only produces conflicts.
- **The database sees a predictable load.** 50 admitted holds/s at roughly 8 ms per transaction occupies under one connection-second per second — a fraction of a 20-connection pool. The spike is absorbed by the queue, not the primary.
- **Conflict rate is a tuning signal.** A healthy on-sale shows a rising `409` rate as inventory depletes; a flat zero with sold-out inventory means the availability cache is lying, and a spike at second zero means the door is too wide.
- **Storage is trivial, audit is not.** 60k seats, maybe 200k holds over the sale, and one event document per state change — millions of small MongoDB documents, which is a write-throughput question, not a capacity question.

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

| Response | Meaning | What the client should do |
| --- | --- | --- |
| `201` with `expiresAt` | Seats claimed atomically | Count down locally, confirm before expiry |
| `409` | One or more seats were claimed by someone else | Refresh the seat map, offer alternatives |
| `410` | Hold expired or was released | Start over; never silently re-hold |
| `422` | Payment declined | Hold stays active until expiry; allow a retry |
| `429` with `Retry-After` | No admission token, or admission token spent | Return to the waiting room |
| `200` on a repeated `Idempotency-Key` | The original order, replayed | Treat as success, do not render a second order |

## Data model

The authoritative state is relational: seats, holds, and orders have invariants that a constraint enforces better than application code. MongoDB is used for the append-only event log, which nobody joins against during the sale.

```sql tab="PostgreSQL" group="booking-model" groupTitle="Authoritative inventory versus the audit trail"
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

-- The expiry worker scans only live holds, so this partial index stays small.
CREATE INDEX holds_expiry_idx ON holds (expires_at) WHERE status = 'active';

-- Support tooling: "what did this user hold, and when" without a table scan.
CREATE INDEX holds_user_created_idx ON holds (user_id, created_at DESC);
```

```ts tab="MongoDB" group="booking-model"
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

// One document per state change. Support can reconstruct any hold's history
// from this index range, which is why writes are unconditional inserts.
export const BookingEvent = model("BookingEvent", BookingEventSchema);
```

Keep the authoritative seat state in PostgreSQL. MongoDB is a good append-only event log for audit, analytics, and replay. The event writer must be fire-and-forget with a bounded retry: an audit-log outage must not fail a sale, but a silent gap must be visible in the metrics.

The unique constraint on `hold_seats.seat_id` is the no-oversell guarantee. Even if two transactions race, only one insert succeeds. The version column supports optimistic checks when needed.

Note that `hold_seats` is the real source of truth for "who owns this seat". The `seats.status` column is a denormalized convenience for the seat map and reporting, and it can never be allowed to disagree with `hold_seats` for longer than one sweep interval.

## How it works

Three mechanisms carry the design: admission, the atomic claim, and expiry.

1. **Admission.** The waiting room issues short-lived signed tokens at a rate derived from remaining inventory. Only a request carrying a valid, unconsumed token reaches the booking API. This is the only thing that keeps the database's write rate flat while traffic is 20x the safe rate.
2. **Atomic claim.** The hold insert and the seat inserts happen in one transaction. The unique constraint on `hold_seats.seat_id` decides the winner; the application never decides who gets a seat.
3. **Logical expiry plus a physical sweep.** A hold whose `expires_at` has passed is already invalid at read time, so a release does not wait for the worker. The worker only reconciles `seats.status` and cleans up rows.

```mermaid title="Seat lifecycle across hold confirm and expiry"
flowchart LR
  Available[Seat available] -->|hold insert wins| Held[Seat held]
  Held -->|payment confirmed| Sold[Seat sold]
  Held -->|hold expires or is released| Available
  Sold -->|refund approved| Available
  Held -->|confirm after expiry| Rejected[Rejected or refunded]
```

The last edge matters more than it looks. Because a confirm can arrive after `expires_at` — the browser was asleep, the provider webhook was retried, the queue was backed up — the confirm path must re-read the hold under a lock and reject or refund rather than resurrect the hold.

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

## Waiting room and admission control

The waiting room is the cheapest possible answer to the expensive problem: it converts an unbounded read-and-write storm into a bounded, ordered stream. It is also the easiest part to cheat, because a queue is only as good as the door.

```mermaid title="Admission token before the seat write"
sequenceDiagram
  participant U as User
  participant W as Waiting room
  participant R as Redis
  participant B as Booking API
  U->>W: join sale for event
  W->>R: add to sorted set scored by join time
  R-->>W: queue position and estimated wait
  W-->>U: position and poll interval
  U->>W: poll status
  W->>R: reserve an admission slot
  R-->>W: slot granted
  W-->>U: signed admission token with short expiry
  U->>B: POST holds with token
  B->>R: consume token once
  B->>B: proceed to seat claim
```

Rules that keep it honest:

- **The token is the only door.** The booking API rejects any hold request without a valid token signature, a matching `eventId`, and an unexpired `exp`. A gateway or CDN rule that forwards `/api/v1/events/*/holds` directly bypasses the queue entirely.
- **Tokens are single-use.** `SET admission:<token> 1 NX EX 120` consumes one atomically; refreshing the page must not grant a second claim.
- **Admission rate is computed from inventory.** Publish `seats_remaining` and derive the rate from it, so the queue drains at the pace the sale can actually serve.
- **Queue positions are monotonic per cohort.** Sort by join time with a per-user dedupe key so a user rejoining does not jump the line.
- **Waiters need something to look at.** Position, estimated wait, and a heartbeat keep users from hammering refresh, which is itself a load source.
- **Drain, do not cut.** When inventory hits zero, close the sale for new holders but let admitted holds finish confirming; otherwise you create paid-but-unseated customers.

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

The code below is the whole write path: the claim, the confirm, the sweep, and the settlement. Note what is *not* inside any transaction: network calls, emails, and event-log writes all happen after commit.

```ts tab="Express claim" group="booking-write" groupTitle="The write path in Express and NestJS"
export async function holdSeats(input: HoldInput) {
  return withTransaction(db, async (client) => {
    const hold = await client.query(
      `INSERT INTO holds (id, event_id, user_id, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')
       RETURNING id, expires_at`,
      [input.holdId, input.eventId, input.userId]
    );

    for (const seatId of input.seatIds) {
      // The unique constraint on hold_seats.seat_id is the arbiter.
      // A conflict aborts the transaction, so a partial hold cannot leak.
      await client.query(
        `INSERT INTO hold_seats (hold_id, seat_id) VALUES ($1, $2)`,
        [input.holdId, seatId]
      );
      await client.query(
        `UPDATE seats SET status = 'held', version = version + 1
          WHERE id = $1 AND status = 'available'`,
        [seatId]
      );
    }

    return hold.rows[0];
  });
}

// Route level: 23505 is the unique_violation SQLSTATE.
app.post("/api/v1/events/:eventId/holds", async (request, response) => {
  try {
    const hold = await holdSeats({
      holdId: crypto.randomUUID(),
      eventId: request.params.eventId,
      userId: request.user.id,
      seatIds: request.body.seatIds,
    });
    response.status(201).json(hold);
  } catch (error) {
    if (error.code === "23505") {
      return response.status(409).json({ error: "seat_already_held" });
    }
    throw error;
  }
});
```

```ts tab="NestJS confirm" group="booking-write"
@Controller("api/v1/holds")
export class HoldsController {
  constructor(private readonly holds: HoldsService) {}

  @Post(":holdId/confirm")
  confirm(
    @Param("holdId") holdId: string,
    @Headers("idempotency-key") idempotencyKey: string,
    @Body() body: ConfirmDto
  ) {
    // The service owns idempotency: the same key always resolves to
    // the same order row, no matter how many times the client retries.
    return this.holds.confirm(holdId, idempotencyKey, body.paymentToken);
  }
}

@Injectable()
export class HoldsService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async confirm(holdId: string, idempotencyKey: string, paymentToken: string) {
    return withTransaction(this.db, async (client) => {
      // Lock the hold so a concurrent expiry sweep cannot flip it mid-confirm.
      const hold = await client.query(
        `SELECT id, status, expires_at FROM holds WHERE id = $1 FOR UPDATE`,
        [holdId]
      );
      const row = hold.rows[0];
      if (!row) throw new NotFoundException("hold_not_found");
      if (row.status !== "active" || row.expires_at < new Date()) {
        throw new ConflictException("hold_expired");
      }

      await client.query(
        `INSERT INTO orders (id, hold_id, idempotency_key, amount_minor, status)
         VALUES ($1, $2, $3, $4, 'pending')
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [crypto.randomUUID(), holdId, idempotencyKey, this.priceOf(holdId)]
      );

      await client.query(
        `UPDATE holds SET status = 'confirmed' WHERE id = $1`,
        [holdId]
      );

      // In production, enqueue the provider call after this commit.
      return { orderId: idempotencyKey, status: "pending_payment" };
    });
  }
}
```

```ts tab="Expiry sweep" group="booking-write"
// Runs every 5 seconds. SKIP LOCKED lets several workers drain the backlog
// without waiting on each other or on a confirm transaction.
export async function expireHolds(db: Pool, batch = 500) {
  const { rows } = await db.query(
    `WITH due AS (
       SELECT id FROM holds
        WHERE status = 'active' AND expires_at < now()
        ORDER BY expires_at
        LIMIT $1
        FOR UPDATE SKIP LOCKED
     )
     UPDATE holds h SET status = 'expired'
       FROM due
      WHERE h.id = due.id
     RETURNING h.id`,
    [batch]
  );

  if (rows.length === 0) return 0;

  const ids = rows.map((row) => row.id);

  // Free the seat rows first: the unique constraint is what lets a new
  // buyer claim them. The seats.status column is only the read model.
  const released = await db.query(
    `DELETE FROM hold_seats WHERE hold_id = ANY($1) RETURNING seat_id`,
    [ids]
  );
  const seatIds = released.rows.map((row) => row.seat_id);

  await db.query(
    `UPDATE seats SET status = 'available', version = version + 1
      WHERE id = ANY($1) AND status = 'held'`,
    [seatIds]
  );

  return rows.length;
}
```

```ts tab="Payment settle" group="booking-write"
// The queue worker and the provider webhook can both arrive.
// Both paths converge on the same conditional update, so replays are free.
export async function settlePayment(input: {
  providerRef: string;
  holdId: string;
  outcome: "paid" | "declined";
}) {
  return withTransaction(db, async (client) => {
    const order = await client.query(
      `UPDATE orders
          SET status = $2
        WHERE hold_id = $1 AND status = 'pending'
      RETURNING id`,
      [input.holdId, input.outcome === "paid" ? "confirmed" : "failed"]
    );

    if (order.rowCount === 0) {
      // Already settled, or the hold expired before the webhook landed.
      // Never resurrect a released hold here: refund instead.
      await enqueueRefundIfPaid(client, input.providerRef);
      return;
    }

    if (input.outcome === "paid") {
      await client.query(
        `UPDATE seats SET status = 'sold'
          WHERE id IN (SELECT seat_id FROM hold_seats WHERE hold_id = $1)`,
        [input.holdId]
      );
    } else {
      // Release immediately so the seats go back on sale.
      await client.query(`DELETE FROM hold_seats WHERE hold_id = $1`, [
        input.holdId,
      ]);
      await client.query(`UPDATE holds SET status = 'released' WHERE id = $1`, [
        input.holdId,
      ]);
    }
  });
}
```

Two database details make this work under load. First, set `lock_timeout` and `statement_timeout` on the booking role so a wedged transaction cannot hold seat rows indefinitely. Second, insert seats in a deterministic order (sorted by `seat_id`) when a hold covers several seats: two transactions that lock the same rows in opposite order deadlock, and retries during a sale are latency nobody can afford.

> [!INFO]
> `SELECT ... FOR UPDATE SKIP LOCKED` is what lets the expiry sweep and the confirm path coexist. Without `SKIP LOCKED` the sweep blocks on holds that are being confirmed, and the backlog grows exactly when the sale is hottest.

## Production notes

- **Sell the seats, not the status column.** Read availability from `hold_seats` (or a cache of it) when correctness matters; treat `seats.status` as a read model the sweep repairs.
- **Warm the sale.** Load the event's seats into cache, close out stale holds, and pre-open database connections minutes before `10:00:00`. A cold pool plus a cold cache on second zero is the classic self-inflicted outage.
- **Set the hold TTL from the payment budget.** A 10-minute hold with a 2-second provider p99 leaves enormous slack; a 2-minute hold against a slow 3-D Secure flow burns real customers. Pick the TTL from measured payment completion, not from a round number.
- **Rate limit per user and per device** in Redis before the queue, behind a coarse Nginx limit.
- **Snapshot before the sale.** Take a backup and record `seats`, `holds`, and `orders` counts at `T-5m`; post-sale reconciliation starts by comparing against that snapshot.
- **Deploy before, not during.** Freeze schema changes for the sale window and keep the previous release warm until the last hold is confirmed.
- **Have a kill switch.** A flag that closes holds, drains the queue, and keeps confirm working is worth more than any autoscaler during a runaway sale.
- **Rehearse with a load test that asserts invariants**, not just latency: afterwards, `sold + held + available` must equal capacity, and no seat may appear in two active holds.

## Bottlenecks

| Bottleneck | How you recognize it | Mitigation |
| --- | --- | --- |
| Traffic spike | Edge rps far above admission rate; queue wait p99 climbing | Waiting room and admission tokens |
| Seat contention | Rising `409` rate, lock wait under 50 ms | Unique constraint and short transactions |
| Payment latency | Orders stuck in `pending` past the provider p99 | Async confirmation and idempotent retries |
| Abandoned holds | `active` holds with a past `expires_at` | Expiry worker and partial index |
| Hot event rows | One event dominating `pg_stat_statements` | Partition by event and keep transactions small |
| `seats` row churn | Constant updates to the same section counters | Batch read-model updates, cache availability |
| Connection pool exhaustion | Growing acquire wait, `too many clients` | Size the pool to CPU and hold the queue instead |
| Expiry worker lag | Sweep batch always full, backlog growing | More workers with `SKIP LOCKED`, smaller batches |

The most common real bottleneck is not the database at all: it is the queue's admission arithmetic. If the token rate is higher than the sale can serve, the queue looks healthy while every admitted user hits a `409`, and the support load arrives before the revenue does.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Waiting room | Protects the database | Extra queue infrastructure |
| Unique seat constraint | Strong no-oversell guarantee | Conflict handling in the app |
| Async payment | Absorbs provider latency | More states to reconcile |
| MongoDB event log | Audit and replay | Eventual analytics |
| Hard delete of `hold_seats` on expiry | The constraint frees seats instantly | History lives only in the audit log |
| Short hold TTL | Inventory turns over quickly | Real customers lose seats while paying |
| Long hold TTL | Better completion rate | Seats sit idle and the sale moves slowly |
| Redis pre-deduction of seats | Very fast rejection of losers | Two sources of truth to reconcile |
| PostgreSQL as the only arbiter | One source of truth, simple reasoning | Every attempt pays a database write |

Pre-deducting in Redis is the trade-off most candidates get wrong. It makes the happy path faster but creates the one bug you cannot afford: Redis says a seat exists and PostgreSQL says it does not. If you add it, PostgreSQL stays the authority and Redis may only ever *under*-count availability.

## Common mistakes

- Checking availability with a read, then updating without a constraint.
- Holding the entire event with one global lock.
- Forgetting to release seats after payment failure.
- Retrying confirm without an idempotency key.
- Letting the waiting room be bypassable through a direct API call.
- Calling the payment provider inside the seat transaction.
- Treating `seats.status` as the source of truth and letting it drift from `hold_seats`.
- Expiring holds with a 15-minute cron, so released inventory reappears long after the sale moved on.
- Confirming a hold that has already expired instead of rejecting or refunding it.
- Treating a `409` as an error: during a hot sale it is the constraint doing its job, and it belongs in the metrics as a normal outcome.
- Forgetting an index on `(event_id, label)` for the seat-map query, so the map hits a sequential scan at the worst possible moment.

## Metrics to watch

- `hold_requests_total{outcome}` — `created`, `conflict`, `no_admission`, `validation_failed`.
- Hold transaction p50/p95/p99 plus `pg_stat_activity` lock wait time.
- `seats_remaining` and its depletion curve; a flat curve under admitted traffic means stale cache.
- `holds_expired_total`, `holds_released_by_payment_failure_total`, and expired-then-confirmed attempts.
- `orders_pending_older_than(2 x provider p99)` — the leading indicator of reconciliation work.
- Payment provider success rate, p99 latency, and webhook lag.
- Queue depth, admission grants per second, token reuse rejections, and queue wait p99.
- Invariant gauges: `sold + active_holds + available` must equal capacity, and oversells must be exactly zero with a page-level alert.
- MongoDB event write failures and decode errors.

## Key takeaways

- Protect inventory with a database constraint, not application logic alone.
- Admit users through a waiting room so the database sees a controlled rate.
- Expire holds and reconcile payments explicitly.
- Keep transactions short and the event log append-only.
- Derive the admission rate from inventory and hold TTL; that arithmetic, not autoscaling, sets the pace of the sale.
- Every write that can be retried needs an idempotency key, and every state change deserves an audit row.

## Next

Read [Design Uber](/topics/design-uber) for another high-volume, stateful system, then [Design a movie ticket booking system](/topics/design-a-movie-ticket-booking-system) for the LLD version of the same seat-claim problem.
