---
title: Design Uber
summary: Location ingestion, geospatial indexing, driver matching, trip state, surge pricing, ETA, and PostgreSQL plus MongoDB models at ride-hailing scale.
difficulty: advanced
topic: design-uber
catalogTracks: [backend-system-design]
tags: [system-design, hld, uber, geospatial, matching, location, postgresql, mongodb]
objectives:
  - Ingest high-frequency location updates efficiently
  - Match riders to nearby drivers with geospatial indexes
  - Model the trip lifecycle and surge pricing
  - Identify hot-cell and dispatch bottlenecks
---

## Overview

A ride-hailing system continuously ingests driver locations, matches riders to nearby drivers, tracks a trip through its lifecycle, and prices the ride based on demand. The dominant write load is location pings; the dominant correctness requirement is a consistent trip state.

## Requirements

- Drivers send location updates every few seconds.
- Riders request a ride and see nearby driver ETAs.
- Match a rider to an available driver and dispatch.
- Track pickup, drop-off, cancellation, and payment.
- Apply surge pricing by area and time.
- Survive driver disconnects and duplicate updates.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Concurrent drivers | 1M | Location ingestion and connection fan-out |
| Location updates | 250k/s | In-memory geo index, not a relational write per ping |
| Ride requests | 100k/s peak | Matching service and queue |
| Trip records | Billions | Partition and archive |
| Matching latency | p99 < 2 s | Precomputed geo cells |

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

## Data model

### PostgreSQL

```sql title="postgres/rides.sql"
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
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX rides_status_idx ON rides (status, created_at);
```

PostGIS gives accurate distance queries. For the hot location path, keep a Redis geospatial index and persist only periodic snapshots to PostgreSQL.

### MongoDB

```ts title="mongo/trip-event.model.ts"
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

export const TripEvent = model("TripEvent", TripEventSchema);
```

MongoDB is a good fit for the high-volume location and trip event stream. Keep the ride's authoritative state in PostgreSQL.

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

## Matching and trip flow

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

## Location ingestion and geospatial indexing

- Use a Redis geohash or sorted set per city cell for fast nearby queries.
- Update Redis on every ping; snapshot to PostgreSQL every 30–60 seconds.
- Expire stale drivers so the index does not return ghost cars.
- Use PostGIS `ST_DWithin` for accurate distance filtering and trip history.

```sql title="postgres/nearby.sql"
SELECT id, ST_Distance(location, ST_MakePoint($1, $2)::geography) AS meters
  FROM drivers
 WHERE status = 'available'
   AND ST_DWithin(location, ST_MakePoint($1, $2)::geography, 3000)
 ORDER BY meters
 LIMIT 20;
```

## Surge pricing and ETA

Surge is a function of demand, supply, and time in a geohash cell. Compute it periodically per cell, smooth it to avoid oscillation, and cap it by policy. ETA comes from road-network routing, not straight-line distance.

## Bottlenecks and trade-offs

| Bottleneck | Mitigation |
| --- | --- |
| Location write volume | Redis geo index plus periodic snapshots |
| Hot city cells | Smaller cells, shard by city |
| Matching latency | Precomputed candidates and bounded search radius |
| Dispatch races | Atomic driver status transition |
| Trip state consistency | Single-writer transition with version checks |

| Decision | Strength | Cost |
| --- | --- | --- |
| Redis geo | Very fast nearby queries | Ephemeral, needs snapshots |
| PostGIS | Accurate and durable | Too slow for every ping |
| Queue dispatch | Decouples matching | Eventual delivery |
| Surge per cell | Local pricing | Cell boundary effects |

## Common mistakes

- Writing every location ping to PostgreSQL.
- Matching without checking driver availability atomically.
- Ignoring stale location updates.
- Computing ETA from straight-line distance.
- Letting two dispatch offers assign the same driver.

## Key takeaways

- Separate the hot location path from durable trip state.
- Use geospatial indexes and bounded search radii.
- Make driver assignment an atomic state transition.
- Price and route with real demand and road data.

## Next

Read [Design YouTube](/topics/design-youtube) for another high-volume pipeline.
