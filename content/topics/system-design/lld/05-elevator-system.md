---
title: Design an elevator system
summary: Elevator state, request scheduling with LOOK, concurrency, and Express plus NestJS implementations backed by PostgreSQL and MongoDB.
difficulty: advanced
topic: design-an-elevator-system
catalogTracks: [backend-system-design]
tags: [system-design, lld, elevator, scheduling, express, nestjs, postgresql, mongodb]
objectives:
  - Model elevators, requests, and direction as a state machine
  - Implement a LOOK scheduling policy
  - Handle concurrent requests without duplicate assignments
  - Persist state and events in PostgreSQL and MongoDB
---

## Overview

An elevator system receives hall calls (floor, direction) and car calls (destination floor), assigns them to cars, and moves cars according to a scheduling policy. The interview tests state modeling, scheduling, and concurrency.

I use the **LOOK** algorithm: a car continues in its direction while there are requests ahead, then reverses. Compared with always returning to a fixed floor, LOOK reduces travel.

## Requirements

- Multiple cars and floors.
- Hall calls and car calls.
- Direction and door state.
- Capacity and weight limits.
- Emergency and maintenance modes.
- Fair assignment across cars.

## Core entities

```mermaid title="Elevator domain model"
classDiagram
  class ElevatorSystem {
    +requestHall(floor, direction)
    +requestCar(elevatorId, floor)
    +step()
  }
  class Elevator {
    +id
    +currentFloor
    +direction
    +doorState
    +capacity
    +addStop(floor)
    +nextStop()
  }
  class HallRequest {
    +floor
    +direction
    +createdAt
    +assignedElevatorId
  }
  class Scheduler {
    +assign(request, elevators)
    +score(elevator, request)
  }
  class Direction {
    <<enumeration>>
    UP
    DOWN
    IDLE
  }
  ElevatorSystem --> Elevator
  ElevatorSystem --> Scheduler
  ElevatorSystem --> HallRequest
  Elevator --> Direction
```

## Elevator state

```mermaid title="Elevator lifecycle"
stateDiagram-v2
  [*] --> Idle
  Idle --> MovingUp: request above
  Idle --> MovingDown: request below
  MovingUp --> DoorOpen: stop reached
  MovingDown --> DoorOpen: stop reached
  DoorOpen --> MovingUp: more stops above
  DoorOpen --> MovingDown: more stops below
  DoorOpen --> Idle: no stops
  MovingUp --> Maintenance: fault
  MovingDown --> Maintenance: fault
```

## Scheduling

Score each car for a request:

1. Prefer a car moving in the requested direction and already past the floor.
2. Prefer an idle car.
3. Penalize distance from the requested floor.
4. Penalize a car with too many pending stops.

```ts
export function scoreElevator(elevator: Elevator, request: HallRequest): number {
  const distance = Math.abs(elevator.currentFloor - request.floor);
  let score = distance;

  if (elevator.direction === "IDLE") score -= 2;
  if (elevator.direction === request.direction && elevator.isAheadOf(request.floor, request.direction)) {
    score -= 5;
  }
  if (elevator.pendingStops.length > 8) score += elevator.pendingStops.length;
  return score;
}
```

## Express implementation

```ts title="express/elevator/elevator.service.ts"
import { Pool } from "pg";

export class ElevatorService {
  constructor(private readonly db: Pool) {}

  async requestHall(floor: number, direction: "UP" | "DOWN") {
    const { rows } = await this.db.query(
      `INSERT INTO hall_requests (floor, direction)
       VALUES ($1, $2) RETURNING id, floor, direction`,
      [floor, direction]
    );
    const request = rows[0];
    const elevator = await this.assign(request);
    await this.db.query(
      `UPDATE hall_requests SET assigned_elevator_id = $2 WHERE id = $1`,
      [request.id, elevator.id]
    );
    return { ...request, elevatorId: elevator.id };
  }

  async requestCar(elevatorId: string, floor: number) {
    await this.db.query(
      `INSERT INTO elevator_stops (elevator_id, floor)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [elevatorId, floor]
    );
  }

  private async assign(request: HallRequest) {
    const { rows } = await this.db.query(
      `SELECT id, current_floor, direction, pending_stops
         FROM elevators
        WHERE status = 'active'
        ORDER BY abs(current_floor - $1)
        LIMIT 1
        FOR UPDATE SKIP LOCKED`,
      [request.floor]
    );
    if (!rows[0]) throw new Error("NO_ELEVATOR_AVAILABLE");
    return { id: rows[0].id, floor: rows[0].current_floor };
  }
}
```

## NestJS implementation

```ts title="nestjs/elevator/elevator.service.ts"
import { Inject, Injectable, ConflictException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/pg.provider";

@Injectable()
export class ElevatorService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async requestHall(floor: number, direction: "UP" | "DOWN") {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `INSERT INTO hall_requests (floor, direction)
         VALUES ($1, $2) RETURNING id`,
        [floor, direction]
      );
      const elevators = await client.query(
        `SELECT id FROM elevators
          WHERE status = 'active'
          ORDER BY abs(current_floor - $1)
          LIMIT 1
          FOR UPDATE SKIP LOCKED`,
        [floor]
      );
      if (!elevators.rows[0]) throw new ConflictException("NO_ELEVATOR_AVAILABLE");

      await client.query(
        `UPDATE hall_requests SET assigned_elevator_id = $2 WHERE id = $1`,
        [rows[0].id, elevators.rows[0].id]
      );
      await client.query("COMMIT");
      return { requestId: rows[0].id, elevatorId: elevators.rows[0].id };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
```

```ts title="nestjs/elevator/elevator.controller.ts"
@Controller("elevators")
export class ElevatorController {
  constructor(private readonly elevators: ElevatorService) {}

  @Post("hall")
  hall(@Body() body: { floor: number; direction: "UP" | "DOWN" }) {
    return this.elevators.requestHall(body.floor, body.direction);
  }
}
```

## PostgreSQL persistence

```sql title="postgres/elevators.sql"
CREATE TABLE elevators (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  current_floor INTEGER NOT NULL DEFAULT 0,
  direction     TEXT NOT NULL DEFAULT 'IDLE',
  status        TEXT NOT NULL DEFAULT 'active',
  capacity      INTEGER NOT NULL DEFAULT 10,
  pending_stops INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE hall_requests (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  floor               INTEGER NOT NULL,
  direction           TEXT NOT NULL CHECK (direction IN ('UP', 'DOWN')),
  assigned_elevator_id UUID REFERENCES elevators (id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE elevator_stops (
  elevator_id UUID NOT NULL REFERENCES elevators (id),
  floor       INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (elevator_id, floor)
);
```

Assignment uses `FOR UPDATE SKIP LOCKED` so two requests do not pick the same car at the same moment.

## MongoDB persistence

```ts title="mongo/elevator-event.model.ts"
import { Schema, model } from "mongoose";

const ElevatorEventSchema = new Schema(
  {
    elevatorId: { type: String, required: true, index: true },
    eventType: { type: String, required: true },
    floor: Number,
    payload: { type: Schema.Types.Mixed },
    occurredAt: { type: Date, default: Date.now },
  },
  { collection: "elevator_events" }
);

export const ElevatorEvent = model("ElevatorEvent", ElevatorEventSchema);
```

Use the event log for audit and simulation replay. The live state belongs in PostgreSQL or an in-memory scheduler.

## Concurrency and edge cases

- **Duplicate hall calls** — deduplicate by `(floor, direction)` while a request is active.
- **Capacity** — a full car skips pickup stops until it has space.
- **Door obstruction** — retry door close, then raise a maintenance event.
- **Emergency** — force all cars to the nearest safe floor and stop accepting calls.
- **Two requests, one car** — the assignment transaction must reserve the car or use an optimistic version.

## Tests

- A request above an idle car assigns that car and moves up.
- A car already moving up picks up a request ahead before reversing.
- Two concurrent hall calls do not assign the same car twice.
- A full car skips pickup stops.
- Emergency mode rejects new requests.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| LOOK | Efficient travel | Less predictable wait for far floors |
| Nearest-car assignment | Simple | Congestion on one car |
| Score-based scheduling | Balances load | More computation |
| PostgreSQL state | Durable and queryable | Lock contention |
| Mongo event log | Replay and audit | Not the live state |

## Key takeaways

- Model direction, door state, and stops explicitly.
- SCHEDULE with a clear policy, not ad hoc nearest-floor logic.
- Assign cars in a transaction to avoid duplicate dispatch.
- Capacity, faults, and emergency mode are part of the design.

## Next

Read [Design a vending machine](/topics/design-a-vending-machine) for another state-machine exercise.
