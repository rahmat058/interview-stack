---
title: CAP theorem and consistency choices
summary: Consistency, availability, partition tolerance, CP versus AP systems, PACELC, and how to choose a database behavior for an interview scenario.
difficulty: intermediate
topic: cap-theorem
catalogTracks: [must-know-checklist, backend-system-design, software-engineering-core]
tags: [cap-theorem, consistency, availability, partition, pacelc, distributed-systems]
objectives:
  - Define consistency, availability, and partition tolerance precisely
  - Classify a system as CP or AP for a partition scenario
  - Extend the discussion with PACELC latency trade-offs
  - Choose a database behavior for a product requirement
---

## Overview

CAP says a distributed data store can guarantee at most two of three properties during a **network partition**:

- **Consistency (C)** — every read sees the most recent write.
- **Availability (A)** — every request receives a non-error response.
- **Partition tolerance (P)** — the system keeps operating when messages between nodes are lost.

Partitions are unavoidable in a real network, so the practical choice is **CP** or **AP** during a partition. CAP does not say you must abandon one property all the time; it describes behavior when a partition occurs.

## The CAP decision

```mermaid title="CAP during a partition"
flowchart TD
  Partition[Network partition occurs] --> Choice{What matters more}
  Choice -->|Correct data| CP[Reject writes or reads until quorum]
  Choice -->|Keep serving| AP[Accept requests and reconcile later]
  CP --> ExampleC[PostgreSQL primary and quorum]
  AP --> ExampleA[Cassandra or Dynamo-style store]
```

## CP versus AP

| System style | Behavior during partition | Example |
| --- | --- | --- |
| CP | Refuses operations without a quorum; may be unavailable | PostgreSQL with synchronous replication, etcd |
| AP | Accepts reads/writes on both sides; resolves conflicts later | Cassandra, DynamoDB-style stores |
| CA | Only meaningful without partitions | Single-node relational database |

A single-node PostgreSQL is often described as CA, but that is not useful once it is replicated across a network. Most distributed relational setups are CP.

## PACELC

PACELC extends CAP: **if there is a partition (P), choose availability or consistency (A/C); else (E) choose latency or consistency (L/C).**

Even without a partition, synchronous replication adds latency. A multi-region database can be strongly consistent but slower, or faster but eventually consistent. Name that trade-off explicitly.

## Consistency models in practice

- **Strong consistency** — reads see the latest committed write. Simpler to reason about, higher latency.
- **Read-your-writes** — a user sees their own updates, even if other users may see older data.
- **Eventual consistency** — replicas converge eventually. Good for feeds, counters, and caches.
- **Causal consistency** — related events are observed in order.

Choose by user expectation. A payment balance usually needs strong or read-your-writes consistency; a like counter can be eventually consistent.

## Configuration examples

```ts title="db/read-preference.ts"
// Strong read after a write: route to the primary.
export function readAfterWrite(replica: Pool, primary: Pool) {
  return primary.query("SELECT balance_minor FROM accounts WHERE id = $1", [process.env.ACCOUNT_ID]);
}

// Tolerant read: route to a replica and accept a small lag.
export function readEventually(replica: Pool) {
  return replica.query("SELECT post_count FROM profiles WHERE id = $1", [process.env.PROFILE_ID]);
}
```

```yaml title="docker-compose.replication.yaml"
services:
  postgres-primary:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: example
  postgres-replica:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: example
    depends_on:
      - postgres-primary
```

## Interview framing

1. Define the three properties.
2. State that partitions are unavoidable, so the real choice is CP or AP.
3. Pick a behavior for the scenario and justify it.
4. Mention PACELC to show you understand latency trade-offs outside partitions.
5. Give a concrete example and a consistency model.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| CP | Correct data under partition | Temporary unavailability |
| AP | Always accepts requests | Conflict resolution |
| Strong reads | Simple correctness | Latency and reduced availability |
| Eventual reads | Low latency and availability | Stale reads |
| Multi-region | Resilience | Coordination and cost |

## Common mistakes

- Saying "pick two of three" without the partition context.
- Calling a single-node database distributed.
- Assuming AP means no consistency model at all.
- Ignoring latency when discussing consistency.
- Forgetting conflict resolution in an AP design.

## Key takeaways

- CAP is about behavior during a network partition.
- Choose CP when correctness dominates; choose AP when availability dominates.
- PACELC adds the latency-versus-consistency trade-off.
- Always name the conflict resolution or convergence strategy.

## Next

Read [Backend tooling you should know](/topics/backend-tooling-stack) for the practical stack around these decisions.
