---
title: Single point of failure
summary: Map every component whose failure ends the service, remove the SPOFs that hide in scheduling, networking, and people, and rehearse failover until RTO and RPO are measured numbers instead of assumptions.
difficulty: advanced
topic: single-point-of-failure
catalogTracks: [backend-system-design]
tags: [scenario, redundancy, failover, availability, high-availability, quorum, rto, rpo]
objectives:
  - Walk the request path and name every component that can end the service
  - Separate instance, zone, region, provider, control-plane, and human failure domains
  - Add redundancy at the layer where it actually removes the failure
  - Choose active-active, active-passive, or quorum with the consistency cost in view
  - Rehearse failover and publish measured RTO and RPO instead of targets
---

## Overview

Voyage, a travel booking platform at `book.example.com`, ran its whole stack in `eu-west-1`: six Express pods on EKS, a single-AZ RDS PostgreSQL primary, a single-node RabbitMQ for confirmation emails, and one NAT gateway for outbound traffic. Peak load was 22,000 requests per second.

On 12 March at 03:14 UTC an availability-zone networking event degraded `eu-west-1b` for 34 minutes. Every one of the six API pods had been scheduled into `eu-west-1b`, because the Deployment had no topology spread constraint and the scheduler simply packed them where capacity was free. The RDS primary was in the same zone with no standby, so recovery meant waiting for AWS rather than failing over. The only NAT gateway was also there, so pods in the surviving zones could not reach the payment provider even after the database returned.

The Application Load Balancer was multi-AZ and did exactly what it was configured to do: it kept routing traffic to targets that were failing health checks, then to the newly created pods that could not reach anything. 1.4 million users saw a 5xx, 38,000 bookings failed, and about €240k of revenue was lost. The stated recovery objective was 15 minutes; the real recovery took 41. Nineteen of those minutes were spent finding the one engineer who held the production database credentials, because that knowledge was a point of failure too.

Retrospective theme: the platform had redundancy in the layer that was *easy* to buy (a managed load balancer) and none in the layers that actually failed — scheduling, database, egress, and people.

## What redundancy does — and what it does not do

Redundancy removes a failure mode only when the copies do not share the thing that failed. Two replicas in one zone are one replica for a zone failure.

| Redundancy gives you | Why it matters |
| --- | --- |
| A surviving copy for each failure domain | Instance, zone, and region failures each need their own answer |
| Automatic failover where the platform supports it | A multi-AZ database fails over in about a minute, not an hour |
| Blast-radius limits | One bad zone costs capacity, not the service |
| Planned maintenance without downtime | Rolling upgrades and patching need somewhere to move traffic |
| A tested recovery path | A drill turns a runbook into a measured RTO |
| Spread scheduling | A scheduler that can place pods in three zones will not pack them into one |
| Capacity headroom | Losing a third of capacity must not saturate the rest |
| Independent egress and DNS | Surviving a zone means being able to reach the outside world from the survivors |
| Documented human access | Break-glass credentials held by more than one person |
| A reason to measure RTO and RPO | Targets without measurements are wishes |

| It does not do by itself | Use instead |
| --- | --- |
| Survive the loss of a shared dependency | Remove the shared dependency, or make it regional |
| Prevent a bad deploy from taking every copy down | Canary releases, progressive rollout, and instant rollback |
| Protect against correlated failure | Independence review: different zones, providers, versions, and configs |
| Give consistency across replicas | Synchronous replication, quorum writes, or single-writer routing |
| Fix data corruption replicated to every copy | Backups, PITR, and tested restores |
| Make failover fast | Health-check tuning, connection retry, and DNS TTL discipline |
| Remove single-person knowledge | Runbooks, on-call rotation, and credential escrow |
| Protect against quota and account limits | Provider account structure and quota alarms |
| Scale for you | Capacity planning with N+1 per zone |
| Replace observability | Redundancy loss must be an alert, not a surprise |

> [!INFO]
> Redundancy has a cost dimension that nobody puts in the diagram: cross-AZ traffic, duplicated capacity, and failover headroom. Pay for it where a failure ends the service, not everywhere. A three-zone deployment of the stateless API and a multi-AZ database is usually worth it; three independent DNS providers for an internal admin tool is not.

## Symptom

- A routine infrastructure failure — one zone, one node, one managed-service event — becomes a customer-visible outage.
- Restarting or failing over one component restores everything, which means everything depended on that component.
- The standby exists on paper but has never served traffic, and its first real failover takes far longer than the target.
- Capacity after losing one instance or zone is insufficient, so the survivors saturate and cascade.
- Health checks pass while users see errors, or the failover path depends on a component in the failed domain.
- A single person, credential, or manual step appears in every recovery path.

## Diagnose first

Walk the request path and ask "what happens if this fails right now?" for each hop. Mark anything with one instance and no tested recovery path.

| Component | Question | Voyage's answer |
| --- | --- | --- |
| DNS | Who serves records, and what is the TTL? | One provider, 300 s TTL, no health-checked failover |
| Load balancer | Multi-AZ? | Yes, and it survived |
| API pods | Spread across zones? | No: all six in `eu-west-1b` |
| Database | Multi-AZ with automated failover? | No: single-AZ primary |
| Cache | Replica or cluster, and what happens on loss? | Single node, cold-start thundering herd |
| Queue | Replicated broker with durable queues? | Single RabbitMQ node, non-durable queue |
| Object storage | Regional and replicated? | Yes, managed |
| Egress | One NAT gateway per zone? | One NAT gateway, in the failed zone |
| Secrets and credentials | Who can retrieve them at 03:00? | One engineer with a laptop |
| Deploy pipeline | Can it run from another region or account? | No, self-hosted runner in the same zone |
| Backups | Offsite, encrypted, restore-tested? | Nightly, never restored |

```mermaid title="Failure domain map for one request"
flowchart TD
  DNS[DNS provider] --> LB[Load balancer multi-AZ]
  LB --> ZoneA[Zone A capacity]
  LB --> ZoneB[Zone B capacity]
  ZoneA --> App[API pods]
  ZoneB --> App
  App --> Primary[(PostgreSQL primary)]
  Primary --> Standby[(Standby or replica)]
  App --> Cache[(Redis)]
  App --> Queue[Queue broker]
  App --> NAT[NAT gateway for egress]
  Operator[On-call engineer] --> Secret[Production credentials]
  Secret --> Primary
```

Three findings came straight out of that table: the pods and the database shared a zone, egress shared the same zone, and the recovery path required a person.

## How it works

Failure domains nest. The right redundancy at one level does nothing for the level above it.

| Domain | Typical failure | Redundancy that actually helps |
| --- | --- | --- |
| Process | Crash, OOM, deadlock | Multiple replicas behind a ready-checked load balancer |
| Instance or node | Hardware, kernel, disk | Anti-affinity and multiple nodes |
| Zone | Networking, power, managed-service event | Zone spread, multi-AZ database, per-zone NAT |
| Region | Regional outage, provider control plane | Multi-region active-active or warm standby |
| Provider | Account-level outage, quota, billing lock | Second provider for DNS, email, or payments |
| Control plane | Kubernetes or cloud API unavailable | Static infrastructure, pre-pulled images, local caches |
| Data | Corruption, deletion, ransomware | Backups, PITR, immutable copies, restore drills |
| People | One person knows the recovery | Runbooks, rotation, credential escrow |
| Dependency | One vendor ends the path | Contract review, a documented degraded mode |

Failover is a sequence, and every step in it can be the real bottleneck: detection, decision, promotion, reconnection, and traffic.

```mermaid title="Zone failure, database promotion, and reconnection"
sequenceDiagram
  participant U as Users
  participant LB as Load balancer
  participant B as Zone B pods
  participant P as Primary in Zone A
  participant S as Standby in Zone C
  U->>LB: 22000 requests per second
  LB->>B: route to surviving zone
  P--xLB: primary unreachable
  S-->>S: promote to primary
  B->>S: reconnect after DNS and endpoint update
  B-->>U: serve from reduced capacity
```

The ordering matters: the database must be promotable without a human, the application must retry connections with backoff, and the load balancer must remove the dead zone's targets before the survivors saturate.

> [!WARNING]
> A standby that is not automatically promoted is not redundancy, it is a second copy of the problem. Multi-AZ means a managed failover with a documented mechanism and time, an endpoint the application does not have to discover manually, and a client that reconnects. If the runbook says "promote the replica and update the connection string", the real RTO includes the time to find the person who has the password.

## Fix: topology, data tier, and drills

Redundancy at the scheduling layer, at the database layer, and a drill to prove both. The tabs show the topology that failed, the one that replaced it, and the two data tiers that had to change.

```yaml tab="Single AZ" group="topology" groupTitle="Topology changes that remove the zone SPOF"
# The Deployment that put all six pods in one zone.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 6
  template:
    spec:
      containers:
        - name: api
          image: registry.example.com/voyage/api:2.14.3
          readinessProbe:
            httpGet: { path: /health/ready, port: 3000 }
            periodSeconds: 5
          # No spread, no disruption budget, no grace period. The scheduler
          # packed every pod into whichever zone had free capacity.
```

```yaml tab="Spread across zones" group="topology"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 6
  minReadySeconds: 10
  template:
    spec:
      terminationGracePeriodSeconds: 45
      topologySpreadConstraints:
        # Hard spread on zone: the scheduler must balance 2/2/2 across three zones.
        - maxSkew: 1
          topologyKey: topology.kubernetes.io/zone
          whenUnsatisfiable: DoNotSchedule
          labelSelector:
            matchLabels:
              app: api
        # Soft spread on node so one node loss cannot take two pods.
        - maxSkew: 1
          topologyKey: kubernetes.io/hostname
          whenUnsatisfiable: ScheduleAnyway
          labelSelector:
            matchLabels:
              app: api
      containers:
        - name: api
          image: registry.example.com/voyage/api:2.14.3
          readinessProbe:
            httpGet: { path: /health/ready, port: 3000 }
            periodSeconds: 5
            failureThreshold: 2
          # Liveness must not fail because a dependency is slow.
          livenessProbe:
            httpGet: { path: /health/live, port: 3000 }
            periodSeconds: 10
            timeoutSeconds: 2
            failureThreshold: 6
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: api
spec:
  minAvailable: "75%"
  selector:
    matchLabels:
      app: api
```

```conf tab="PostgreSQL" group="topology"
# Primary: wait for at least one synchronous standby before acknowledging a commit.
synchronous_commit = on
synchronous_standby_names = 'ANY 1 (pg_standby_a, pg_standby_b)'
wal_level = replica
max_wal_senders = 10
wal_keep_size = 2GB

# Standby: streaming replication. Promotion must not need a human typing an
# address, so the managed failover endpoint stays stable.
primary_conninfo = 'host=pg-primary.internal port=5432 user=replicator application_name=pg_standby_a'
hot_standby = on
hot_standby_feedback = on
```

```js tab="MongoDB" group="topology"
// Three members across three zones. Priorities make failover deterministic,
// and the majority write concern is what makes an acknowledged write durable.
rs.initiate({
  _id: "rs0",
  members: [
    { _id: 0, host: "mongo-a.internal:27017", priority: 2 },
    { _id: 1, host: "mongo-b.internal:27017", priority: 1 },
    { _id: 2, host: "mongo-c.internal:27017", priority: 1 },
  ],
});

// The application must ask for majority acknowledgement, or the failover can
// lose a write that the client already considered successful.
db.orders.insertOne(
  { orderId: "o_123", status: "paid" },
  { writeConcern: { w: "majority", j: true, wtimeout: 5000 } }
);
```

The scheduling change is the one that mattered most. `DoNotSchedule` makes the scheduler refuse an unbalanced placement instead of silently packing pods, which means a zone loss costs a third of capacity rather than all of it.

## Rehearse the failover

A drill is the only evidence that the redundancy exists. Run these during business hours, with the incident channel open, and record the time from first action to full recovery.

```bash tab="Kubernetes" group="drill" groupTitle="Proving redundancy with a drill"
# Where are the pods actually running?
kubectl get pods -l app=api -o wide --sort-by=.spec.nodeName

# Evict everything from one node and watch: does the spread constraint hold,
# does the PDB block the drain, does readiness gate the new pods?
kubectl drain node-b --ignore-daemonsets --delete-emptydir-data
kubectl get pods -l app=api -o wide -w

# Simulate losing an availability zone by scaling one zone's node group to zero
# in a staging cluster, then measure error rate and recovery time.
kubectl rollout status deployment/api --timeout=10m
```

```sql tab="PostgreSQL" group="drill"
-- Is this node a primary or a standby?
SELECT pg_is_in_recovery();

-- How far behind is each standby, and which one is synchronous?
SELECT application_name, state, sync_state, replay_lag
  FROM pg_stat_replication;

-- Promote a standby during a drill. On a managed service, use the provider's
-- failover action instead so the endpoint and DNS stay stable.
SELECT pg_promote(wait => true, wait_seconds => 30);
```

```js tab="MongoDB" group="drill"
// Current member roles, health, and replication lag.
rs.status().members.map((m) => ({
  name: m.name,
  state: m.stateStr,
  lagSeconds: m.optimeDate ? (Date.now() - m.optimeDate) / 1000 : null,
}));

// Force an election during a drill and confirm the driver reconnects without
// surfacing an error to the caller.
rs.stepDown(60);

// After the election, a majority write must still succeed.
db.orders.insertOne(
  { orderId: "drill_1", status: "paid" },
  { writeConcern: { w: "majority", j: true, wtimeout: 5000 } }
);
```

Record four numbers per drill: detection time, decision time, promotion time, and reconnection time. Their sum is the real RTO, and it is usually two to five times the target until it is practised.

## Failover models

| Model | Behavior | Recovery | Cost |
| --- | --- | --- | --- |
| Active-passive | Standby takes over | Seconds to minutes | Lower runtime cost |
| Active-active | Both serve traffic | Near zero for node loss | Data consistency complexity |
| Quorum | Majority must agree | No split-brain | Odd number of nodes |
| Warm standby region | Scaled-down copy, promoted on disaster | Minutes to an hour | Infrastructure plus data replication |
| Pilot light | Data replicated, compute created on demand | Tens of minutes | Cheapest regional option, slowest recovery |

Quorum deserves its own rule: an even number of voters cannot resolve a partition, and a two-node cluster has no majority after losing either member. Use three or five voters, and place them so that losing one zone still leaves a majority.

## RTO, RPO, and what actually gets measured

| Component | Target RTO | Measured before | Measured after | RPO |
| --- | --- | --- | --- | --- |
| API pods | 1 min | 41 min, all pods in one zone | 40 s, one zone drained | 0 |
| PostgreSQL | 2 min | Manual recovery, 41 min | 70 s automated failover | 0 with synchronous standby |
| RabbitMQ | 5 min | 34 min, non-durable queue | 90 s with a replicated queue | 0 for durable queues |
| Egress | 0 | 34 min, single NAT gateway | 0, one NAT per zone | n/a |
| DNS | 5 min | Manual console edit | 60 s TTL with health checks | n/a |

RPO is the harder conversation. The email queue lost four minutes of confirmations because the queue was not durable and the broker had one node. Nobody had decided that was acceptable; it was simply never written down.

## Prevention

- Remove single-person knowledge with runbooks that a second engineer has executed in staging.
- Automate failover and health checks; a manual promotion step is an RTO multiplier.
- Spread instances across zones and providers where the failure domain demands it.
- Give every zone its own egress, DNS resolution path, and capacity headroom.
- Alert on redundancy loss — one of three zones empty, one replica lagging, standby down — not only on outages.
- Review every new architecture for SPOFs, including the ones introduced by a vendor choice.
- Keep break-glass credentials in escrow with rotation, and test retrieval during a drill.
- Re-run the drill after every significant topology or provider change.

## Production notes

- **Health checks decide everything.** A readiness check that fails on a slow dependency removes healthy pods and turns a degradation into an outage. Separate liveness from readiness, and keep dependency state out of liveness.
- **Clients must reconnect.** After a database promotion the old connections are dead. Use a pool with retry and backoff, jittered across pods, or the reconnection storm becomes the second incident.
- **DNS is a cache.** A 300-second TTL is a five-minute RTO floor for DNS-based failover. Lower it only where the failover needs it, and remember resolvers may ignore it.
- **Capacity must be N+1 per zone.** Six pods across three zones means each zone runs two; losing one zone leaves four handling full traffic. Verify that four is enough before you need it.
- **Warm the cache after failover.** A cold cache plus full traffic is a database stampede; keep the cache replicated and pre-warm the hot keys.
- **Static stability.** Prefer designs where losing a zone needs no control-plane action: pre-provisioned capacity, stable endpoints, and no runtime dependency on the cloud API.

## Bottlenecks

- **Correlated placement.** The scheduler, not the hardware, is the most common SPOF in Kubernetes; unscheduled spread means one zone holds everything.
- **Shared egress.** A per-zone NAT gateway is boring until the zone with the only gateway fails.
- **Failover detection time.** Health-check interval, failure threshold, and DNS TTL set a floor on RTO that no amount of extra replicas will beat.
- **Reconnection storms.** Every client reconnecting at once after a promotion saturates the new primary's connection limit.
- **Capacity headroom.** Losing a third of capacity with no margin saturates the survivors, and saturation looks like a second outage.
- **Replication lag.** Async replicas can lose recent writes on promotion; the gap is the RPO.
- **Control-plane dependency.** Autoscaling, DNS updates, and secret retrieval that require a healthy cloud API fail exactly when you need them.
- **Manual steps.** Every human step adds minutes and variance to recovery.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Redundancy | Survives component failure | Cost and complexity |
| Active-active | Fast failover | Consistency challenges |
| Active-passive | Simpler data model | Failover gap |
| Multi-region | Survives region loss | Latency and data residency |
| Synchronous replication | Near-zero RPO | Commit latency and availability if a standby is slow |
| Asynchronous replication | Fast commits | Data loss window on promotion |
| Hard zone spread | Guaranteed balance | Pods can stay pending when a zone is full |
| Soft spread | Always schedulable | No guarantee; the original bug |
| Managed multi-AZ | Fast, automatic failover | Cost, less control, vendor behaviour |
| Frequent drills | Measured RTO | Engineer time and risk during the drill |

## Common mistakes

- Buying redundancy at the load balancer and assuming the application tier is protected.
- Running replicas in the same zone and calling it high availability.
- Leaving `topologySpreadConstraints` out because the cluster "usually" spreads pods.
- Sharing one NAT gateway or one egress IP across zones.
- Trusting a standby that has never been promoted in a drill.
- Setting a liveness probe that depends on a slow downstream service.
- Using async replication for money and discovering the RPO during an incident.
- Keeping the only copy of a credential with one person.
- Letting the deploy pipeline, DNS, or secret store live inside the failure domain it must recover from.
- Alerting only on customer-visible outages, never on redundancy loss.
- Rehearsing failover in an environment that shares the production database endpoint.

## Metrics to watch

- Availability SLI per zone and per region, plus the error rate during failover windows.
- Pod and node distribution across zones, continuously — alert when a zone is empty.
- Database failover events, promotion duration, and `pg_stat_replication` lag or replica set lag.
- Connection errors and pool exhaustion during and after a promotion.
- Measured RTO and RPO per component, from the last drill, against the target.
- Capacity headroom per zone: what utilization would be if one zone disappeared.
- Health-check failure rate and the false-positive rate that causes needless evictions.
- DNS TTL and record propagation time for every failover-relevant name.
- Age of the last backup restore test and the last successful drill.
- Redundancy inventory: standby count, replica count, and NAT gateways per zone.

## Key takeaways

- Map failure domains before buying hardware: instance, zone, region, provider, control plane, data, and people.
- Redundancy only helps when the copies do not share the failed thing; placement is part of the design.
- Lose a third of capacity, not all of it: hard zone spread and N+1 per zone.
- Give every zone its own egress, DNS path, and capacity; a shared NAT is a shared fate.
- Failover is a sequence of detection, decision, promotion, reconnection, and traffic — measure each step.
- Synchronous replication buys a near-zero RPO with commit latency and availability risk; choose it deliberately.
- A standby that has never been promoted is an assumption, and a runbook nobody has run is documentation.
- Alert on redundancy loss, and publish measured RTO and RPO after every drill.

## Next

Read [Too many database connections](/topics/too-many-db-connections) for a common connection-layer failure, then [Production issues](/topics/production-issues) for the incident response that turns a drill into a habit.
