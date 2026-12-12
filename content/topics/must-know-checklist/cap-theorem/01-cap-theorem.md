---
title: CAP theorem and consistency choices
summary: Consistency, availability, partition tolerance, CP versus AP, PACELC, and how a real payments and catalog system splits the decision per datastore — PostgreSQL synchronous replication, MongoDB read and write concern, quorum math, and the consistency model each product requirement actually needs.
difficulty: intermediate
topic: cap-theorem
catalogTracks: [must-know-checklist, backend-system-design, software-engineering-core]
tags: [cap-theorem, consistency, availability, partition, pacelc, distributed-systems, quorum, replication, postgresql, mongodb]
objectives:
  - Define consistency, availability, and partition tolerance precisely
  - Classify a system as CP or AP for a partition scenario
  - Extend the discussion with PACELC latency trade-offs
  - Choose a database behavior for a product requirement
  - Map CP and AP choices onto PostgreSQL synchronous replication and MongoDB read and write concern
---

## Overview

CAP says a distributed data store can guarantee at most two of three properties during a **network partition**:

- **Consistency (C)** — every read sees the most recent write.
- **Availability (A)** — every request receives a non-error response.
- **Partition tolerance (P)** — the system keeps operating when messages between nodes are lost.

In the shop.example.com platform this is not a whiteboard exercise. Payments live in PostgreSQL with a primary in eu-central-1 and a synchronous standby in eu-west-1. The catalog and reviews live in MongoDB as a three-member replica set, and Redis caches product reads with a 300 second TTL. Peak traffic is 3,200 orders per minute and 41,000 catalog reads per second. Checkout cannot double-charge; a stale product listing is annoying but survivable.

On 2026-11-27 at 08:42 UTC the inter-region link between eu-central-1 and eu-west-1 degraded to 12 percent packet loss. The two systems answered the same event in opposite ways:

- PostgreSQL with `synchronous_standby_names` configured stopped committing. The primary waited for a standby acknowledgement that never arrived, so checkout returned `503` for 3 minutes 40 seconds instead of risking a lost payment. That is CP.
- MongoDB kept serving reads from a secondary with `readConcern: local`. Buyers saw a listing that a seller had withdrawn 2 minutes earlier, and 17 orders landed on a delisted SKU that had to be refunded. That is AP.

Both behaviors were correct. The failure was that nobody had written down which datastore was allowed to do which, so the incident review could not answer "was that acceptable" for either one.

Partitions are unavoidable in a real network, so the practical choice is **CP** or **AP** during a partition. CAP does not say you must abandon one property all the time; it describes behavior when a partition occurs.

## What CAP decides — and what it does not decide

CAP is a lens for one question: when replicas cannot talk, does a request fail or does it succeed with data that may be stale or divergent? It is not a product-selection checklist.

| CAP gives you | How it is used in practice |
| --- | --- |
| A forced choice per operation during a partition | Decide per aggregate: money is CP, catalog is AP |
| Language for quorum configurations | `W + R > N`, `min.insync.replicas`, MongoDB `w: majority` |
| A reason to name the failure mode up front | "Checkout fails closed during a region partition" is a written SLO |
| A bridge to PACELC | The same trade-off exists without any partition, as latency |
| A review question for every replicated store | Which side of the split accepts writes, and who reconciles |

| CAP does not give you | What to use instead |
| --- | --- |
| A choice of two out of three | Partitions exist, so P is not optional; the real choice is C or A during P |
| A verdict on an unreplicated single node | That node is CA only while nothing fails; replication changes the answer |
| Any statement about latency | PACELC, or a latency budget per endpoint |
| Conflict resolution for an AP store | A merge rule: last-write-wins, version vectors, CRDTs, or an application-level reconciliation job |
| Transaction isolation semantics | ACID and isolation levels; CAP's C is linearizability, not ACID's C |
| Guidance on partial failure inside one request | Timeouts, retries with idempotency keys, and circuit breakers |

> [!INFO]
> The **C** in CAP means linearizability — every operation appears to take effect atomically at a single point in time. ACID's **C** means constraints are not violated. A system can be ACID on one node and still violate CAP's C the moment it replicates asynchronously, which is why "we use a relational database, so we are consistent" is not an answer.

## The CAP decision

```mermaid title="CAP during a partition"
flowchart TD
  Partition[Network partition occurs] --> Choice{What matters more}
  Choice -->|Correct data| CP[Reject writes or reads until quorum]
  Choice -->|Keep serving| AP[Accept requests and reconcile later]
  CP --> ExampleC[PostgreSQL primary and quorum]
  AP --> ExampleA[Cassandra or Dynamo-style store]
```

The decision is rarely made once for a whole platform. It is made per aggregate, per operation, and sometimes per endpoint:

```mermaid title="Same partition two different answers"
sequenceDiagram
  participant A as Checkout API
  participant P as PG primary east
  participant S as PG sync standby west
  participant M as Mongo primary
  participant R as Mongo secondary
  A->>P: UPDATE orders SET status paid
  P--xS: Replication blocked by partition
  P-->>A: Commit waits for sync standby then fails
  A->>M: Read product listing with local concern
  M-->>R: Asynchronous replication
  R-->>A: Stale listing served with no error
```

The left half fails closed; the right half fails open and stale. Neither is a bug. What would be a bug is a payment endpoint that fails open, or a catalog endpoint that returns 503 during a link flap and takes the storefront down with it.

## CP versus AP

| System style | Behavior during partition | Example |
| --- | --- | --- |
| CP | Refuses operations without a quorum; may be unavailable | PostgreSQL with synchronous replication, etcd |
| AP | Accepts reads/writes on both sides; resolves conflicts later | Cassandra, DynamoDB-style stores |
| CA | Only meaningful without partitions | Single-node relational database |

A single-node PostgreSQL is often described as CA, but that is not useful once it is replicated across a network. Most distributed relational setups are CP.

The classification depends on configuration, not the logo on the box. The same PostgreSQL cluster is CP with `synchronous_commit = remote_apply` and effectively AP for readers with `synchronous_commit = local` plus reads routed to a lagging replica. The same MongoDB replica set is AP with `w: 1` and reads on a secondary, and CP for that write with `w: "majority"` and `readConcern: "majority"`. Say the configuration out loud; the product name answers nothing.

## How it works

A partition is not a binary event. Nodes keep running, timers keep firing, and each side of the split must decide what to do with requests it cannot validate against the other side. Three mechanisms decide the outcome.

**Quorums.** With `N` replicas, a write acknowledged by `W` nodes and a read served by `R` nodes is guaranteed to see the latest write when `W + R > N`. That is why three replicas with `W=2, R=2` is a common default: any two write acks and any two read responses must share at least one node.

| Replicas `N` | `W` | `R` | `W + R > N` | Effect |
| --- | --- | --- | --- | --- |
| 3 | 1 | 1 | No | Fast, stale reads possible, a node loss can lose a write |
| 3 | 2 | 2 | Yes | Read-your-writes across clients, tolerates 1 node down |
| 3 | 3 | 1 | Yes | Every replica must ack; one node down blocks writes |
| 5 | 3 | 3 | Yes | Tolerates 2 nodes down, higher commit latency |

**Majority and leader leases.** Raft-style systems such as etcd elect a leader and require a majority to commit. During a partition the minority side cannot win an election and cannot commit, so it refuses writes: CP by construction. The majority side keeps working, which is why an odd number of voters matters — a 2-node cluster tolerates zero failures.

**Replication timing.** Asynchronous replication acknowledges the write before the follower has it. That is fast and it is lossy on failover. Synchronous replication moves the acknowledgement after the follower — and, with PostgreSQL `remote_apply`, after the follower has applied it and can serve it. Every step you move the acknowledgement point adds one network round trip to the commit and moves the system further toward CP.

> [!WARNING]
> `synchronous_commit = off` is the wrong fix for "writes block when the standby is down". The primary acknowledges before the local WAL is flushed, so an OS crash or a power loss can lose transactions that the client was told were committed — silently, with no replication involved. If blocking commits are unacceptable during a planned region outage, change `synchronous_standby_names` in a runbook step and record the durability window you are accepting; do not weaken fsync.

## PACELC

PACELC extends CAP: **if there is a partition (P), choose availability or consistency (A/C); else (E) choose latency or consistency (L/C).**

Even without a partition, synchronous replication adds latency. A multi-region database can be strongly consistent but slower, or faster but eventually consistent. Name that trade-off explicitly.

Concrete numbers make the second half of PACELC real. eu-central-1 to eu-west-1 is roughly a 40 ms round trip. A synchronous commit that waits for a cross-region standby therefore adds about 40 ms to every write; at 3,200 orders per minute that is invisible, but on a 20,000 writes per second counter table it is the entire latency budget. Options in order of cost:

1. Commit locally and accept a bounded loss window on failover — the EC path.
2. Commit to an in-region standby and keep a third copy cross-region asynchronously — lower latency, smaller blast radius, still lossy for the last writes.
3. Commit to a cross-region standby with `remote_apply` — reads anywhere are fresh, latency paid by every writer.

## Consistency models in practice

- **Strong consistency** — reads see the latest committed write. Simpler to reason about, higher latency.
- **Read-your-writes** — a user sees their own updates, even if other users may see older data.
- **Eventual consistency** — replicas converge eventually. Good for feeds, counters, and caches.
- **Causal consistency** — related events are observed in order.

Choose by user expectation. A payment balance usually needs strong or read-your-writes consistency; a like counter can be eventually consistent.

| Requirement | Weakest model that is still correct | Why |
| --- | --- | --- |
| Account balance before a transfer | Strong, or read-your-writes on the writer | A stale balance permits overdraft |
| Order confirmation screen | Read-your-writes | The buyer must see the order they just placed |
| Product listing and price | Eventual, bounded by TTL | A 300 second stale price is a business decision, not a bug |
| Review count and average rating | Eventual | Recomputed asynchronously from the review stream |
| Seller payout ledger | Strong plus an idempotent adjustment | Money moves once, and reconciliation is auditable |
| Inventory available-to-promise | Strong on the reservation row | Two buyers cannot reserve the last unit |

## Implementation — PostgreSQL versus MongoDB

The same two decisions, expressed in configuration and code. Both tabs show a real production shape: a durable primary, a replica that can be read from, and an explicit statement of what a client is allowed to observe.

```conf tab="PostgreSQL" group="cap-consistency" groupTitle="The same choice in two datastores"
# primary: postgresql.conf
wal_level = replica
max_wal_senders = 10
max_replication_slots = 10
wal_keep_size = 512MB

# CP for writes: a commit waits until the standby has applied the change.
# remote_apply means a read on the standby sees the row immediately, which is
# what makes read-your-writes work across regions.
synchronous_commit = remote_apply
synchronous_standby_names = 'ANY 1 (pg_west_1, pg_west_2)'

# standby: bootstrap once, then start in standby mode
# pg_basebackup -h pg_east -D /var/lib/postgresql/data -U replicator -Fp -Xs -P -R
# primary_conninfo is written by -R; the standby then reconnects on its own.
hot_standby = on
```

```js tab="MongoDB" group="cap-consistency"
// replSetInitiate for a three-member set. With 3 voting members, a majority is 2,
// so the set survives any single node loss and stalls writes during a partition
// that isolates the primary from both secondaries.
rs.initiate({
  _id: "orders-rs",
  members: [
    { _id: 0, host: "mongo-a:27017", priority: 2 },
    { _id: 1, host: "mongo-b:27017", priority: 1 },
    { _id: 2, host: "mongo-c:27017", priority: 1 }
  ],
  settings: { writeConcernMajorityJournalDefault: true }
});

// CP for money: the write is acknowledged only after a majority has journaled it.
await payments.insertOne(
  { orderId, amountMinor, status: "captured" },
  { writeConcern: { w: "majority", j: true, wtimeout: 5000 } }
);

// AP for the catalog: served from a secondary, allowed to be 90s stale. local is
// already the default read concern; readPreference is what changes the answer.
await products
  .find(
    { category },
    { readConcern: { level: "local" }, readPreference: "secondaryPreferred", maxTimeMS: 200 }
  )
  .toArray();
```

```ts tab="Read routing" group="cap-reads" groupTitle="Read routing that matches the model"
// Strong read after a write: route to the primary.
export function readAfterWrite(replica: Pool, primary: Pool) {
  return primary.query("SELECT balance_minor FROM accounts WHERE id = $1", [process.env.ACCOUNT_ID]);
}

// Tolerant read: route to a replica and accept a small lag.
export function readEventually(replica: Pool) {
  return replica.query("SELECT post_count FROM profiles WHERE id = $1", [process.env.PROFILE_ID]);
}
```

```ts tab="Read-your-writes router" group="cap-reads"
import type { Pool } from "pg";

// Cap the replica lag the product is willing to serve. Above the cap, the
// replica is treated as unavailable rather than as fresh.
const MAX_REPLAY_LAG_MS = 2_000;

export async function readProfile(
  primary: Pool,
  replica: Pool,
  profileId: string,
  justWroteAt: number | null
) {
  const wroteRecently =
    justWroteAt !== null && Date.now() - justWroteAt < MAX_REPLAY_LAG_MS;

  const { rows: lagRows } = await replica.query<{ lag_ms: string }>(
    `SELECT COALESCE(
              EXTRACT(EPOCH FROM (now() - pg_last_xact_replay_timestamp())) * 1000,
              0
            ) AS lag_ms`
  );
  const lagging = Number(lagRows[0].lag_ms) > MAX_REPLAY_LAG_MS;

  const target = wroteRecently || lagging ? primary : replica;
  const { rows } = await target.query(
    `SELECT id, display_name, post_count FROM profiles WHERE id = $1`,
    [profileId]
  );
  return rows[0] ?? null;
}
```

```yaml tab="Rehearse locally" group="cap-local" groupTitle="Reproduce the partition before production"
services:
  postgres-primary:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: example
    command: >
      postgres -c wal_level=replica -c max_wal_senders=10
      -c synchronous_commit=remote_apply
      -c synchronous_standby_names='*'
  postgres-replica:
    image: postgres:16
    # Run as postgres, not root: the server refuses to start as root.
    user: postgres
    environment:
      POSTGRES_PASSWORD: example
      PGPASSWORD: example
    depends_on:
      - postgres-primary
    # Base backup plus -R, which writes standby.signal and primary_conninfo.
    # cluster_name is the name that pg_stat_replication reports.
    command: >
      bash -c "until pg_isready -h postgres-primary -U postgres; do sleep 1; done;
      rm -rf /var/lib/postgresql/data/*;
      pg_basebackup -h postgres-primary -U postgres -D /var/lib/postgresql/data -Fp -Xs -R;
      postgres -c hot_standby=on -c cluster_name=postgres-replica"
```

```bash tab="Verify replication" group="cap-local"
# Is the standby synchronous, and how far behind is it?
# '*' in synchronous_standby_names matches any connected standby, which keeps a
# throwaway rehearsal simple; production names the two standbys explicitly.
docker compose exec postgres-primary \
  psql -U postgres -c "SELECT application_name, state, sync_state, replay_lag FROM pg_stat_replication;"

# Break the link and watch whether commits block. This is the test that proves
# the CP claim in the design doc instead of asserting it.
docker compose pause postgres-replica
docker compose exec postgres-primary \
  psql -U postgres -c "CREATE TABLE t (id int);"
docker compose unpause postgres-replica

# MongoDB: which node is primary, and who is behind?
mongosh --eval "rs.status().members.map(m => [m.name, m.stateStr])"
mongosh --eval "db.serverStatus().metrics.repl.buffer"
```

The `pg_stat_replication` view reports `sync_state` as `async`, `potential`, `sync`, or `quorum`, so a monitoring query can prove the CP claim. `replay_lag` is the number that decides whether the replica can serve a tolerated read.

## Production notes

- Write the choice down per endpoint, not per product: "checkout writes are CP, catalog reads are AP with a 300 s cache TTL and a 2 s replica lag cap".
- Prefer `ANY 1 (standby_a, standby_b)` over a single named synchronous standby. A single sync standby makes the primary unavailable whenever that one node is, which turns a CP choice into a self-inflicted outage.
- Keep a runbook step for a planned region loss: remove the sync standby name, commit locally, and record the accepted durability window with a timestamp in the incident log.
- Test the partition, not the happy path. Pause a replica, drop a security group rule, or use `iptables` on the replication port and confirm the failure mode matches the document.
- An AP write path needs a merge owner. Last-write-wins on a timestamp silently drops writes; a version field plus a reconciliation job at least makes the loss auditable.
- Failover is a consistency event. An async standby promoted after a crash loses the writes it never received, so the recovery plan needs a "what did we lose" query, not just a "we are back" message.
- Bound the client: a 30 second retry storm against a quorum-less primary converts a CP decision into a total outage for every endpoint that shares the connection pool.
- In a MongoDB Primary-Secondary-Arbiter set, `w: "majority"` needs the single data-bearing secondary to acknowledge, so losing that secondary stalls writes even though two voting members are still up. Prefer three data-bearing members.

## Bottlenecks

- **Cross-region round trip.** Every synchronous commit pays the link latency; a 40 ms RTT caps a single-writer workload near 25 writes per second per connection.
- **Quorum wait tail.** Commit latency is the slowest needed replica, so p99 follows the slowest follower, not the average.
- **Replication backlog.** A burst that outruns the network creates a lag backlog that takes longer to drain than the burst lasted.
- **Failover detection.** Election and promotion time add seconds of unavailability precisely when traffic is already failing.
- **Write blocks under CP.** When the quorum is gone, the queue of waiting writers holds connections and memory; without a timeout, the pool empties and unrelated queries starve.
- **Conflict resolution cost on AP.** Concurrent writes must be merged on read or in a background job, which pushes cost into the read path or into an operational process.
- **Reconnect storms.** Every client reconnects at once after a failover; without jitter, the promoted node is saturated before it serves a single useful request.

## Interview framing

1. Define the three properties.
2. State that partitions are unavoidable, so the real choice is CP or AP.
3. Pick a behavior for the scenario and justify it.
4. Mention PACELC to show you understand latency trade-offs outside partitions.
5. Give a concrete example and a consistency model.
6. Name the configuration that implements the choice — sync standby, `w: majority`, `readConcern`, quorum size — and the metric that proves it is still true.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| CP | Correct data under partition | Temporary unavailability |
| AP | Always accepts requests | Conflict resolution |
| Strong reads | Simple correctness | Latency and reduced availability |
| Eventual reads | Low latency and availability | Stale reads |
| Multi-region | Resilience | Coordination and cost |
| Synchronous replication | No silent loss on failover | Commit latency and write unavailability |
| Asynchronous replication | Fast commits and read scaling | A failover loses recent writes |
| `W + R > N` quorums | Tunable per operation | More nodes acked per request |
| Read-your-writes routing | Cheap user-visible correctness | Extra code and a lag signal to maintain |
| AP with last-write-wins | Last writer always wins without blocking | Concurrent updates are silently dropped |
| AP with explicit reconciliation | Loss is detectable and auditable | A job, a schema, and an owner |

## Common mistakes

- Saying "pick two of three" without the partition context.
- Calling a single-node database distributed.
- Assuming AP means no consistency model at all.
- Ignoring latency when discussing consistency.
- Forgetting conflict resolution in an AP design.
- Classifying a datastore by product name instead of by its replication and concern settings.
- Setting `synchronous_commit = off` to avoid blocked writes and calling the data safe.
- Reading from a replica for a screen that follows a write, with no lag cap and no primary fallback.
- Assuming a three-node MongoDB set with an arbiter is as resilient as three data-bearing members.
- Treating a failover as lossless because replication was "on".
- Documenting CAP for the architecture but never testing the partition behavior.

## Signals to verify

- `pg_stat_replication.sync_state` is `sync` or `quorum` for the intended standbys, not `async`.
- `replay_lag` stays under the cap written in the endpoint's consistency note.
- Checkout write availability is tracked separately from catalog availability, so a CP decision does not hide inside a single platform-wide SLO.
- MongoDB `writeConcernErrors` and `wtimeout` counts are zero on payment writes; a rising count means the majority is unhealthy.
- Replica-set election count and last election time are visible on a dashboard.
- A documented partition drill exists with a date, the command used, and the observed behavior.
- Every aggregate in the data model has an owner and a stated model, and the list has no "we will figure it out later" rows.

## Key takeaways

- CAP is about behavior during a network partition.
- Choose CP when correctness dominates; choose AP when availability dominates.
- PACELC adds the latency-versus-consistency trade-off.
- Always name the conflict resolution or convergence strategy.
- The choice is per operation and lives in configuration — replication mode, quorum size, write and read concern — not in a product name.
- A CP claim you have not tested with a paused replica is a guess.

## Next

Read [Backend tooling you should know](/topics/backend-tooling-stack) for the practical stack around these decisions. Then study [Transactions, isolation, and ACID in PostgreSQL](/topics/acid-properties) for the other meaning of consistency, and [Design a distributed rate limiter](/topics/design-a-distributed-rate-limiter) for a case where the AP choice costs money.
