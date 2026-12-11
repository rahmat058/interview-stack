---
title: Write-heavy database
summary: Shard on a high-cardinality key, avoid hot partitions, and plan cross-shard queries before the first reshard.
difficulty: advanced
topic: write-heavy-db
catalogTracks: [backend-system-design]
tags: [scenario, database, sharding, partitioning, hotspots, scaling]
objectives:
  - Confirm that writes exceed a single primary
  - Choose a shard key that spreads load
  - Handle cross-shard reads and transactions
  - Plan resharding and hotspot mitigation
---

## Overview

When writes saturate the primary, replicas do not help; they only copy the writes. Sharding splits data across independent primaries. The design succeeds or fails on the shard key.

## Symptom

Write latency and lock waits rise. The primary's CPU and IOPS are saturated by inserts and updates. Adding indexes makes writes slower. Replication lag grows because replicas cannot keep up.

## Diagnose first

```mermaid title="Shard routing"
flowchart TD
  App[Application] --> Router[Shard router]
  Router -->|hash userId| S1[(Shard 1)]
  Router -->|hash userId| S2[(Shard 2)]
  Router -->|hash userId| S3[(Shard 3)]
  S1 --> R1[(Replica)]
  S2 --> R2[(Replica)]
  S3 --> R3[(Replica)]
```

## Evidence to collect

- Write throughput and lock contention.
- Hot tables and hot rows.
- Candidate shard keys and their cardinality.
- Cross-entity access patterns.
- Reporting and analytics requirements.

## Choosing a shard key

- High cardinality, evenly distributed, and present in most queries.
- Avoid monotonically increasing keys that put all new writes on one shard.
- Avoid low-cardinality keys such as country or status.
- A composite key can balance distribution, but it complicates routing.

Good candidates: `user_id`, `tenant_id`, or a hash of `order_id` when orders are accessed by id. Bad candidates: `created_at`, `status`, or a small enum.

## Fix

```ts title="express/shard-router.ts"
const SHARDS = [shard1, shard2, shard3];

export function shardFor(tenantId: string) {
  const hash = createHash("md5").update(tenantId).digest();
  return SHARDS[hash.readUInt32BE(0) % SHARDS.length];
}

export async function insertOrder(order: NewOrder) {
  const shard = shardFor(order.tenantId);
  return shard.query(
    `INSERT INTO orders (id, tenant_id, total_minor) VALUES ($1, $2, $3) RETURNING *`,
    [order.id, order.tenantId, order.totalMinor]
  );
}
```

## Cross-shard concerns

- **Queries** — fetch from each shard and merge in the application, or maintain a read model.
- **Transactions** — avoid cross-shard transactions; use sagas or keep related rows on one shard.
- **Unique constraints** — only local to a shard unless you add a global index.
- **Reporting** — replicate into a warehouse rather than querying every shard live.
- **Resharding** — use consistent hashing or a mapping table so adding shards moves a bounded key range.

## Prevention

- Design the shard key around the dominant access pattern.
- Keep shard counts small at first and reshard with a plan.
- Monitor per-shard write latency and storage skew.
- Avoid auto-increment ids as shard keys.
- Document which queries are cross-shard.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Hash sharding | Even distribution | Harder range queries |
| Range sharding | Efficient range scans | Hot ranges over time |
| Directory mapping | Flexible resharding | Lookup service |
| Few large shards | Simpler operations | Coarse scaling |
| Many small shards | Fine scaling | Operational overhead |

## Key takeaways

- Sharding scales writes; replicas do not.
- The shard key determines distribution and query complexity.
- Avoid cross-shard transactions and hot keys.
- Plan resharding before you need it.

## Next

Read [Write spikes](/topics/write-spikes) when the problem is bursty rather than sustained.
