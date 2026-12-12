---
title: Design a parking lot
summary: Spot allocation, ticket lifecycle, pricing, and concurrency-safe reservation in Express and NestJS with PostgreSQL and MongoDB persistence — plus the barrier, payment, and sweeper failure paths that decide whether the design survives a Saturday morning surge.
difficulty: advanced
topic: design-a-parking-lot
catalogTracks: [backend-system-design]
tags: [system-design, lld, parking-lot, express, nestjs, postgresql, mongodb, concurrency, locking]
objectives:
  - Model parking spots, tickets, and payments with clear invariants
  - Allocate a spot atomically under concurrent requests
  - Implement the same flow in Express and NestJS
  - Persist the design in PostgreSQL and MongoDB
  - Handle the barrier, payment, and abandoned-ticket failure paths
---

## Overview

LotOps operates six garages at a mid-size airport. The largest has eight floors and 12,400 spots split across motorcycle, car, and oversized vehicle classes. Peak entry is a Saturday 09:10 wave: 4,800 vehicles per hour, roughly 1.3 per second on average but 9 per second at the barrier when three arrival lanes discharge at once. Each lane terminal calls `POST /parking/enter`, waits for a ticket, and raises the barrier. If that call takes longer than 800 ms the queue reaches the street.

The incident that set the design requirements was small and expensive. An early build read an available spot, then wrote the ticket in a second statement. During the surge, two transactions read the same spot on floor 3, both inserted an active ticket, and both barriers opened. Two cars drove to one space, one blocked the ramp, and the floor gridlocked. Throughput fell from 480 vehicles per hour per lane to 90, and a human had to walk the floor with a radio. The fix was not a bigger server. It was moving the invariant into the database: one active ticket per spot, enforced by a partial unique index, and allocation expressed as a single conditional update.

This is what a parking-lot LLD question is really testing — **state and concurrency**, not the class diagram. Two cars must not receive the same spot, a ticket must not be paid twice, and a ticket that nobody ever closes must eventually return its spot.

## What a parking-lot design does — and what it does not do

| The design does | Production use |
| --- | --- |
| Allocate one compatible spot per vehicle, atomically | The barrier opens only after the spot is committed |
| Hold the spot for the life of a ticket | Occupancy and capacity become queryable facts |
| Price the stay through a pluggable strategy | Hourly, flat-rate, event, and validation pricing |
| Close a ticket exactly once with one payment | No double charge when the terminal retries |
| Release capacity on exit or abandonment | The lot does not leak spots over a month |
| Report live occupancy per floor and per type | "Lot full" for cars while motorbike spots stay free |
| Keep an auditable ticket and payment trail | Disputes and revenue reconciliation |

| The design does not do by itself | Use instead |
| --- | --- |
| Capture money and handle fraud | A payment provider such as Stripe with an idempotency key |
| Read plates from a camera | An ANPR vendor, with the ticket as the fallback identity |
| Drive the barrier hardware | A gate controller with a signed, retried, idempotent command |
| Sell monthly passes and reserved bays | A separate reservations calendar that subtracts capacity |
| Revenue recognition and accounting periods | The finance ledger, fed by settled tickets |
| Physical capacity planning and simulation | A traffic model; this system reports what happened |
| Multi-tenant operator billing | A SaaS control plane above the garage database |
| Detect a car parked in the wrong spot | Enforcement rounds or occupancy sensors |

> [!INFO]
> A "spot" is a row with a status, not a boolean. `available`, `occupied`, and `maintenance` are all normal states, and the maintenance state is what keeps a closed ramp out of allocation without a code deploy. Modelled this way, occupancy is one grouped count, and the invariant is one partial index.

## Requirements

Functional:

- Support multiple floors and spot types: motorcycle, car, truck.
- Issue a ticket and reserve a compatible spot.
- Charge by duration with a pluggable pricing strategy.
- Accept payment and close the ticket.
- Release a reservation if the driver leaves or the ticket expires.
- Be safe under concurrent entry and exit.

Non-functional, from the incident above:

- p99 entry under 300 ms inside the database, 800 ms end to end including the barrier.
- Zero double allocations. This is a correctness requirement, not a performance target.
- Survive a terminal retry: the same `POST /parking/:ticketId/exit` five times must charge once.
- Reclaim spots from tickets abandoned for 30 days in a background job, never in the request path.

## Core entities

```mermaid title="Parking lot domain model"
classDiagram
  class ParkingLot {
    +id
    +name
    +allocate(vehicle) Ticket
    +release(ticketId) void
  }
  class Floor {
    +id
    +level
  }
  class Spot {
    +id
    +type
    +status
  }
  class Vehicle {
    +id
    +plate
    +type
  }
  class Ticket {
    +id
    +enteredAt
    +exitedAt
    +amountDue
    +status
  }
  class Payment {
    +id
    +ticketId
    +amount
    +status
  }
  class PricingStrategy {
    <<interface>>
    +price(ticket) Money
  }
  ParkingLot --> Floor
  Floor --> Spot
  ParkingLot --> Ticket
  Ticket --> Vehicle
  Ticket --> Spot
  Ticket --> Payment
  ParkingLot --> PricingStrategy
```

The invariants that the rest of the lesson protects:

- A spot has at most one active ticket.
- A ticket has exactly one spot and zero or one successful payment.
- A closed ticket cannot be paid again.
- A ticket that is closed has already released its spot.

## How it works

Entry is a short transaction with one ordering rule: **commit the spot before you open the barrier**. Everything else is derived.

1. Begin a transaction on one pooled connection.
2. Find the nearest compatible available spot and lock it. `FOR UPDATE SKIP LOCKED` makes concurrent callers skip rows another transaction already holds instead of queueing behind them, so 9 simultaneous entries take 9 different rows.
3. Flip that spot to `occupied` and insert the ticket in the same transaction.
4. Commit. Only now does the API answer the terminal, which raises the barrier.

Exit is a second transaction: read the ticket `FOR UPDATE`, price the stay from `entered_at`, insert or capture the payment, close the ticket, free the spot. If the payment is taken outside the database — usually it is — the ordering becomes: charge with an idempotency key, then close. The idempotency key is what makes the terminal's retry safe.

```mermaid title="Entry and exit across the barrier and the API"
sequenceDiagram
  participant G as Gate terminal
  participant A as Parking API
  participant P as PostgreSQL
  participant M as Payment provider
  G->>A: POST enter with plate and type
  A->>P: BEGIN
  A->>P: SELECT available spot FOR UPDATE SKIP LOCKED
  A->>P: UPDATE spot to occupied
  A->>P: INSERT ticket
  A->>P: COMMIT
  A-->>G: ticket id and spot label
  G->>G: Raise the barrier
  G->>A: POST ticketId exit
  A->>P: SELECT ticket FOR UPDATE
  A->>A: Price the stay
  A->>M: Capture with idempotency key
  M-->>A: Captured or declined
  A->>P: Close ticket and free the spot
  A-->>G: Amount and receipt
```

Allocation policy is "nearest available spot of a compatible type", ordered by `floor_level, spot_number`. Real operators often want a bias — fill the top floor first, or keep two floors for monthly pass holders — and that is a change to one `ORDER BY`, not to the algorithm. Pricing is a strategy object so hourly, flat, and event tariffs can be swapped without touching allocation.

## Core implementation

Pricing is pure: given two timestamps and a spot type, return integer minor units. It has no database dependency and no clock of its own, which is exactly what makes the boundary cases testable.

```ts tab="Pricing strategy" group="parking-core" groupTitle="The parking service: pricing, Express, NestJS"
// shared/pricing.ts
export type SpotType = "motorcycle" | "car" | "truck";

export interface PricingStrategy {
  price(enteredAt: Date, exitedAt: Date, type: SpotType): number;
}

export class HourlyPricing implements PricingStrategy {
  private readonly rates: Record<SpotType, number> = {
    motorcycle: 200,
    car: 500,
    truck: 1200,
  };

  price(enteredAt: Date, exitedAt: Date, type: SpotType): number {
    // Any started hour is billed. A 61 minute stay is two hours at 500 = 1000.
    const hours = Math.max(1, Math.ceil((exitedAt.getTime() - enteredAt.getTime()) / 3_600_000));
    return hours * this.rates[type];
  }
}

export class FlatRatePricing implements PricingStrategy {
  constructor(private readonly flatMinor: number) {}

  price(_enteredAt: Date, _exitedAt: Date, _type: SpotType): number {
    // Event tariffs ignore duration, but keep the same interface so the
    // ticket close path does not branch on the pricing model.
    return this.flatMinor;
  }
}
```

```ts tab="Express" group="parking-core"
// express/parking/parking.service.ts
import { Pool, PoolClient } from "pg";
import { HourlyPricing, PricingStrategy, SpotType } from "../../shared/pricing";

export class ParkingService {
  constructor(
    private readonly db: Pool,
    private readonly pricing: PricingStrategy = new HourlyPricing()
  ) {}

  async enter(plate: string, type: SpotType) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const spot = await this.reserveSpot(client, type);
      if (!spot) throw new Error("NO_SPOT_AVAILABLE");

      const ticket = await client.query(
        `INSERT INTO tickets (plate, spot_id, vehicle_type, status)
         VALUES ($1, $2, $3, 'active')
         RETURNING id, entered_at`,
        [plate, spot.id, type]
      );
      // Commit before answering: the barrier opens on the response, so a
      // rolled-back transaction must never have opened a gate.
      await client.query("COMMIT");
      return ticket.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async exit(ticketId: string) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      // FOR UPDATE serializes two terminals pressing exit for the same ticket.
      const { rows } = await client.query(
        `SELECT t.*, s.type AS spot_type
           FROM tickets t JOIN spots s ON s.id = t.spot_id
          WHERE t.id = $1 AND t.status = 'active'
          FOR UPDATE OF t`,
        [ticketId]
      );
      const ticket = rows[0];
      if (!ticket) throw new Error("TICKET_NOT_FOUND");

      const amount = this.pricing.price(ticket.entered_at, new Date(), ticket.spot_type);
      await client.query(
        `UPDATE tickets SET status = 'paid', exited_at = now(), amount_due = $2 WHERE id = $1`,
        [ticketId, amount]
      );
      await client.query(`UPDATE spots SET status = 'available' WHERE id = $1`, [ticket.spot_id]);
      await client.query("COMMIT");
      return { ticketId, amount };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async reserveSpot(client: PoolClient, type: string) {
    // One statement does the read, the lock, and the write. SKIP LOCKED lets
    // concurrent entries walk past each other instead of forming a queue.
    const { rows } = await client.query(
      `UPDATE spots SET status = 'occupied'
        WHERE id = (
          SELECT id FROM spots
           WHERE type = $1 AND status = 'available'
           ORDER BY floor_level, spot_number
           FOR UPDATE SKIP LOCKED
           LIMIT 1
        )
        RETURNING id, type`,
      [type]
    );
    return rows[0];
  }
}
```

```ts tab="NestJS" group="parking-core"
// nestjs/parking/parking.service.ts
import { Inject, Injectable, ConflictException, NotFoundException } from "@nestjs/common";
import { Pool, PoolClient } from "pg";
import { PG_POOL } from "../database/pg.provider";
import { HourlyPricing, PricingStrategy, SpotType } from "../../shared/pricing";

@Injectable()
export class ParkingService {
  constructor(
    @Inject(PG_POOL) private readonly db: Pool,
    private readonly pricing: PricingStrategy = new HourlyPricing()
  ) {}

  async enter(plate: string, type: SpotType) {
    return this.withTransaction(async (client) => {
      const spot = await this.reserveSpot(client, type);
      if (!spot) throw new ConflictException("NO_SPOT_AVAILABLE");
      const { rows } = await client.query(
        `INSERT INTO tickets (plate, spot_id, vehicle_type, status)
         VALUES ($1, $2, $3, 'active')
         RETURNING id, entered_at`,
        [plate, spot.id, type]
      );
      return rows[0];
    });
  }

  async exit(ticketId: string) {
    return this.withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT t.*, s.type AS spot_type
           FROM tickets t JOIN spots s ON s.id = t.spot_id
          WHERE t.id = $1 AND t.status = 'active'
          FOR UPDATE OF t`,
        [ticketId]
      );
      const ticket = rows[0];
      if (!ticket) throw new NotFoundException("TICKET_NOT_FOUND");
      const amount = this.pricing.price(ticket.entered_at, new Date(), ticket.spot_type);
      await client.query(
        `UPDATE tickets SET status = 'paid', exited_at = now(), amount_due = $2 WHERE id = $1`,
        [ticketId, amount]
      );
      await client.query(`UPDATE spots SET status = 'available' WHERE id = $1`, [ticket.spot_id]);
      return { ticketId, amount };
    });
  }

  // The transaction wrapper is the only real difference from the Express
  // version: NestJS gives us DI for the pool, not a different concurrency model.
  private async withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async reserveSpot(client: PoolClient, type: string) {
    const { rows } = await client.query(
      `UPDATE spots SET status = 'occupied'
        WHERE id = (
          SELECT id FROM spots
           WHERE type = $1 AND status = 'available'
           ORDER BY floor_level, spot_number
           FOR UPDATE SKIP LOCKED
           LIMIT 1
        )
        RETURNING id, type`,
      [type]
    );
    return rows[0];
  }
}
```

The Express adapter is a thin router and the NestJS adapter a thin controller. Both are wiring, not logic — the invariant lives in the service and the schema.

```ts tab="Express routes" group="parking-adapters" groupTitle="HTTP adapters over the same service"
// express/parking/parking.routes.ts
import { Router } from "express";
import { Pool } from "pg";
import { ParkingService } from "./parking.service";

export function parkingRoutes(db: Pool) {
  const router = Router();
  const service = new ParkingService(db);

  router.post("/parking/enter", async (req, res, next) => {
    try {
      const ticket = await service.enter(req.body.plate, req.body.type);
      res.status(201).json(ticket);
    } catch (error) {
      next(error);
    }
  });

  router.post("/parking/:ticketId/exit", async (req, res, next) => {
    try {
      res.json(await service.exit(req.params.ticketId));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
```

```ts tab="NestJS controller" group="parking-adapters"
// nestjs/parking/parking.controller.ts
import { Body, Controller, Param, Post } from "@nestjs/common";
import { ParkingService } from "./parking.service";
import { SpotType } from "../../shared/pricing";

@Controller("parking")
export class ParkingController {
  constructor(private readonly parking: ParkingService) {}

  @Post("enter")
  enter(@Body() body: { plate: string; type: SpotType }) {
    return this.parking.enter(body.plate, body.type);
  }

  @Post(":ticketId/exit")
  exit(@Param("ticketId") ticketId: string) {
    return this.parking.exit(ticketId);
  }
}
```

```ts tab="NestJS module" group="parking-adapters"
// nestjs/parking/parking.module.ts
import { Module } from "@nestjs/common";
import { ParkingController } from "./parking.controller";
import { ParkingService } from "./parking.service";
import { PG_POOL, makePool } from "../database/pg.provider";

@Module({
  controllers: [ParkingController],
  providers: [ParkingService, { provide: PG_POOL, useFactory: makePool }],
})
export class ParkingModule {}
```

## Persistence

```sql tab="PostgreSQL schema" group="parking-persistence" groupTitle="The same model in PostgreSQL and MongoDB"
-- postgres/parking.sql
CREATE TABLE spots (
  id           BIGSERIAL PRIMARY KEY,
  floor_level  INTEGER NOT NULL,
  spot_number  TEXT NOT NULL,
  type         TEXT NOT NULL CHECK (type IN ('motorcycle', 'car', 'truck')),
  status       TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied', 'maintenance')),
  UNIQUE (floor_level, spot_number)
);

CREATE TABLE tickets (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plate        TEXT NOT NULL,
  spot_id      BIGINT NOT NULL REFERENCES spots (id),
  vehicle_type TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paid', 'cancelled')),
  entered_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  exited_at    TIMESTAMPTZ,
  amount_due   BIGINT
);

CREATE TABLE payments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id       UUID NOT NULL REFERENCES tickets (id),
  amount_minor    BIGINT NOT NULL CHECK (amount_minor > 0),
  status          TEXT NOT NULL CHECK (status IN ('authorized', 'captured', 'refunded', 'failed')),
  provider_ref    TEXT,
  idempotency_key TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A terminal retry reuses the key, so the duplicate capture is rejected here
  -- instead of charging the customer twice.
  UNIQUE (ticket_id, idempotency_key)
);

-- At most one active ticket per spot.
CREATE UNIQUE INDEX tickets_one_active_per_spot
  ON tickets (spot_id)
  WHERE status = 'active';

CREATE INDEX spots_available_idx
  ON spots (type, floor_level, spot_number)
  WHERE status = 'available';

CREATE INDEX tickets_abandoned_idx
  ON tickets (entered_at)
  WHERE status = 'active';
```

```ts tab="MongoDB models" group="parking-persistence"
// mongo/parking.model.ts
import { Schema, model } from "mongoose";

const SpotSchema = new Schema({
  floorLevel: { type: Number, required: true },
  spotNumber: { type: String, required: true },
  type: { type: String, enum: ["motorcycle", "car", "truck"], required: true },
  status: { type: String, enum: ["available", "occupied", "maintenance"], default: "available" },
});
SpotSchema.index({ type: 1, status: 1, floorLevel: 1, spotNumber: 1 });
SpotSchema.index({ floorLevel: 1, spotNumber: 1 }, { unique: true });

const TicketSchema = new Schema(
  {
    plate: { type: String, required: true },
    spotId: { type: Schema.Types.ObjectId, ref: "Spot", required: true },
    vehicleType: String,
    status: { type: String, enum: ["active", "paid", "cancelled"], default: "active" },
    enteredAt: { type: Date, default: Date.now },
    exitedAt: Date,
    amountDue: Number,
  },
  { timestamps: true }
);
// Partial index, the MongoDB equivalent of the PostgreSQL partial unique index.
TicketSchema.index({ spotId: 1 }, { unique: true, partialFilterExpression: { status: "active" } });

export const Spot = model("Spot", SpotSchema);
export const Ticket = model("Ticket", TicketSchema);
```

```ts tab="MongoDB allocate" group="parking-persistence"
// mongo/parking.repository.ts
import { Spot, Ticket } from "./parking.model";

export async function enter(plate: string, type: string) {
  // The filter carries the state check, so the find and the flip are one
  // atomic document operation. Only one caller can match a given spot.
  const spot = await Spot.findOneAndUpdate(
    { type, status: "available" },
    { $set: { status: "occupied" } },
    { sort: { floorLevel: 1, spotNumber: 1 }, new: true }
  );
  if (!spot) throw new Error("NO_SPOT_AVAILABLE");

  try {
    return await Ticket.create({ plate, spotId: spot._id, vehicleType: type });
  } catch (error) {
    // The ticket insert failed, so the spot must go back to the pool. This is
    // compensation, not a rollback: it is a second write that can itself fail.
    await Spot.updateOne({ _id: spot._id }, { $set: { status: "available" } });
    throw error;
  }
}
```

For exit, use a MongoDB transaction when the deployment is a replica set: update the ticket, insert the payment, and release the spot in one session. Without transactions, make the exit step idempotent and retry the release.

> [!WARNING]
> The MongoDB version above is two documents, so it is not atomic. A crash between `findOneAndUpdate` and `Ticket.create` leaves an occupied spot with no ticket, and the compensation write is itself fallible. Run it against a replica set inside `session.withTransaction`, or run a reconciliation job that frees spots with no active ticket for more than a few minutes. The PostgreSQL version does not have this hole because both writes share one transaction.

## Concurrency and failure handling

```ts tab="Idempotent close" group="parking-hardening" groupTitle="The three failure paths that actually cost money"
// shared/close-ticket.ts
import { PoolClient } from "pg";

export async function closeTicket(client: PoolClient, ticketId: string, amountMinor: number) {
  // Conditional update: only an active ticket can be closed. A second press of
  // the exit button updates zero rows and reads back the amount already stored,
  // so the caller can answer without charging again.
  const { rows } = await client.query(
    `UPDATE tickets
        SET status = 'paid', exited_at = now(), amount_due = $2
      WHERE id = $1 AND status = 'active'
      RETURNING id, amount_due`,
    [ticketId, amountMinor]
  );
  if (rows[0]) return { closed: true, amountMinor: Number(rows[0].amount_due) };

  const existing = await client.query(`SELECT status, amount_due FROM tickets WHERE id = $1`, [ticketId]);
  if (!existing.rows[0]) throw new Error("TICKET_NOT_FOUND");
  return { closed: false, amountMinor: Number(existing.rows[0].amount_due ?? amountMinor) };
}
```

```ts tab="Abandoned ticket sweeper" group="parking-hardening"
// shared/sweeper.sql
-- Release spots held by tickets that never exited. Run every five minutes on a
-- schedule, never inline with a request. One statement, so the ticket update and
-- the spot release cannot drift apart.
WITH abandoned AS (
  UPDATE tickets
     SET status = 'cancelled', exited_at = now()
   WHERE status = 'active'
     AND entered_at < now() - interval '30 days'
  RETURNING spot_id
)
UPDATE spots s
   SET status = 'available'
  FROM abandoned a
 WHERE s.id = a.spot_id
   AND s.status = 'occupied';
```

```ts tab="Error mapping" group="parking-hardening"
// express/parking/error-handler.ts
import type { NextFunction, Request, Response } from "express";

export function parkingErrorHandler(
  error: unknown,
  _request: Request,
  response: Response,
  next: NextFunction
) {
  const pgError = error as { code?: string; message?: string };

  // unique_violation: tickets_one_active_per_spot fired. Another transaction
  // won the spot between our lock and our insert. Retry-safe for the terminal.
  if (pgError.code === "23505") {
    return response.status(409).json({ error: "spot_taken", retryable: true });
  }
  // serialization_failure and deadlock_detected: retry the whole entry once.
  if (pgError.code === "40001" || pgError.code === "40P01") {
    return response.status(503).json({ error: "contention", retryable: true });
  }
  if (pgError.message === "NO_SPOT_AVAILABLE") {
    return response.status(409).json({ error: "lot_full", retryable: false });
  }
  if (pgError.message === "TICKET_NOT_FOUND") {
    return response.status(404).json({ error: "ticket_not_found", retryable: false });
  }
  return next(error);
}
```

> [!WARNING]
> Freeing the spot inside the same transaction that charges the customer is the ordering mistake that creates free parking. If the payment call is inside the transaction and the provider is slow, the row lock on the spot is held for the duration of the call; if the transaction then rolls back after a successful charge, the spot returns to the pool while the car is still parked. Charge first with an idempotency key, then close and free in a short transaction, and make the close conditional on `status = 'active'`.

## Production notes

- **Connection pool.** Entry and exit each need one connection for one short transaction. Size the pool to the gateway concurrency, not to the number of terminals; a 9 per second burst against a 300 ms transaction needs about 3 connections, but spawn-on-demand clients will break under a retry storm.
- **Timeouts.** A statement timeout of 2 seconds on the entry transaction turns a lock pile-up into a clean 503 instead of a barrier queue that never clears. Set the terminal's own HTTP timeout above the database timeout so it sees the error rather than a socket hang-up.
- **Barrier commands are idempotent.** Opening a gate twice is harmless; opening it never is. Key the command by `ticket_id` and retry.
- **Occupancy reads.** Use a read replica for the dashboard and a grouped count with the same partial index predicate. Do not run `SELECT count(*) FROM spots WHERE status = 'available'` on the primary during the surge.
- **Deploys.** The partial unique index is created `CONCURRENTLY` and never dropped and recreated; a window without it is a window where double allocation is possible.
- **Maintenance mode.** Take a floor out of allocation by setting spots to `maintenance` in one `UPDATE`, not by a feature flag. The allocation query already excludes them.

## Bottlenecks

- **Single-row hotspot.** Every entry touches the same "best" spot candidates. With `ORDER BY floor_level, spot_number`, the first floor's remaining spots are the hot rows; `SKIP LOCKED` turns contention into spread rather than a stall, but a nearly full lot serializes on a handful of rows.
- **Lock waits in exit.** Two terminals pressing exit for one ticket queue behind `FOR UPDATE`. That is correct, but a leaked lock from a crashed request can hold a spot until the statement timeout fires.
- **Connection saturation.** Entry transactions hold a connection across the round trips between the lock and the commit. Slow network to the database lengthens that hold.
- **Index bloat.** The partial index is rewritten for every ticket close and insert. Long-lived occupancy with no `VACUUM` shows up as a slow allocation query that was fast last month.
- **Sweeper cost.** A large `UPDATE` over abandoned tickets takes row locks and writes WAL. Batch it with `LIMIT` and sleep between batches when the lot is large.
- **Payment provider latency.** The exit path inherits the provider's tail. A 2 second p99 at the provider becomes a 2 second barrier queue.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Atomic DB reservation | Simple, correct | One round trip per entry |
| In-memory lock | Fast | Incorrect across multiple API nodes |
| `SKIP LOCKED` allocation | Concurrent entries never queue on the same row | Slightly uneven floor filling |
| Partial unique index | Database-level invariant | Needs status-aware design |
| Embedded tickets in Mongo | Fewer collections | Harder cross-document transactions |
| Sweeper for abandoned tickets | Recovers capacity | Background complexity |
| Charge then close | No free parking | Two systems to keep idempotent |
| Capacity counter instead of a query | O(1) "lot full" answer | A counter that can drift from the rows |

## Common mistakes

- Reading a spot and then writing the ticket in two statements, which the 09:10 surge converts into two cars in one space.
- Adding `SKIP LOCKED` but forgetting the partial unique index, so a bug in the application has no backstop.
- Opening the barrier before the transaction commits, then rolling back.
- Charging the customer inside the transaction that holds the spot lock.
- Using `FOR UPDATE` without `SKIP LOCKED` on the allocation query, which serializes every entry behind the first.
- Letting a "no spot available" error return `500`, so the terminal retries into an already full lot.
- Forgetting the `maintenance` status, then closing a ramp and still allocating its spots.
- Storing `amount_due` as a float and producing receipts that do not reconcile.
- Freeing a spot when the payment fails, instead of leaving the ticket active and letting the driver retry.
- Running the sweeper without an upper bound and locking the ticket table during peak.
- Assuming a MongoDB two-document entry is atomic because it feels atomic.

## Metrics to watch

- **Entry p50, p95, p99.** Alert above 300 ms at the database and 800 ms end to end.
- **`spot_taken` 409 rate.** Expected to be near zero. A sustained nonzero rate means a concurrent writer is bypassing the allocation path.
- **Active tickets per spot.** `SELECT spot_id, count(*) FROM tickets WHERE status = 'active' GROUP BY spot_id HAVING count(*) > 1` must always be empty; run it as a synthetic check.
- **Occupancy by type and floor.** A floor that fills to 100 percent while another sits at 20 percent is an `ORDER BY` or signage problem, not a capacity problem.
- **Exit duration and payment capture latency, split.** The difference tells you whether the barrier queue is your database or your provider.
- **`cancelled` tickets created by the sweeper per run.** A spike means terminals are not closing tickets, not that drivers are abandoning cars.
- **Duplicate payment attempts rejected by the idempotency key.** This is the metric that proves the retry path works.
- **Lock wait time and statement timeouts** on the tickets and spots tables.

## Verification

- Unit-test pricing boundaries: 1 minute, 61 minutes, 24 hours, and a zero-length stay.
- Concurrency-test 100 parallel entries against 10 spots; assert exactly 10 succeed, 90 fail with `NO_SPOT_AVAILABLE`, and exactly 10 active tickets exist.
- Assert the partial unique index rejects a second active ticket for the same spot with SQLSTATE `23505`, not with an application check.
- Press exit three times in parallel and assert one payment row and one `paid` ticket.
- Kill the process between spot reservation and ticket insert and assert the reconciliation or transaction leaves no occupied spot without an active ticket.
- Test rollback: a failed ticket insert returns the spot to `available`.

```ts tab="Pricing boundaries" group="parking-tests" groupTitle="Tests worth writing before the interview"
// tests/pricing.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { HourlyPricing } from "../shared/pricing";

const pricing = new HourlyPricing();
const entered = new Date("2026-03-14T09:00:00Z");
const after = (minutes: number) => new Date(entered.getTime() + minutes * 60_000);

test("bills at least one hour", () => {
  assert.equal(pricing.price(entered, after(1), "car"), 500);
});

test("rounds a started hour up", () => {
  assert.equal(pricing.price(entered, after(61), "car"), 1000);
});

test("prices per spot type", () => {
  assert.equal(pricing.price(entered, after(60), "motorcycle"), 200);
  assert.equal(pricing.price(entered, after(60), "truck"), 1200);
});
```

```ts tab="Concurrency test" group="parking-tests"
// tests/parking.concurrency.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { ParkingService } from "../express/parking/parking.service";

test("100 concurrent entries against 10 spots yield 10 tickets", async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const service = new ParkingService(db);

  const results = await Promise.allSettled(
    Array.from({ length: 100 }, (_, index) => service.enter(`TEST-${index}`, "car"))
  );

  const issued = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter(
    (result) => result.status === "rejected" && String(result.reason) === "Error: NO_SPOT_AVAILABLE"
  );

  assert.equal(issued.length, 10);
  assert.equal(rejected.length, 90);

  const { rows } = await db.query(
    `SELECT count(*)::int AS active FROM tickets WHERE status = 'active'`
  );
  assert.equal(rows[0].active, 10);

  await db.end();
});
```

## Key takeaways

- The invariant is "one active ticket per spot"; enforce it in the database with a partial unique index, not only in application code.
- Allocate with an atomic conditional update — `FOR UPDATE SKIP LOCKED` in PostgreSQL, a filtered `findOneAndUpdate` in MongoDB — never a read-then-write.
- Commit before you open the barrier, and charge before you close the ticket.
- Pricing is a strategy; allocation is the concurrency-critical path.
- Every ticket path needs an idempotency story: the exit button, the payment capture, and the retry all arrive twice.
- Express and NestJS differ in wiring, not in the transaction logic.

## Next

Read [Design a rate limiter](/topics/design-a-rate-limiter) for another concurrency-sensitive component, and [Design Splitwise](/topics/design-splitwise) for a different data-modeling exercise.
