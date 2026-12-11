---
title: Users far away
summary: Deploy closer to users, route requests by geography, and decide where data lives before copying it across regions.
difficulty: advanced
topic: users-far-away
catalogTracks: [backend-system-design]
tags: [scenario, multi-region, latency, cdn, replication, data-residency]
objectives:
  - Separate network latency from application latency
  - Use CDN and regional deployments for static and dynamic content
  - Choose a multi-region data strategy
  - Handle data residency and failover
---

## Overview

A user five thousand kilometers from the origin pays a round-trip penalty on every request. TLS, TCP, and multiple API calls multiply that penalty. Deploying closer to users reduces latency, but data placement becomes the hard problem.

## Symptom

Users in one region report slow loads while another region is fast. Server-side spans are short, but client time is high. TTFB is dominated by network round trips.

## Diagnose first

```mermaid title="Multi-region request path"
flowchart TD
  User[User] --> DNS[Geo DNS]
  DNS --> RegionA[Nearest region]
  RegionA --> AppA[App tier]
  AppA --> Primary[(Primary region DB)]
  AppA --> Replica[(Regional replica)]
  User --> CDN[CDN for static assets]
```

Measure client-side timing by region. If server time is low and TTFB is high, the distance is the problem. If server time is high, fix the application first.

## Fix

- Serve static assets from a CDN.
- Deploy application nodes in multiple regions.
- Route users to the nearest healthy region with geo DNS or a global load balancer.
- Cache read-mostly data regionally.
- Keep writes in a primary region or use a conflict-aware multi-primary design.

```yaml title="deploy/regions.yaml"
regions:
  - name: us-east
    primary: true
  - name: eu-west
    primary: false
  - name: ap-southeast
    primary: false
```

```ts title="config/region.ts"
export const region = process.env.REGION ?? "us-east";
export const readReplicaUrl =
  region === "eu-west" ? process.env.DB_EU_URL : process.env.DB_US_URL;
```

## Data strategies

| Strategy | Reads | Writes | Best for |
| --- | --- | --- | --- |
| Single primary, regional replicas | Local | Primary region | Most apps |
| Active-active per region | Local | Local with conflict resolution | Truly global writes |
| Geo-partitioned data | Local | Local to the data's region | Data residency |
| Cache-only regional tier | Local cache | Primary | Read-heavy global apps |

## Data residency

Some data must stay in a region. Partition by tenant or user region and route requests accordingly. Do not copy personal data across regions without a legal basis.

## Prevention

- Measure latency by region continuously.
- Use CDN for all static assets.
- Keep cross-region writes rare and explicit.
- Test regional failover.
- Document the data residency policy per dataset.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Multi-region | Lower latency and resilience | Cost and consistency |
| Single primary | Simple consistency | Higher latency far away |
| Active-active | Local writes | Conflict resolution |
| Geo-partitioning | Residency compliance | Routing complexity |

## Key takeaways

- Measure network latency separately from application latency.
- Use CDN and regional app tiers.
- Decide data placement before adding regions.
- Rehearse regional failover and residency rules.

## Next

Read [Data loss risk](/topics/data-loss-risk) for durability across regions.
