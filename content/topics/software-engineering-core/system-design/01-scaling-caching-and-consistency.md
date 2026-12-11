---
title: Scaling, caching, and consistency fundamentals
summary: Vertical versus horizontal scaling, load balancing, caching, CDNs, sharding, replication, CAP, consistency models, and consistent hashing.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [system-design, scaling, caching, cdn, sharding, replication, cap]
objectives:
  - Explain when to scale up versus scale out
  - Choose a caching layer and invalidation strategy
  - Reason about replication, sharding, and CAP trade-offs
  - Place a consistent-hashing ring in a sharded system
---

## Overview

Scaling is the set of decisions that keep a system fast as traffic and data grow. The first moves are vertical scaling, caching, and read replicas. The later moves are sharding, partitioning, and multi-region deployment.

## Scale up versus scale out

- **Vertical scaling** adds CPU, memory, or disk to one machine. Simple, but has a ceiling and a single point of failure.
- **Horizontal scaling** adds machines behind a load balancer. It requires stateless services, shared storage, and careful session handling.

```mermaid title="Scale-out request path"
flowchart TD
  Client[Clients] --> DNS[DNS]
  DNS --> LB[Load balancer]
  LB --> App1[App node 1]
  LB --> App2[App node 2]
  LB --> App3[App node 3]
  App1 --> Cache[(Redis)]
  App2 --> Cache
  App3 --> Cache
  App1 --> Primary[(Primary DB)]
  Primary --> Replica1[(Read replica)]
  Primary --> Replica2[(Read replica)]
```

Load balancers distribute traffic with round robin, least connections, or hashing. Health checks remove unhealthy nodes. Sticky sessions are a smell; store session state in a shared cache instead.

## Caching

Caching trades freshness and memory for latency and load. Common layers:

- **Browser cache** — HTTP headers, ETags.
- **CDN** — static assets and cacheable responses at the edge.
- **Application cache** — Redis or an in-process LRU.
- **Database cache** — buffer pool and materialized views.

Invalidation strategies: TTL, write-through, write-behind, and explicit purge. Cache-aside is the most common: read the cache, load from the database on a miss, then populate. Always set a TTL and a maximum size.

## Replication and sharding

- **Replication** copies data to read replicas. It improves read throughput and availability, but adds replication lag. Reads that must be fresh go to the primary.
- **Sharding** splits data across nodes by a shard key. It improves write throughput and storage, but cross-shard joins and transactions become expensive.
- **Partitioning** splits one table by range, list, or hash inside one database.

Choose a shard key with high cardinality and even distribution. A hot key or a monotonically increasing key creates hotspots.

## Consistent hashing

A consistent-hashing ring maps keys and nodes to the same circular space. Adding or removing a node moves only a fraction of keys, unlike `hash % N`, which remaps almost everything when `N` changes. Virtual nodes improve balance.

```ts title="hashing/ring.ts"
import { createHash } from "node:crypto";

function hash(value: string) {
  return parseInt(createHash("md5").update(value).digest("hex").slice(0, 8), 16);
}

export class HashRing {
  private nodes: Array<{ hash: number; name: string }> = [];

  add(name: string, virtualNodes = 100) {
    for (let i = 0; i < virtualNodes; i += 1) {
      this.nodes.push({ hash: hash(`${name}#${i}`), name });
    }
    this.nodes.sort((a, b) => a.hash - b.hash);
  }

  get(key: string): string | undefined {
    const point = hash(key);
    return this.nodes.find((node) => node.hash >= point)?.name ?? this.nodes[0]?.name;
  }
}
```

## CAP and consistency models

CAP says that during a network partition you must choose consistency or availability. PACELC extends it: even without a partition, there is a latency-versus-consistency trade-off.

| Model | Guarantee | Example |
| --- | --- | --- |
| Strong | Reads see the latest committed write | Single-node relational transaction |
| Read-your-writes | A client sees its own writes | Session-pinned replica |
| Eventual | Replicas converge over time | Multi-region cache or DNS |
| Monotonic reads | A client never goes backward in time | Sticky replica |

Name the guarantee the product needs. "Eventually consistent" is not an apology; it is a contract with a convergence window.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Read replicas | Scale reads easily | Replication lag |
| Sharding | Scale writes and storage | Cross-shard complexity |
| Aggressive caching | Very fast reads | Stale data and invalidation work |
| Multi-region | Low latency and resilience | Consistency and cost |
| Consistent hashing | Minimal key movement | Ring management |

## Common mistakes

- Sharding before adding indexes, replicas, and caching.
- Choosing a low-cardinality shard key.
- Forgetting replication lag when reading immediately after a write.
- Caching without a TTL or size limit.
- Treating CAP as "pick two" without naming the partition scenario.

## Key takeaways

- Scale vertically first, then cache and replicate, then shard.
- Cache with an explicit invalidation policy and a bound.
- Replication buys reads; sharding buys writes and storage.
- State the consistency guarantee the product actually needs.

## Next

Read [Queues, rate limiting, and idempotency](/topics/queues-rate-limiting-and-idempotency) for the asynchronous side of scaling.
