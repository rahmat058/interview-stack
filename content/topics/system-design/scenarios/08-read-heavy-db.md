---
title: Read-heavy database
summary: Offload reads to replicas, route around replication lag, and keep the primary for writes and fresh reads.
difficulty: advanced
topic: read-heavy-db
catalogTracks: [backend-system-design]
tags: [scenario, database, replication, read-replicas, lag, postgresql]
objectives:
  - Confirm that reads dominate database load
  - Add read replicas and route reads away from the primary
  - Handle replication lag and read-your-writes
  - Monitor replica health and lag
---

## Overview

A read-heavy workload can overload the primary even when every query is indexed. Read replicas offload those reads. The catch is replication lag: replicas are eventually consistent, so some reads must stay on the primary.

## Symptom

The primary database shows high CPU and read IOPS. Write latency rises because reads compete for the same resources. Adding indexes helps individual queries but does not reduce the total read volume.

## Diagnose first

```mermaid title="Read routing"
flowchart TD
  App[Application] --> Router{Read or write}
  Router -->|write| Primary[(Primary)]
  Router -->|fresh read| Primary
  Router -->|eventual read| Replica1[(Replica 1)]
  Router -->|eventual read| Replica2[(Replica 2)]
  Primary --> Replica1
  Primary --> Replica2
```

## Evidence to collect

- Read-to-write ratio and query mix.
- Primary CPU, IOPS, and connection count.
- Replica lag in seconds or bytes.
- Queries that must be immediately consistent.
- Failover and promotion procedure.

## Fix

```ts title="express/db.ts"
import { Pool } from "pg";

export const primary = new Pool({ connectionString: process.env.DATABASE_URL });
export const replicas = [
  new Pool({ connectionString: process.env.DATABASE_REPLICA_1 }),
  new Pool({ connectionString: process.env.DATABASE_REPLICA_2 }),
];

export function readPool() {
  return replicas[Math.floor(Math.random() * replicas.length)];
}
```

```ts title="express/orders.service.ts"
export async function listOrders(userId: string) {
  const { rows } = await readPool().query(
    `SELECT id, status, total_minor FROM orders
      WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
    [userId]
  );
  return rows;
}

export async function createOrder(input: NewOrder) {
  const { rows } = await primary.query(
    `INSERT INTO orders (user_id, total_minor) VALUES ($1, $2) RETURNING *`,
    [input.userId, input.totalMinor]
  );
  return rows[0];
}
```

Route reads that must reflect a just-completed write to the primary, or pin the user to the primary for a short window. Document the consistency guarantee per endpoint.

## Lag and failover

- Monitor `pg_stat_replication` and alert when lag exceeds the acceptable window.
- Use a synchronous replica for critical reads if the latency budget allows.
- Remove unhealthy replicas from the read pool.
- Test promotion of a replica to primary in staging.
- Ensure the application reconnects after failover.

## Prevention

- Keep read queries indexed and projected.
- Cap the number of connections per pool.
- Use caching for extremely hot reads.
- Review read-your-writes requirements for every new endpoint.
- Load-test failover, not only steady state.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Read replicas | Offloads reads | Replication lag |
| Synchronous replica | Fresher reads | Higher write latency |
| Primary-only reads | Strong consistency | No read offload |
| Random routing | Even load | Uneven replica health |
| Caching | Very fast reads | Staleness and invalidation |

## Key takeaways

- Replicas solve read volume, not bad queries.
- Route consistency-sensitive reads to the primary.
- Monitor lag and remove unhealthy replicas.
- Test failover and promotion.

## Next

Read [Write-heavy database](/topics/write-heavy-db) for the write-side counterpart.
