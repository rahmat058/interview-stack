---
title: Design Uber
summary: A city at 18:30 where 1M drivers ping every few seconds — H3 cell indexing in Redis against PostGIS, dispatch that cannot double-assign a driver, trip state transitions with version checks, surge per cell, ETA from road data, and the ingestion metrics that reveal a hot cell before riders do.
difficulty: advanced
topic: design-uber
catalogTracks: [backend-system-design]
tags: [system-design, hld, uber, geospatial, matching, location, postgresql, mongodb, redis, dispatch]
objectives:
  - Ingest high-frequency location updates efficiently, with dedupe and staleness rules
  - Match riders to nearby drivers with cell-based geospatial indexes and bounded radii
  - Make dispatch an atomic state transition so a driver is never assigned twice
  - Model the trip lifecycle, surge pricing, and ETA with real operational constraints
  - Identify hot-cell, ingestion, and dispatch bottlenecks and the metrics that expose them
---

## Overview

A ride-hailing system continuously ingests driver locations, matches riders to nearby drivers, tracks a trip through its lifecycle, and prices the ride based on demand. The dominant write load is location pings; the dominant correctness requirement is a consistent trip state.

The scenario in this lesson is a metro area at 18:30 on a Friday. About 1M driver apps are online, each sending a ping every 4 seconds, which is roughly 250k updates per second — 50 MB/s of small JSON payloads that must land in a searchable index within a second. At the same moment a stadium lets out: 60k riders open the app inside one 800-metre hexagon, and the supply in that cell is a few hundred cars.

Two very different systems live inside that picture. The location path is a high-volume, low-value, in-memory write pipeline where losing a single ping is irrelevant. The trip path is a low-volume, high-value state machine where losing a transition means a rider is charged for a ride nobody drove. Designing them as one system is the classic failure: writing every ping to PostgreSQL so that the dispatch table and the ping buffer fight for the same I/O.

> [!INFO]
> A driver's location is a fact with a half-life of about five seconds. Treat it as a cache entry with a TTL, not as a row to update. The trip's status is a fact with legal and financial weight; treat it as a transaction with a constraint.

## What this design does — and what it does not do

| This design does | Why it belongs here |
| --- | --- |
| Ingest 250k location pings per second | Small writes into an in-memory geo index, not a relational row update |
| Answer "who is nearby" in a few milliseconds | Cell-partitioned lookups with a bounded search radius |
| Rank candidates by road ETA, not distance | Arrival time, not metres, is what a rider cares about |
| Assign exactly one driver per ride | A conditional status update decides the winner |
| Advance the trip through a legal state machine | Version checks reject out-of-order transitions |
| Compute surge per cell per time window | Local pricing that reacts to local scarcity |
| Keep an append-only trip and ping history | Dispute resolution, fraud checks, and ETA model training |

| This design does not do by itself | Where it belongs |
| --- | --- |
| Turn-by-turn navigation and road routing | A routing engine with a road graph and live traffic |
| Fraud detection on GPS spoofing | Device attestation, ping consistency checks, risk scoring |
| Payments, tips, and driver payouts | The payments platform with ledgers and idempotency |
| Regulatory retention limits for location data | Compliance policy plus a data lifecycle pipeline |
| Driver scheduling, incentives, and bonuses | A separate incentives service |
| Global cross-region trip continuity | Handover design between regional cells and regions |
| ETAs that are trustworthy during a rainstorm | Live traffic, historical priors, and model retraining |

> [!WARNING]
> Never trust a client-supplied location for pricing or safety decisions. A spoofed ping can place a driver at the stadium gate while they are 20 km away, which corrupts the supply count, the surge price, and the ETA simultaneously. Validate pings against the previous position, speed, and the device clock, and down-weight or drop the ones that are physically impossible.

## Requirements

- Drivers send location updates every few seconds.
- Riders request a ride and see nearby driver ETAs.
- Match a rider to an available driver and dispatch.
- Track pickup, drop-off, cancellation, and payment.
- Apply surge pricing by area and time.
- Survive driver disconnects and duplicate updates.
- Never assign one driver to two rides.
- Reconstruct any trip after the fact for support and disputes.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Concurrent drivers | 1M | Location ingestion and connection fan-out |
| Location updates | 250k/s | In-memory geo index, not a relational write per ping |
| Ride requests | 100k/s peak | Matching service and queue |
| Trip records | Billions | Partition and archive |
| Matching latency | p99 < 2 s | Precomputed geo cells |

A few consequences that are worth deriving rather than asserting:

- **Ping volume dictates the storage choice.** 250k pings/s at ~200 bytes is 50 MB/s. PostgreSQL can accept that write rate only with batched `COPY` and no per-row index maintenance, and even then the index churn dwarfs the data. An in-memory index absorbs it because the working set is one position per online driver.
- **Index size is bounded, not growing.** 1M online drivers at roughly 100–200 bytes of Redis overhead each is a few hundred megabytes, spread over shards. There is no reason to keep a ping history in the index.
- **Requests are three orders of magnitude smaller than pings.** 100k ride requests per second is a peak that lasts seconds; the matching tier is sized for that peak and mostly idle otherwise. Ingest is sized for the steady state.
- **Snapshot writes are cheap.** Snapshotting every driver position once per 60 seconds is roughly 17k writes/s, which is a comfortable batched write, not a per-ping one.

## API design

```http title="Ride API"
POST /api/v1/locations
{ "driverId": "d1", "lat": 23.8103, "lng": 90.4125, "heading": 90, "speed": 12 }

POST /api/v1/rides
{ "riderId": "r1", "pickup": { "lat": 23.81, "lng": 90.41 }, "dropoff": { "lat": 23.75, "lng": 90.39 } }
201 Created
{ "rideId": "ride_123", "status": "matching" }

POST /api/v1/rides/:rideId/accept
{ "driverId": "d1" }

GET /api/v1/rides/:rideId
{ "id": "ride_123", "status": "in_progress", "fareMinor": 1250 }
```

| Response | Meaning | Client behavior |
| --- | --- | --- |
| `202` on `locations` | Ping buffered; no per-ping response body needed | Do not retry on timeout, send the next ping |
| `201` on `rides` | Ride created in `matching` | Show the searching state, subscribe to offers |
| `409` on `accept` | The driver or rider moved on | Refresh the ride state; do not retry blindly |
| `410` on `accept` | The offer expired | Drop the offer from the UI |
| `429` | Ping rate exceeded or ride requests throttled | Back off exponentially with jitter |

## Data model

Two stores, two jobs. PostgreSQL owns trips, drivers, and fares with constraints and transitions. MongoDB owns the high-volume append-only event stream used for replay, analytics, and ETA training.

```sql tab="PostgreSQL" group="uber-model" groupTitle="Authoritative trip state versus the event stream"
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE drivers (
  id           UUID PRIMARY KEY,
  name         TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'offline'
                 CHECK (status IN ('offline', 'available', 'on_trip')),
  location     GEOGRAPHY(POINT, 4326),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX drivers_location_idx ON drivers USING GIST (location);

CREATE TABLE rides (
  id            UUID PRIMARY KEY,
  rider_id      UUID NOT NULL,
  driver_id     UUID,
  status        TEXT NOT NULL
                  CHECK (status IN ('matching', 'accepted', 'arriving', 'in_progress', 'completed', 'cancelled')),
  pickup        GEOGRAPHY(POINT, 4326) NOT NULL,
  dropoff       GEOGRAPHY(POINT, 4326) NOT NULL,
  fare_minor    BIGINT,
  surge_multiplier NUMERIC(4, 2) NOT NULL DEFAULT 1.00,
  version       INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX rides_status_idx ON rides (status, created_at);

-- One driver cannot be on two live rides. This partial unique index is the
-- invariant that survives crashes, retries, and double accepts.
CREATE UNIQUE INDEX rides_one_active_per_driver
  ON rides (driver_id)
  WHERE status IN ('accepted', 'arriving', 'in_progress');

-- Matching workers scan only the small set of rides still searching.
CREATE INDEX rides_matching_idx ON rides (created_at) WHERE status = 'matching';
```

```ts tab="MongoDB" group="uber-model"
import { Schema, model } from "mongoose";

const TripEventSchema = new Schema(
  {
    rideId: { type: String, required: true, index: true },
    eventType: { type: String, required: true },
    location: {
      type: { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number], required: true },
    },
    payload: { type: Schema.Types.Mixed },
    occurredAt: { type: Date, default: Date.now },
  },
  { collection: "trip_events" }
);

TripEventSchema.index({ location: "2dsphere" });
TripEventSchema.index({ rideId: 1, occurredAt: 1 });

// Ping history is written in batches and expires on its own. TTL indexes
// delete documents lazily in the background, so short retention is cheap.
TripEventSchema.index({ occurredAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export const TripEvent = model("TripEvent", TripEventSchema);
```

MongoDB is a good fit for the high-volume location and trip event stream. Keep the ride's authoritative state in PostgreSQL. Do not query MongoDB on the matching path: it is a history store, and a synchronous read there adds a network hop to your p99 for no benefit.

PostGIS gives accurate distance queries. For the hot location path, keep a Redis geospatial index and persist only periodic snapshots to PostgreSQL. The partial unique index above is the durable backstop: even if two dispatch workers race on the same driver, only one live ride row can exist for that driver.

## Architecture

```mermaid title="Ride-hailing architecture"
flowchart TD
  Driver[Driver app] --> Ingest[Location ingest]
  Ingest --> Geo[(Redis geo index)]
  Ingest --> Stream[Location stream]
  Rider[Rider app] --> Gateway[API gateway]
  Gateway --> Match[Matching service]
  Match --> Geo
  Match --> Rides[(PostgreSQL rides)]
  Match --> Queue[Dispatch queue]
  Queue --> Driver
  Rides --> Events[(MongoDB trip events)]
  Surge[Surge service] --> Match
```

The ingest tier is a thin, connection-heavy layer: it authenticates the driver, validates the ping, writes to the geo index, and returns `202`. Everything expensive happens downstream. The matching tier is deliberately separate so that a mismatch in scaling — millions of pings, thousands of rides — does not force one tier's sizing onto the other.

## How it works

### Location ingestion

Each ping carries a driver id, a position, a heading, a speed, and a client timestamp. The ingest path does five things and nothing else:

1. **Authenticate and rate limit** the driver connection, not just the request.
2. **Reject impossible movement.** Compare against the previous position; a jump faster than any plausible speed is dropped or flagged rather than trusted.
3. **Deduplicate.** A retried or duplicated ping carries the same ping id; `SET ping:<driverId>:<pingId> 1 NX EX 60` makes the second write a no-op.
4. **Write the index.** `GEOADD` the driver into the city index, and set a heartbeat key with a TTL so a disconnected driver disappears instead of becoming a ghost car.
5. **Sample for history.** Every Nth ping, or one per interval per driver, goes to the stream that feeds MongoDB and the ETA model.

The important inversion: **availability is not stored in the geo index**. Redis holds position; PostgreSQL holds status. A candidate returned by the geo query is only eligible if its status is `available`, which is why the assignment step is a conditional update rather than a read-then-write.

### Candidate search

```mermaid title="From ping to a dispatch offer"
flowchart TD
  Ping[Driver ping] --> Cell[City geo index]
  Request[Ride request] --> Ring[Search rings of increasing radius]
  Ring --> Cell
  Cell --> Candidates[Up to 20 candidates]
  Candidates --> Filter[Filter stale and busy drivers]
  Filter --> Rank[Rank by road ETA and acceptance likelihood]
  Rank --> Offer[Offer with a short timeout]
  Offer --> Decision{Driver accepts}
  Decision -->|yes| Assign[Atomic status transition]
  Decision -->|no or timeout| NextCandidate[Next candidate]
  NextCandidate --> Offer
```

Search in rings, not in one big radius: start at 1 km, then 2 km, then 5 km, and stop at the first ring that produces enough eligible candidates. Expanding the radius only when needed keeps the common case cheap and prevents a stadium let-out from turning every request into a city-wide scan.

Cells come from a hierarchical scheme — H3 resolution 8 hexagons are about 0.7 km², resolution 7 about 5 km² — or from a geohash prefix such as six characters, roughly 1.2 km by 0.6 km. Whichever you pick, the cell key is what makes both indexing and surge local, and the neighbours list is what stops a rider standing on a boundary from seeing an empty cell.

```redis title="Geo index operations for one city"
# Ingest: position into the city index, plus a heartbeat that expires.
GEOADD uber:geo:dhaka 90.4125 23.8103 driver:d1
SET uber:driver:d1:hb 1 EX 30

# Search the ring around the pickup point, nearest first.
GEOSEARCH uber:geo:dhaka FROMMEMBER rider:pickup
  BYRADIUS 2 km ASC COUNT 20 WITHDIST

# Discovery of stale entries for the sweeper.
SCAN 0 MATCH uber:geo:* COUNT 100
```

> [!WARNING]
> Redis `GEOADD` keeps a driver in the index forever; TTL applies to keys, not to members. A driver who closes the app without logging out stays in the geo index and is returned as a candidate for hours. You need an explicit removal path — `ZREM` on logout, and a sweeper that compares each member's heartbeat key — or the index turns into a graveyard.

### Dispatch and the trip state machine

```mermaid title="Ride lifecycle"
flowchart LR
  Matching[matching] -->|driver accepts| Accepted[accepted]
  Accepted -->|driver reaches pickup| Arriving[arriving]
  Arriving -->|rider on board| InProgress[in_progress]
  InProgress -->|dropoff| Completed[completed]
  Matching -->|offer timeout or rider cancels| Cancelled[cancelled]
  Accepted -->|either side cancels| Cancelled[cancelled]
```

```mermaid title="Request to dispatch"
sequenceDiagram
  participant R as Rider
  participant M as Matching
  participant G as Geo index
  participant D as Driver
  participant T as PostgreSQL
  R->>M: request ride
  M->>G: nearby available drivers
  G-->>M: candidate list
  M->>T: create ride in matching
  M->>D: dispatch offer
  D-->>M: accept
  M->>T: assign driver and status accepted
  M-->>R: driver assigned
```

The dispatch offer has a hard timeout — commonly 10 to 20 seconds — because a driver who is driving, in a tunnel, or on a call will not answer. When the offer expires, the ride returns to the candidate pool with that driver excluded, and the next candidate is offered. Sequential offers protect the driver experience; parallel offers reduce rider wait but annoy drivers who lose a race they never agreed to. Most systems use a small parallel window and short timeouts.

Two invariants make this safe:

- A driver can hold at most one live offer and at most one live ride.
- A ride can have at most one accepted driver, and only a legal transition may change its status.

Both are enforced in the same transaction as the state change, and both are visible to the database as constraints rather than as application conventions.

## Implementation

The ingest endpoint and the matching endpoint are separate deployables with separate scaling profiles, which is why they are shown separately below.

```ts tab="Express ingest" group="uber-api" groupTitle="Location ingest and the ride endpoint in both frameworks"
// Connection-heavy and deliberately dumb: validate, index, sample, return.
export async function ingestLocation(ping: LocationPing) {
  const heartbeat = `uber:driver:${ping.driverId}:hb`;

  // A duplicated ping must not double-count supply for surge.
  const first = await redis.set(
    `uber:ping:${ping.driverId}:${ping.pingId}`,
    "1",
    "EX",
    60,
    "NX"
  );
  if (!first) return { accepted: false, reason: "duplicate" };

  const previous = await redis.hgetall(`uber:last:${ping.driverId}`);
  if (!isPlausibleMove(previous, ping)) {
    // Keep the old position rather than trusting an impossible jump.
    metrics.increment("ping.rejected", { reason: "implausible" });
    return { accepted: false, reason: "implausible" };
  }

  await redis
    .multi()
    .geoadd(`uber:geo:${ping.city}`, ping.lng, ping.lat, `driver:${ping.driverId}`)
    .hset(`uber:last:${ping.driverId}`, {
      lat: ping.lat,
      lng: ping.lng,
      at: ping.clientTime,
    })
    .set(heartbeat, "1", "EX", 30)
    .exec();

  // One ping in every 15 goes to history, not all of them.
  if (ping.seq % 15 === 0) {
    await stream.add("location", { driverId: ping.driverId, ...ping });
  }

  return { accepted: true };
}

app.post("/api/v1/locations", async (request, response) => {
  const result = await ingestLocation({
    ...request.body,
    city: request.user.cityId,
  });
  // 202 even for duplicates: the driver should not retry, and should
  // simply send the next ping on schedule.
  response.status(202).json(result);
});
```

```ts tab="NestJS rides" group="uber-api"
@Controller("api/v1/rides")
export class RidesController {
  constructor(private readonly matching: MatchingService) {}

  @Post()
  @HttpCode(201)
  request(@Body() body: RequestRideDto, @CurrentUser() rider: Rider) {
    return this.matching.requestRide({
      riderId: rider.id,
      pickup: body.pickup,
      dropoff: body.dropoff,
    });
  }

  @Post(":rideId/accept")
  accept(@Param("rideId") rideId: string, @Body() body: AcceptDto) {
    return this.matching.accept(rideId, body.driverId);
  }
}

@Injectable()
export class MatchingService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(PG_POOL) private readonly db: Pool
  ) {}

  async candidates(lng: number, lat: number, city: string) {
    // Redis GEOSEARCH is the fast path; status filtering happens in SQL
    // because only the database knows who is genuinely available.
    return this.redis.geosearch(
      `uber:geo:${city}`,
      "FROMLONLAT",
      lng,
      lat,
      "BYRADIUS",
      2,
      "km",
      "ASC",
      "COUNT",
      20
    );
  }
}
```

```ts tab="Atomic accept" group="uber-dispatch" groupTitle="One driver, one ride, one winner"
-- The whole dispatch decision in one statement pair inside a transaction.
BEGIN;

-- 1. Claim the driver only if they are still free.
UPDATE drivers
   SET status = 'on_trip', updated_at = now()
 WHERE id = $2 AND status = 'available'
RETURNING id;
-- No row returned means another ride won the race: ROLLBACK and offer
-- the ride to the next candidate.

-- 2. Move the ride forward only from a legal state.
UPDATE rides
   SET driver_id = $2,
       status = 'accepted',
       version = version + 1,
       updated_at = now()
 WHERE id = $1
   AND status = 'matching'
   AND version = $3
RETURNING id, status, version;

COMMIT;

-- The partial unique index on rides.driver_id backs up the same rule:
-- a second live ride for this driver fails with 23505 instead of
-- silently double-booking a car.
```

```ts tab="Offer sweep" group="uber-dispatch"
// Offers expire, and an expired offer must return the ride to the pool.
export async function sweepExpiredOffers(db: Pool, batch = 200) {
  const { rows } = await db.query(
    `WITH due AS (
       SELECT id FROM rides
        WHERE status = 'matching'
          AND created_at < now() - interval '20 seconds'
        ORDER BY created_at
        LIMIT $1
        FOR UPDATE SKIP LOCKED
     )
     UPDATE rides r
        SET version = version + 1, updated_at = now()
       FROM due
      WHERE r.id = due.id
     RETURNING r.id, r.rider_id`,
    [batch]
  );

  for (const ride of rows) {
    // Widen the ring, exclude drivers who already declined, and re-offer.
    await dispatchNextCandidate(ride.id, { widenRing: true });
  }

  return rows.length;
}
```

Note the shape of the accept transaction: one conditional update per invariant, with the row count deciding the outcome. No locks that span a network call, no read-then-write window, no reliance on the client arriving in order. If either update returns zero rows, the whole transaction rolls back and the offer moves on.

## Surge pricing and ETA

Surge is a function of demand, supply, and time in a geohash cell. Compute it periodically per cell, smooth it to avoid oscillation, and cap it by policy. ETA comes from road-network routing, not straight-line distance.

Operationally:

- Keep two counters per cell per window in Redis: ride requests and available drivers. A 1–3 minute sliding window is short enough to react and long enough not to flap.
- Compute the multiplier as a bounded function of the demand/supply ratio — for example round to the nearest 0.1 and clamp to a policy maximum — then smooth it with an exponential moving average so the price does not oscillate every ten seconds.
- Publish the price map to the matching and pricing services; never compute surge inside the request path.
- Freeze surge during an incident. A pricing bug during a stadium let-out is a reputational event, not just a revenue one.

ETA has three sources that must be blended: road-network travel time with live traffic, the driver's distance to the pickup point through that network, and a queue of previously observed trips on the same cells. Straight-line distance underestimates badly around rivers, highways, and one-way grids.

## Production notes

- **Keep ingest stateless and regional.** Pings terminate at the nearest region; a cross-region hop per ping adds 100 ms and multiplies egress cost.
- **Cap the ping rate per driver** in Redis (for example 1 per 2 seconds with a burst of 3), and drop the excess silently. A buggy client that retries in a loop can otherwise 10x your ingest.
- **Snapshot on a schedule, not on a ping.** A batch writer reads the index every 60 seconds and writes positions with `COPY`, which keeps the database's write load flat.
- **Treat a missing heartbeat as offline** after two or three ping intervals; do not wait for an explicit logout that may never arrive.
- **Drain before deploy.** Matching workers should finish in-flight offers before shutdown, and offers should be re-queued rather than lost.
- **Reconcile nightly.** Compare live rides against driver status; a driver stuck in `on_trip` with no live ride cannot earn, and support will hear about it within minutes.
- **Retain location history by policy.** Thirty days of ping-level history is plenty for disputes and model training in most jurisdictions; keep aggregates longer.

## Bottlenecks

| Bottleneck | How you recognize it | Mitigation |
| --- | --- | --- |
| Location write volume | Ingest p99 climbing, Redis CPU high, ping lag growing | Redis geo index plus periodic snapshots |
| Hot city cells | One cell's request count dominates; matching p99 only there | Smaller cells, shard by city, widen rings |
| Matching latency | Candidate count high but eligibility low | Precomputed candidates and bounded search radius |
| Dispatch races | `409` on accept, duplicate offer attempts | Atomic driver status transition |
| Trip state consistency | Version conflicts on the same ride | Single-writer transition with version checks |
| Ghost drivers | Candidates rejected at accept time | Heartbeat TTL plus an index sweeper |
| Database write spikes | Snapshot batches colliding with trip traffic | Batch, stagger, and write to a replica-friendly shape |
| Connection fan-out | Gateway memory and fd limits | More gateway pods, one connection per driver |

A hot cell is the bottleneck that surprises people. When demand concentrates in one hexagon, the problem is not global capacity; it is that every request in that cell looks at the same small candidate set, so the useful work per request collapses. Shrinking the cells, pre-expanding into neighbours, and admitting that a stadium exit needs staged pickup zones are the real mitigations.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Redis geo | Very fast nearby queries | Ephemeral, needs snapshots and explicit removal |
| PostGIS | Accurate and durable | Too slow for every ping |
| Queue dispatch | Decouples matching | Eventual delivery and retry logic |
| Surge per cell | Local pricing | Cell boundary effects and oscillation |
| Sequential offers | Simple and driver-friendly | Longer rider wait in thin supply |
| Parallel offers | Faster matches | Drivers lose races; accept conflicts rise |
| Sampling pings for history | Keeps history affordable | Less detail for disputes and model training |
| Snapshotting positions | Durable recovery point | Up to a minute of staleness after a crash |
| Partial unique index on live rides | A hard, durable no-double-booking rule | One more failure mode to translate into `409` |

## Common mistakes

- Writing every location ping to PostgreSQL.
- Matching without checking driver availability atomically.
- Ignoring stale location updates.
- Computing ETA from straight-line distance.
- Letting two dispatch offers assign the same driver.
- Assuming `GEOADD` members expire with a TTL. They do not; you must remove them.
- Reading driver status from the geo index and treating it as authoritative.
- Computing surge inside the ride-request path, where it becomes both a latency and a correctness problem.
- Keeping offers open indefinitely because "the driver might still answer", so the rider waits with no alternative.
- Forgetting the ring expansion, so a rider at a cell boundary gets no candidates while cars idle next door.
- Trusting the client clock for ordering pings or measuring trip duration.

## Metrics to watch

- Ingest: pings per second per region, p99 write latency, duplicate rate, rejected-implausible rate, and dropped-ping ratio.
- Geo index: member count versus online driver count, heartbeat expiries, and sweeper removal rate.
- Matching: time to first offer p50/p99, offers per match, accept rate, offer timeout rate, and cancellation before pickup.
- Supply health: available drivers per live request, by cell and by ring.
- Trip integrity: `409` on accept, version conflicts, double-assignment attempts blocked by the unique index, rides stuck in `matching` beyond a minute.
- Surge: recompute lag, multiplier distribution, cells at the policy cap.
- ETA quality: predicted versus actual pickup time, and the p90 error by cell.
- Database: snapshot batch duration and lock waits; live-ride count per driver, which should never exceed one.

## Key takeaways

- Separate the hot location path from durable trip state.
- Use geospatial indexes and bounded search radii.
- Make driver assignment an atomic state transition.
- Price and route with real demand and road data.
- A location is a TTL-scoped cache entry; a trip status is a transaction with constraints.
- Every offer needs a timeout and every timeout needs a next candidate, or rides silently rot in `matching`.

## Next

Read [Design YouTube](/topics/design-youtube) for another high-volume pipeline.
