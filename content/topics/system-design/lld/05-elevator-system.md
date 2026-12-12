---
title: Design an elevator system
summary: Elevator state, LOOK scheduling with explicit up and down stop sets, idempotent hall calls, capacity handling, and Express plus NestJS implementations backed by PostgreSQL and MongoDB.
difficulty: advanced
topic: design-an-elevator-system
catalogTracks: [backend-system-design]
tags: [system-design, lld, elevator, scheduling, look, express, nestjs, postgresql, mongodb, state-machine]
objectives:
  - Model elevators, requests, and direction as a state machine
  - Implement a LOOK scheduling policy
  - Handle concurrent requests without duplicate assignments
  - Persist state and events in PostgreSQL and MongoDB
  - Recognise thrashing, duplicate dispatch, and capacity failures
---

## Overview

An elevator system receives hall calls (floor, direction) and car calls (destination floor), assigns them to cars, and moves cars according to a scheduling policy. The interview tests state modeling, scheduling, and concurrency.

The production case in this lesson is a 24-floor office tower with six cars and a hall-call system: two buttons per landing, a display in each car, and a dispatcher process that ticks every 500 ms. Morning arrival is the defining load — 900 hall calls between 08:40 and 09:10, 70 percent of them from the lobby going up, then a scattered down peak at lunch. A car crossing 24 floors takes about 48 seconds with the doors closed, so a single bad assignment costs more than a wrong price calculation ever would.

Two failures shaped the design. First, the dispatcher scored cars and then wrote the assignment in a second step. During the 08:45 arrival burst two hall calls both scored car 3 as best and both were assigned to it, so car 3 stopped on floors 4, 5, and 6 while cars 1 and 2 idled at the lobby with open doors and nobody inside. Second, an early version scored cars only by distance. A car one floor above a down-request accepted it, moved up to serve an up-call first, and then reversed — twice, in the same minute. Passengers inside experienced that as a car that changed its mind, which is a scheduling bug that looks like a hardware fault to the people in it.

I use the **LOOK** algorithm: a car continues in its direction while there are requests ahead, then reverses. Compared with always returning to a fixed floor, LOOK reduces travel; compared with a plain nearest-call policy, it removes the thrashing above, because a car never reverses while a stop remains ahead of it.

## What an elevator design does — and what it does not do

| The design does | Production use |
| --- | --- |
| Model car state: floor, direction, doors, load | One source of truth for the dispatcher and the displays |
| Collect hall calls and car calls as separate request types | Landing buttons and in-car buttons have different semantics |
| Schedule with an explicit policy | LOOK, not ad hoc nearest-floor logic |
| Assign a call to exactly one car | No duplicate dispatch during the arrival burst |
| Skip pickups when a car is full | A full car does not stop everywhere and arrive later |
| Handle faults, obstruction, and emergency mode | A stuck door becomes a maintenance event, not a hung tick |
| Persist an event log | Every dispatch decision is replayable and auditable |

| The design does not do by itself | Use instead |
| --- | --- |
| Drive the motor, doors, or safety chain | The PLC and the certified safety controller |
| Decide whether the system is safe to move | Hardware safety circuits; software never overrides them |
| Predict passenger demand | A traffic model or a destination-dispatch algorithm |
| Group passengers by destination | Destination dispatch with a landing terminal |
| Guarantee a bounded wait | Simulation and tuning of the policy |
| Detect a person in the doorway | Door sensors and light curtains |
| Modernise an existing installation | A protocol bridge to the vendor controller |
| Replace building fire-alarm integration | The fire panel, which owns recall to the egress floor |

> [!INFO]
> A hall call is a *request for service in a direction*, not a destination. Two people pressing up on floor 6 in the same second must share one call, and the car that serves it picks up everyone waiting there. Modelling one row per press is how a small burst becomes forty stops.

## Requirements

Functional:

- Multiple cars and floors.
- Hall calls and car calls.
- Direction and door state.
- Capacity and weight limits.
- Emergency and maintenance modes.
- Fair assignment across cars.

Non-functional:

- One call is assigned to exactly one car, even across concurrent dispatcher ticks.
- A call is not lost: a car that goes out of service returns its calls to the pool.
- A dispatcher tick for six cars and 200 active calls completes well under 500 ms.
- Every state transition is applied or rejected; no partially updated car state.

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

The state that makes LOOK work is two separate stop sets per car — up stops and down stops — plus the current direction. A single combined "pending stops" set cannot answer "is there anything ahead of me" without re-deriving direction on every tick, and re-deriving direction is exactly where the reversal bug lives.

```mermaid title="LOOK decision for one car"
flowchart TD
  Tick[Control tick] --> Dir{Current direction}
  Dir -->|UP| UpAhead{Stop at or above current floor}
  UpAhead -->|yes| ServeUp[Serve the lowest such stop]
  UpAhead -->|no| AnyDown{Any pending stop below}
  AnyDown -->|yes| FlipDown[Reverse to DOWN]
  AnyDown -->|no| Idle[Go IDLE]
  Dir -->|DOWN| DownAhead{Stop at or below current floor}
  DownAhead -->|yes| ServeDown[Serve the highest such stop]
  DownAhead -->|no| AnyUp{Any pending stop above}
  AnyUp -->|yes| FlipUp[Reverse to UP]
  AnyUp -->|no| Idle
  Dir -->|IDLE| Nearest[Serve the nearest pending stop]
```

## Scheduling

Score each car for a request:

1. Prefer a car moving in the requested direction and already past the floor.
2. Prefer an idle car.
3. Penalize distance from the requested floor.
4. Penalize a car with too many pending stops.

The score is a small integer, not a priority queue, because the dispatcher re-scores every car on every tick as traffic changes. The constants are the policy: `-5` for "already heading that way and ahead of the request" is what makes a moving car attractive; `-2` for idle makes a stationary car a mild preference over one going the wrong way.

## Core implementation

```ts tab="Car state and stops" group="elevator-core" groupTitle="The car, the LOOK policy, and the score"
// shared/elevator.ts
export type Direction = "UP" | "DOWN" | "IDLE";
export type DoorState = "OPEN" | "CLOSED";

export class Elevator {
  // Up and down stops are kept apart on purpose. A single pending set cannot
  // answer "is anything ahead of me" without re-deriving direction each tick.
  private readonly upStops = new Set<number>();
  private readonly downStops = new Set<number>();

  constructor(
    public readonly id: string,
    public currentFloor = 0,
    public direction: Direction = "IDLE",
    public doorState: DoorState = "CLOSED",
    public capacity = 10,
    public load = 0
  ) {}

  get pendingStops(): number {
    return this.upStops.size + this.downStops.size;
  }

  addStop(floor: number) {
    if (floor === this.currentFloor) return; // already here; just open the doors
    if (floor > this.currentFloor) this.upStops.add(floor);
    else this.downStops.add(floor);
  }

  isAheadOf(floor: number, direction: Direction): boolean {
    if (direction === "UP") return this.currentFloor <= floor;
    if (direction === "DOWN") return this.currentFloor >= floor;
    return false;
  }

  // Pure enough to unit-test: no timers, no I/O, one decision per call.
  nextStop(): number | null {
    if (this.direction === "UP") {
      const ahead = [...this.upStops].filter((floor) => floor >= this.currentFloor);
      if (ahead.length > 0) return Math.min(...ahead);

      // Nothing above: reverse only if something is below, otherwise go idle.
      if (this.downStops.size > 0) {
        this.direction = "DOWN";
        return this.nextStop();
      }
      this.direction = "IDLE";
      return null;
    }

    if (this.direction === "DOWN") {
      const ahead = [...this.downStops].filter((floor) => floor <= this.currentFloor);
      if (ahead.length > 0) return Math.max(...ahead);

      if (this.upStops.size > 0) {
        this.direction = "UP";
        return this.nextStop();
      }
      this.direction = "IDLE";
      return null;
    }

    // Idle: take the nearest pending stop and adopt its direction.
    const all = [
      ...[...this.upStops].map((floor) => ({ floor, direction: "UP" as Direction })),
      ...[...this.downStops].map((floor) => ({ floor, direction: "DOWN" as Direction })),
    ];
    if (all.length === 0) return null;

    all.sort((a, b) => Math.abs(a.floor - this.currentFloor) - Math.abs(b.floor - this.currentFloor));
    this.direction = all[0].direction;
    return all[0].floor;
  }

  // One control tick: move a floor, or open the doors if this is the stop.
  step(): { floor: number; direction: Direction; doorsOpened: boolean } {
    const target = this.nextStop();
    if (target === null) {
      return { floor: this.currentFloor, direction: "IDLE", doorsOpened: false };
    }

    if (target === this.currentFloor) {
      // Arrived: the stop is served, whichever set registered it.
      this.upStops.delete(target);
      this.downStops.delete(target);
      this.doorState = "OPEN";
      return { floor: this.currentFloor, direction: this.direction, doorsOpened: true };
    }

    this.currentFloor += target > this.currentFloor ? 1 : -1;
    this.doorState = "CLOSED";
    return { floor: this.currentFloor, direction: this.direction, doorsOpened: false };
  }
}
```

```ts tab="Scoring" group="elevator-core"
// shared/scheduler.ts
import type { Direction, Elevator } from "./elevator";

export interface HallRequest {
  floor: number;
  direction: Direction;
}

// Lower is better. The constants are the policy, so they live in one place and
// are covered by tests instead of being sprinkled through the dispatcher.
const AHEAD_IN_SAME_DIRECTION = -5;
const IDLE_BONUS = -2;
const BUSY_STOPS = 8;

export function scoreElevator(elevator: Elevator, request: HallRequest): number {
  const distance = Math.abs(elevator.currentFloor - request.floor);
  let score = distance;

  if (elevator.direction === "IDLE") score += IDLE_BONUS;
  if (elevator.direction === request.direction && elevator.isAheadOf(request.floor, request.direction)) {
    score += AHEAD_IN_SAME_DIRECTION;
  }
  // A car with a long queue is a bad choice even when it is close: it will pass
  // this floor, but not soon.
  if (elevator.pendingStops > BUSY_STOPS) score += elevator.pendingStops;
  // A full car cannot pick anyone up, so it is never the right assignment.
  if (elevator.load >= elevator.capacity) score += 100;

  return score;
}

export function chooseElevator(elevators: Elevator[], request: HallRequest): Elevator | null {
  if (elevators.length === 0) return null;

  return elevators.reduce((best, candidate) =>
    scoreElevator(candidate, request) < scoreElevator(best, request) ? candidate : best
  );
}
```

```ts tab="Dispatcher loop" group="elevator-core"
// shared/dispatcher.ts
import type { Elevator } from "./elevator";
import { chooseElevator, type HallRequest } from "./scheduler";

// The simulation loop. In the deployed system this is a timer that reads pending
// calls from PostgreSQL, but the decision below is the same function.
export class Dispatcher {
  private readonly calls: HallRequest[] = [];

  constructor(private readonly cars: Elevator[]) {}

  request(call: HallRequest) {
    // Dedupe before scoring. Two presses on the same landing are one call.
    const duplicate = this.calls.some(
      (existing) => existing.floor === call.floor && existing.direction === call.direction
    );
    if (duplicate) return { accepted: false, reason: "DUPLICATE_CALL" };

    this.calls.push(call);
    return { accepted: true };
  }

  tick() {
    const assignments: Array<{ call: HallRequest; elevatorId: string }> = [];

    for (const call of [...this.calls]) {
      const car = chooseElevator(this.cars, call);
      if (!car) continue;

      car.addStop(call.floor);
      // Remove as we assign, so a second call in the same tick is scored
      // against the car's updated stop list rather than the stale one.
      this.calls.splice(this.calls.indexOf(call), 1);
      assignments.push({ call, elevatorId: car.id });
    }

    for (const car of this.cars) car.step();
    return assignments;
  }
}
```

## Framework implementation

```ts tab="Express" group="elevator-write" groupTitle="Hall calls and car calls over HTTP"
// express/elevator/elevator.service.ts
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
      `UPDATE hall_requests SET assigned_elevator_id = $2, status = 'assigned' WHERE id = $1`,
      [request.id, elevator.id]
    );
    return { ...request, elevatorId: elevator.id };
  }

  async requestCar(elevatorId: string, floor: number) {
    // A car call is a destination for one car. The primary key makes a second
    // press on the same button a no-op instead of a duplicate stop.
    await this.db.query(
      `INSERT INTO elevator_stops (elevator_id, floor)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [elevatorId, floor]
    );
  }

  private async assign(request: HallRequest) {
    // Distance is a SQL-expressible placeholder for the full score. When cars
    // live in memory, the application-side scorer above is the real policy.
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

```ts tab="NestJS" group="elevator-write"
// nestjs/elevator/elevator.service.ts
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
      // Insert and assign in one transaction. If the assignment fails, the call
      // rolls back with it instead of sitting unassigned and invisible.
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
        `UPDATE hall_requests SET assigned_elevator_id = $2, status = 'assigned' WHERE id = $1`,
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

```ts tab="Controller" group="elevator-write"
// nestjs/elevator/elevator.controller.ts
@Controller("elevators")
export class ElevatorController {
  constructor(private readonly elevators: ElevatorService) {}

  @Post("hall")
  hall(@Body() body: { floor: number; direction: "UP" | "DOWN" }) {
    return this.elevators.requestHall(body.floor, body.direction);
  }

  @Post(":elevatorId/car")
  car(@Param("elevatorId") elevatorId: string, @Body() body: { floor: number }) {
    return this.elevators.requestCar(elevatorId, body.floor);
  }
}
```

## Persistence

Assignment uses `FOR UPDATE SKIP LOCKED` so two requests do not pick the same car at the same moment. The schema also carries a `status` column on hall calls, which is what turns dedupe into a constraint instead of an application convention.

```sql tab="PostgreSQL" group="elevator-persistence" groupTitle="State in PostgreSQL and the event log in MongoDB"
-- postgres/elevators.sql
CREATE TABLE elevators (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  current_floor INTEGER NOT NULL DEFAULT 0,
  direction     TEXT NOT NULL DEFAULT 'IDLE' CHECK (direction IN ('UP', 'DOWN', 'IDLE')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'emergency')),
  capacity      INTEGER NOT NULL DEFAULT 10,
  load          INTEGER NOT NULL DEFAULT 0,
  pending_stops INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE hall_requests (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  floor                INTEGER NOT NULL,
  direction            TEXT NOT NULL CHECK (direction IN ('UP', 'DOWN')),
  status               TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'assigned', 'served', 'cancelled')),
  assigned_elevator_id UUID REFERENCES elevators (id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE elevator_stops (
  elevator_id UUID NOT NULL REFERENCES elevators (id),
  floor       INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (elevator_id, floor)
);
```

```sql tab="Dedupe and reassign" group="elevator-persistence"
-- postgres/hall_calls.sql
-- One live call per landing direction. The partial unique index is the
-- guarantee; the upsert below is how the API uses it.
CREATE UNIQUE INDEX hall_requests_live_idx
  ON hall_requests (floor, direction)
  WHERE status IN ('open', 'assigned');

-- A repeated press refreshes the existing row instead of creating a second call.
INSERT INTO hall_requests (floor, direction)
VALUES ($1, $2)
ON CONFLICT (floor, direction) WHERE status IN ('open', 'assigned')
DO UPDATE SET created_at = now()
RETURNING id, floor, direction, assigned_elevator_id;

-- Release the calls of a car that goes into maintenance, so the dispatcher can
-- re-score them instead of waiting for a car that will never arrive.
UPDATE hall_requests
   SET assigned_elevator_id = NULL, status = 'open'
 WHERE assigned_elevator_id = $1
   AND status = 'assigned';
```

```ts tab="Event log" group="elevator-persistence"
// mongo/elevator-event.model.ts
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
ElevatorEventSchema.index({ elevatorId: 1, occurredAt: -1 });

export const ElevatorEvent = model("ElevatorEvent", ElevatorEventSchema);
```

Use the event log for audit and simulation replay. The live state belongs in PostgreSQL or an in-memory scheduler — an append-only collection is a terrible place to ask "which car is on floor 7 right now".

## Concurrency and edge cases

- **Duplicate hall calls** — deduplicate by `(floor, direction)` while a request is live, with a partial unique index rather than an application check.
- **Capacity** — a full car skips pickup stops until it has space. The score pushes a full car to the back; the stop logic must also refuse new hall pickups while `load >= capacity`.
- **Door obstruction** — retry door close, then raise a maintenance event. A door held open forever is a car removed from service, so it has to become a state change, not a log line.
- **Emergency** — force all cars to the nearest safe floor and stop accepting calls. The fire panel owns this; the dispatcher only follows the signal.
- **Two requests, one car** — the assignment transaction must reserve the car or use an optimistic version. `FOR UPDATE SKIP LOCKED` does the first; a `version` column with a conditional update does the second.
- **Car out of service** — reassign its open calls instead of dropping them.
- **Tick drift** — a tick that arrives late must not apply two moves. Make `step()` idempotent per tick id, or derive position from the stored floor rather than incrementing twice.
- **Overload** — a car over its weight limit must not depart. Report an alarm and hold the doors.

> [!WARNING]
> The most common elevator-design bug in an interview is scoring cars without reserving the winner. Two dispatcher ticks, or two pods, both read "car 3 is best", both write the assignment, and the call is served twice while another call waits. Score in memory or in a query, but commit the assignment with a conditional update on the car's version, or inside a transaction that holds the row.

## Production notes

- **Own the clock once.** The dispatcher ticks; cars report position and door state. Two clocks produce two conflicting move commands.
- **Idempotent commands.** Every command to a car carries the tick id and the expected `current_floor`. A car that receives a stale command rejects it instead of moving backwards.
- **Persist decisions, not positions.** Transition rows are cheap and replayable; writing `current_floor` every 500 ms per car is 172,800 updates a day per building with no analytical value.
- **Degrade gracefully.** If the dispatcher is unavailable, cars park with doors closed and serve in-car calls only — never a stuck car with open doors.
- **Test the policy offline.** Replay recorded morning traffic through the simulator before changing a constant. A scoring change that looks small can add 30 seconds to the average wait.
- **Maintenance is a state, not a flag.** A car in maintenance is excluded from scoring, its calls are released, and the landing displays stop promising it.
- **Load comes from the sensor.** Capacity decisions use the measured load, never a passenger count the software guessed.

## Bottlenecks

- **Dispatcher tick cost.** Six cars and 200 calls is nothing; 60 cars and 2,000 calls makes the `O(calls × cars)` score loop the hot path. Pre-bucket calls by floor and direction.
- **Single dispatcher process.** One process is both a single point of failure and a serialization point. Partition by building or car group, and keep the decision idempotent.
- **Database round trips per tick.** Reading car state and writing assignments every 500 ms is fine for one building and painful across a portfolio. Keep live state in memory, persist transitions.
- **Row locks on assignment.** `FOR UPDATE SKIP LOCKED` prevents duplicate dispatch but serializes assignments per car row; long transactions hold them.
- **Thrashing.** A policy that reverses too eagerly produces more travel per call, more door cycles, and worse wait times at the same dispatch rate.
- **Full-car stops.** A car that stops everywhere fills up and then becomes useless as an express. Capacity handling is a throughput feature, not a comfort feature.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| LOOK | Efficient travel, no thrashing | Less predictable wait for far floors |
| Nearest-car assignment | Simple | Congestion on one car |
| Score-based scheduling | Balances load | More computation per tick |
| Two stop sets per car | Cheap direction questions | More state to keep consistent |
| PostgreSQL state | Durable and queryable | Lock contention |
| Mongo event log | Replay and audit | Not the live state |
| Destination dispatch | Better peak throughput | Landing terminals and passenger change |
| In-memory live state | Fast ticks | Recovery logic after a restart |

## Common mistakes

- Scoring cars and then writing the assignment without reserving the winner.
- Keeping one pending-stop set and re-deriving direction on every tick.
- Reversing while a stop remains ahead of the car — the bug passengers feel.
- Storing one hall-call row per button press, so a burst becomes forty stops.
- Excluding maintenance cars from scoring but leaving their old assignments in place.
- Treating an out-of-service car as `IDLE`, so it keeps receiving calls.
- Writing car position every tick instead of writing transitions.
- Ignoring capacity, so a full car keeps accepting pickups and arrives later and later.
- Letting the client set `currentFloor` or `direction`.
- Assuming a single dispatcher is fine because the building has one elevator bank.
- Forgetting a tick id, so a retried command moves a car twice.

## Metrics to watch

- **Average and p95 wait time per landing direction**, measured from call creation to door open.
- **Time to destination** for car calls, split by peak and off-peak.
- **Calls per car per minute** and **stops per trip**. More than about 1.8 stops per minute on a busy car means assignments are spreading badly.
- **Duplicate dispatch rate.** Every duplicate is a bug; it should be zero and deserves an alert.
- **Unassigned call age.** A call older than two ticks means the scorer found no car or the dispatcher is behind.
- **Direction reversals per car per minute.** A spike is thrashing, usually after a policy change.
- **Door cycles per hour** and **door-obstruction retries**. Both predict maintenance.
- **Tick duration p99** against the 500 ms budget, and dispatcher queue depth.
- **Car load versus capacity at dispatch**, plus the count of full-car skipped pickups.

## Verification

- A request above an idle car assigns that car and moves up.
- A car already moving up picks up a request ahead before reversing.
- Two concurrent hall calls do not assign the same car twice.
- A full car skips pickup stops.
- Emergency mode rejects new requests.
- A repeated press on the same landing creates one call.
- A car taken out of service releases its assigned calls back to `open`.

```ts tab="LOOK ordering" group="elevator-tests" groupTitle="Policy tests that a reviewer will ask for"
// tests/elevator.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { Elevator } from "../shared/elevator";

test("serves every stop ahead before reversing", () => {
  const car = new Elevator("car-1", 0, "UP");
  car.addStop(5);
  car.addStop(3);

  assert.equal(car.nextStop(), 3); // lowest stop ahead first
  car.currentFloor = 3;
  car.step();
  assert.equal(car.nextStop(), 5);
  assert.equal(car.direction, "UP");

  car.currentFloor = 5;
  car.step();
  // Nothing left above and nothing below: go idle, not down.
  assert.equal(car.nextStop(), null);
  assert.equal(car.direction, "IDLE");
});

test("reverses only when nothing remains ahead", () => {
  const car = new Elevator("car-2", 10, "UP");
  car.addStop(4); // below the car, so it lands in the down set

  assert.equal(car.nextStop(), 4);
  assert.equal(car.direction, "DOWN");
});
```

```ts tab="Dispatch" group="elevator-tests"
// tests/dispatcher.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { Dispatcher } from "../shared/dispatcher";
import { Elevator } from "../shared/elevator";
import { scoreElevator } from "../shared/scheduler";

test("a car moving toward the call outranks a closer idle car", () => {
  const movingUp = new Elevator("a", 2, "UP");
  movingUp.addStop(12);
  const idle = new Elevator("b", 4, "IDLE");

  const request = { floor: 8, direction: "UP" as const };
  assert.ok(scoreElevator(movingUp, request) < scoreElevator(idle, request));
});

test("a duplicate press is not a second call", () => {
  const dispatcher = new Dispatcher([new Elevator("a", 0)]);
  assert.equal(dispatcher.request({ floor: 6, direction: "UP" }).accepted, true);
  assert.deepEqual(dispatcher.request({ floor: 6, direction: "UP" }), {
    accepted: false,
    reason: "DUPLICATE_CALL",
  });
});

test("one call is assigned to exactly one car", () => {
  const dispatcher = new Dispatcher([new Elevator("a", 0), new Elevator("b", 0)]);

  dispatcher.request({ floor: 6, direction: "UP" });
  dispatcher.request({ floor: 7, direction: "UP" });
  const assignments = dispatcher.tick();

  assert.equal(assignments.length, 2);
  assert.notEqual(assignments[0].elevatorId, assignments[1].elevatorId);
});

test("a full car is scored out of pickup duty", () => {
  const full = new Elevator("a", 3, "UP", "CLOSED", 10, 10);
  const empty = new Elevator("b", 20, "IDLE");

  const request = { floor: 4, direction: "UP" as const };
  assert.ok(scoreElevator(empty, request) < scoreElevator(full, request));
});
```

## Key takeaways

- Model direction, door state, and stops explicitly; up stops and down stops are separate sets.
- Schedule with a clear policy, not ad hoc nearest-floor logic, and keep the policy constants in one place.
- Assign cars in a transaction or with a conditional update to avoid duplicate dispatch.
- Deduplicate hall calls in the database, not in application code.
- Capacity, faults, and emergency mode are part of the design.
- Persist transitions and an event log; do not infer history from a mutable position column.

## Next

Read [Design a vending machine](/topics/design-a-vending-machine) for another state-machine exercise.
