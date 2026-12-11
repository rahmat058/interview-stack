---
title: Design a parking lot
summary: Spot allocation, ticket lifecycle, pricing, and concurrency-safe reservation in Express and NestJS with PostgreSQL and MongoDB persistence.
difficulty: advanced
topic: design-a-parking-lot
catalogTracks: [backend-system-design]
tags: [system-design, lld, parking-lot, express, nestjs, postgresql, mongodb]
objectives:
  - Model parking spots, tickets, and payments with clear invariants
  - Allocate a spot atomically under concurrent requests
  - Implement the same flow in Express and NestJS
  - Persist the design in PostgreSQL and MongoDB
---

## Overview

A parking lot has floors, spots of different types, vehicles, tickets, and payments. The interview is mostly about **state and concurrency**: two cars must not receive the same spot, a ticket must not be paid twice, and an abandoned reservation must return to the pool.

I model the lot as a set of spots with a status, and the ticket as the unit that owns a spot for a time window.

## Requirements

- Support multiple floors and spot types: motorcycle, car, truck.
- Issue a ticket and reserve a compatible spot.
- Charge by duration with a pluggable pricing strategy.
- Accept payment and close the ticket.
- Release a reservation if the driver leaves or the ticket expires.
- Be safe under concurrent entry and exit.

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

The invariants:

- A spot has at most one active ticket.
- A ticket has exactly one spot and zero or one successful payment.
- A closed ticket cannot be paid again.

## Allocation and pricing

Allocation policy: find the nearest available spot whose type matches the vehicle, then reserve it atomically. Pricing is a strategy so hourly, flat, and event pricing can be swapped without touching allocation.

```ts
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
    const hours = Math.max(1, Math.ceil((exitedAt.getTime() - enteredAt.getTime()) / 3_600_000));
    return hours * this.rates[type];
  }
}
```

## Express implementation

```ts title="express/parking/parking.service.ts"
import { Pool, PoolClient } from "pg";
import { HourlyPricing } from "./pricing";

export class ParkingService {
  constructor(private readonly db: Pool, private readonly pricing = new HourlyPricing()) {}

  async enter(plate: string, type: "motorcycle" | "car" | "truck") {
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

`FOR UPDATE SKIP LOCKED` lets concurrent requests skip a spot that another transaction has already locked, so two cars never reserve the same row.

```ts title="express/parking/parking.routes.ts"
import { Router } from "express";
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

## NestJS implementation

```ts title="nestjs/parking/parking.module.ts"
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

```ts title="nestjs/parking/parking.service.ts"
import { Inject, Injectable, ConflictException, NotFoundException } from "@nestjs/common";
import { Pool, PoolClient } from "pg";
import { PG_POOL } from "../database/pg.provider";
import { HourlyPricing } from "./pricing";

@Injectable()
export class ParkingService {
  constructor(
    @Inject(PG_POOL) private readonly db: Pool,
    private readonly pricing = new HourlyPricing()
  ) {}

  async enter(plate: string, type: "motorcycle" | "car" | "truck") {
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

```ts title="nestjs/parking/parking.controller.ts"
import { Body, Controller, Param, Post } from "@nestjs/common";
import { ParkingService } from "./parking.service";

@Controller("parking")
export class ParkingController {
  constructor(private readonly parking: ParkingService) {}

  @Post("enter")
  enter(@Body() body: { plate: string; type: "motorcycle" | "car" | "truck" }) {
    return this.parking.enter(body.plate, body.type);
  }

  @Post(":ticketId/exit")
  exit(@Param("ticketId") ticketId: string) {
    return this.parking.exit(ticketId);
  }
}
```

## PostgreSQL persistence

```sql title="postgres/parking.sql"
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

-- At most one active ticket per spot.
CREATE UNIQUE INDEX tickets_one_active_per_spot
  ON tickets (spot_id)
  WHERE status = 'active';

CREATE INDEX spots_available_idx
  ON spots (type, floor_level, spot_number)
  WHERE status = 'available';
```

The partial unique index is the database-level guarantee. Even if application logic races, the second insert fails.

## MongoDB persistence

With MongoDB, reserve a spot with one atomic `findOneAndUpdate`. The filter includes `status: "available"`, so only one caller can win.

```ts title="mongo/parking.model.ts"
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
TicketSchema.index({ spotId: 1 }, { unique: true, partialFilterExpression: { status: "active" } });

export const Spot = model("Spot", SpotSchema);
export const Ticket = model("Ticket", TicketSchema);
```

```ts title="mongo/parking.repository.ts"
import { Spot, Ticket } from "./parking.model";

export async function enter(plate: string, type: string) {
  const spot = await Spot.findOneAndUpdate(
    { type, status: "available" },
    { $set: { status: "occupied" } },
    { sort: { floorLevel: 1, spotNumber: 1 }, new: true }
  );
  if (!spot) throw new Error("NO_SPOT_AVAILABLE");

  try {
    return await Ticket.create({ plate, spotId: spot._id, vehicleType: type });
  } catch (error) {
    await Spot.updateOne({ _id: spot._id }, { $set: { status: "available" } });
    throw error;
  }
}
```

For exit, use a MongoDB transaction when the deployment is a replica set: update the ticket, insert the payment, and release the spot in one session. Without transactions, make the exit step idempotent and retry the release.

## Concurrency and edge cases

- **Two cars, one spot** — `FOR UPDATE SKIP LOCKED` or an atomic `findOneAndUpdate` guarantees one winner.
- **Payment retries** — key the payment by `ticket_id` with a unique constraint, or use an idempotency key.
- **Abandoned reservations** — a sweeper releases `active` tickets that exceeded a max stay, or moves them to `cancelled`.
- **Maintenance spots** — excluded from allocation by status.
- **Spot type mismatch** — validate vehicle type against spot type before reserving.

## Tests

- Unit-test pricing boundaries: 1 minute, 61 minutes, 24 hours.
- Concurrency-test 100 parallel entries against 10 spots; assert exactly 10 active tickets.
- Assert the partial unique index rejects a second active ticket for the same spot.
- Test exit idempotency: the same ticket cannot be paid twice.
- Test rollback: a failed ticket insert returns the spot to `available`.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Atomic DB reservation | Simple, correct | One round trip per entry |
| In-memory lock | Fast | Incorrect across multiple API nodes |
| Partial unique index | Database-level invariant | Needs status-aware design |
| Embedded tickets in Mongo | Fewer collections | Harder cross-document transactions |
| Sweeper for abandoned tickets | Recovers capacity | Background complexity |

## Key takeaways

- The invariant is "one active ticket per spot"; enforce it in the database.
- Allocate with an atomic conditional update, never a read-then-write.
- Pricing is a strategy; allocation is the concurrency-critical path.
- Express and NestJS differ in wiring, not in the transaction logic.

## Next

Read [Design a rate limiter](/topics/design-a-rate-limiter) for another concurrency-sensitive component, and [Design Splitwise](/topics/design-splitwise) for a different data-modeling exercise.
