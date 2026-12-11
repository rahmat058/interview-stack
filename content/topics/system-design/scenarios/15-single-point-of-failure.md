---
title: Single point of failure
summary: Find the component whose failure takes everything down, add redundancy, and rehearse failover instead of assuming it works.
difficulty: advanced
topic: single-point-of-failure
catalogTracks: [backend-system-design]
tags: [scenario, redundancy, failover, availability, high-availability, quorum]
objectives:
  - Map every component that can end the service
  - Add redundancy at the right layer
  - Choose active-active or active-passive failover
  - Test failover and measure recovery time
---

## Overview

A single point of failure (SPOF) is any component whose failure makes the system unavailable. Common examples: one database primary, one load balancer, one DNS provider, one availability zone, one queue broker, one person who knows the deploy process.

## Symptom

A routine failure becomes an outage. Restarting one service restores everything. There is no standby, or the standby has never been tested.

## Diagnose first

```mermaid title="Failure domain map"
flowchart TD
  DNS[DNS provider] --> LB[Load balancer]
  LB --> App[App tier]
  App --> DB[(Primary database)]
  App --> Cache[(Redis)]
  App --> Queue[Queue]
  DB --> Backup[Backup or standby]
  LB --> LB2[Second load balancer]
  DB --> Replica[(Replica)]
```

Walk the request path and ask "what happens if this fails right now?" Mark any component with a single instance and no recovery path.

## Fix

- **App tier** — multiple stateless instances across zones.
- **Database** — primary plus synchronous replica, automated failover, tested promotion.
- **Cache** — cluster or replica with a fallback path.
- **Queue** — replicated broker or managed service.
- **Load balancer** — managed multi-AZ or redundant instances.
- **DNS** — multiple providers or health-checked records.
- **Backups** — offsite, encrypted, and restorable.

```yaml title="deploy/topology.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 6
  template:
    spec:
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: topology.kubernetes.io/zone
          whenUnsatisfiable: ScheduleAnyway
          labelSelector:
            matchLabels:
              app: api
```

## Failover models

| Model | Behavior | Recovery | Cost |
| --- | --- | --- | --- |
| Active-passive | Standby takes over | Seconds to minutes | Lower runtime cost |
| Active-active | Both serve traffic | Near zero for node loss | Data consistency complexity |
| Quorum | Majority must agree | No split-brain | Odd number of nodes |

## Test it

- Kill a node during peak traffic.
- Promote a replica and verify connections recover.
- Restore a backup into a clean environment.
- Exercise DNS failover.
- Measure RTO and RPO and compare with the target.

## Prevention

- Remove single-person knowledge with runbooks.
- Automate failover and health checks.
- Spread instances across zones and providers where needed.
- Alert on redundancy loss, not only on outages.
- Review every new architecture for SPOFs.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Redundancy | Survives component failure | Cost and complexity |
| Active-active | Fast failover | Consistency challenges |
| Active-passive | Simpler data model | Failover gap |
| Multi-region | Survives region loss | Latency and data residency |

## Key takeaways

- Map failure domains before adding hardware.
- Redundancy without tested failover is not reliability.
- Prefer stateless tiers and replicated state.
- Measure RTO and RPO after every drill.

## Next

Read [Too many database connections](/topics/too-many-db-connections) for a common connection-layer failure.
