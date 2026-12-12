---
title: Users far away
summary: How 220 ms of round-trip time becomes a four-second page — separating network latency from server latency, caching at the edge, adding regional tiers, and choosing a data placement strategy before copying data across borders.
difficulty: advanced
topic: users-far-away
catalogTracks: [backend-system-design]
tags: [scenario, multi-region, latency, cdn, replication, data-residency, caching]
objectives:
  - Separate network latency from application latency with real measurements
  - Use CDN and regional deployments for static and dynamic content
  - Choose a multi-region data strategy that matches the write pattern
  - Handle data residency, read-your-writes, and regional failover
  - Budget latency with round-trip math instead of intuition
---

## Overview

The scenario is `shop.example.com` opening its APAC storefront. All infrastructure — CDN origin, API, PostgreSQL primary, Redis — lives in `us-east-1` in Virginia. Traffic from Singapore and Jakarta grew from 2 percent to 18 percent of sessions in one quarter after a regional launch.

The numbers told two different stories. Server-side spans for the product page showed a p50 of 38 ms and a p99 of 210 ms: the application was healthy. Real-user monitoring told the truth users felt: p75 largest-contentful-paint was 4.1 seconds in Singapore against 1.2 seconds in Virginia. Every request from Singapore paid roughly 220 ms of round-trip time, and the page made fourteen API calls, six of them strictly sequential. 220 ms × 6 = 1.32 s of pure waiting before a single byte of JSON had been parsed. On top of that, the HTML shell had `Cache-Control: no-store` from an old security sweep, so the CDN hit ratio was 11 percent and every visit re-established TLS to Virginia — another two round trips.

Nothing was broken. The distance was the bug, and the architecture had quietly converted a fixed per-request penalty into a multiplication.

> [!INFO]
> Round-trip time is physics plus routing, and it does not improve with a faster server. Fibre travels at roughly two-thirds the speed of light, so Singapore to Virginia is at least 75 ms one way in ideal conditions and 200–250 ms measured, because real paths are longer and congestion adds queueing. Any design that needs N sequential round trips has a latency floor of N times RTT, no matter how much CPU you buy.

## Symptom

| Observation | What it tells you |
| --- | --- |
| One region is slow, another is fine, same code and same data | The difference is path length, not deployment quality |
| Server span duration is tens of milliseconds but TTFB is hundreds | Time is spent before and after the server, in transport |
| TTFB improves when a warm connection is reused | TLS and TCP setup dominate cold requests |
| CDN hit ratio is very low for HTML | Cache headers or cache keys prevent edge caching |
| Slowdown scales with the number of API calls, not payload size | A request waterfall times the round trips |
| Latency is worse on mobile networks in the same region | Extra RTTs and slow start hurt high-latency links more |

The distinguishing test is cheap: if the server-side latency distribution is the same in both regions but client-side latency differs by roughly a multiple of RTT, the problem is distance and connection setup. If server spans are also slow, fix the application first — a regional deploy would just make a slow app slow in more places.

## Diagnose

Measure the client path and the server path separately, from the user's geography.

```bash
# Time each phase of a cold connection from a Singapore probe.
curl -w 'dns=%{time_namelookup} connect=%{time_connect} tls=%{time_appconnect} \
ttfb=%{time_starttransfer} total=%{time_total}\n' \
  -o /dev/null -s https://api.shop.example.com/api/products/42

# Warm connection, same URL: the difference is handshake cost.
curl -w 'reuse ttfb=%{time_starttransfer} total=%{time_total}\n' \
  -o /dev/null -s https://api.shop.example.com/api/products/42 \
  https://api.shop.example.com/api/products/43

# Where does geo-routing actually send this resolver?
dig +short api.shop.example.com
```

```mermaid title="Regional request path"
flowchart TD
  User[User in ap-southeast] --> Edge[CDN anycast edge]
  Edge -->|cache hit| User
  Edge -->|cache miss| GLB[Global load balancer]
  GLB --> App[Regional app tier ap-southeast]
  App --> Cache[(Regional Redis cache)]
  App --> Replica[(Regional read replica)]
  Replica -->|async replication| Primary[(us-east primary)]
  App -->|writes and read-your-writes| Primary
  Primary -->|region pinned tenant data| Home[(Home region store)]
```

Three measurements decide the fix:

1. **Compare RUM TTFB with the server span.** A 40 ms span inside a 700 ms TTFB means the network owns the budget.
2. **Count the waterfall.** In the browser performance timeline, count sequential requests on the critical path. Each one adds at least one RTT.
3. **Check the cache contract.** `curl -I` the HTML and the API. A `no-store` on the shell, a missing `Vary`, or a cache key that includes a random query parameter explains a low hit ratio instantly.

Then compute the budget you are fighting:

| Component | Round trips | Cost at 220 ms RTT |
| --- | --- | --- |
| DNS resolution | 1 (cached after) | 0–220 ms |
| TCP handshake | 1 | 220 ms |
| TLS 1.3 handshake | 1 | 220 ms |
| Request and first byte | 1 | 220 ms |
| Six sequential API calls | 6 | 1,320 ms |
| Total before rendering content | about 9 | about 2 seconds |

That table is the entire incident. Two fixes remove most of it: terminate TLS and serve the shell at an edge near the user, and stop making six serial calls.

## What an edge tier does — and what it does not do

A CDN plus a regional app tier is the standard answer, and it solves a specific half of the problem.

| An edge tier does | Why it helps far-away users |
| --- | --- |
| Terminates TLS at the nearest point of presence | Handshake cost drops to single-digit milliseconds |
| Caches static assets and cacheable HTML | Requests never cross an ocean |
| Serves over HTTP/2 or HTTP/3 with multiplexing | One connection carries many requests without head-of-line blocking |
| Compresses and converts formats at the edge | Fewer bytes over a long fat pipe |
| Collapses concurrent requests for the same object | A cold key gets one origin fetch, not a thousand |
| Applies WAF, bot rules, and coarse rate limits | Abuse is absorbed near the source |
| Routes to the nearest healthy origin | Regional failover without a DNS change |

| An edge tier does not do by itself | Use instead |
| --- | --- |
| Make an uncacheable API response local | A regional app tier close to regional data |
| Replicate your database | Read replicas, or a multi-primary design |
| Fix a request waterfall in the client | Batching, parallel fetching, server-side aggregation |
| Resolve write conflicts between regions | A partitioned write model, or conflict resolution you actually designed |
| Satisfy data residency rules | Region-pinned storage and routing |
| Give read-your-writes across regions | Sticky routing or primary reads after a write |
| Remove the cost of a cold cache after deploy | Cache warming, versioned URLs, and sane TTLs |
| Replace measurement | Real-user monitoring by region and country |

## How it works

Geographic routing happens in two layers. DNS-based steering returns an address in the nearest region, with a TTL that bounds how fast a change propagates; an anycast or global-accelerator layer routes packets over a provider's backbone instead of the public internet and can fail over in seconds because the address does not change. DNS failover is measured in minutes because resolvers and clients cache; anycast failover is measured in seconds but depends on health checking at the edge.

Connection setup is where most of the fixed cost lives. A cold HTTPS request costs one round trip for TCP, one for TLS 1.3, then one for the request itself. Session resumption removes the full handshake, and 0-RTT resumption removes even that for repeat visitors, at the cost of replay risk for non-idempotent requests. On a 220 ms path, that is the difference between 660 ms and 220 ms before the server does any work. HTTP/2 multiplexing then lets one connection carry many concurrent requests, so parallelism stops costing new handshakes — but it does not help a *sequential* waterfall, which is client-side design.

Data is the hard half. A regional read replica makes reads local, but replication is asynchronous: the replica is behind by however long the network and apply loop take, typically 100–500 ms cross-region and occasionally minutes under load. Reads that must see the user's own write have to go to the primary, or the client must be pinned to the primary for a short window after a write. Writes that must be local lead to either geo-partitioning — every tenant has a home region and only writes there — or a multi-primary design with an explicit conflict policy. Last-write-wins is a policy, and it silently discards data when two regions edit the same record concurrently.

## Fix

```yaml title="deploy/regions.yaml" tab="Deploy regions" group="geo-config" groupTitle="Region-aware configuration"
regions:
  - name: us-east
    primary: true
    acceptsWrites: true
  - name: eu-west
    primary: false
    acceptsWrites: false
  - name: ap-southeast
    primary: false
    acceptsWrites: false
```

```ts title="config/region.ts" tab="Region clients" group="geo-config"
export const region = process.env.REGION ?? "us-east";

// Reads stay local. Writes and read-your-writes paths go to the primary region.
export const readReplicaUrl =
  region === "eu-west"
    ? process.env.DB_EU_URL
    : region === "ap-southeast"
      ? process.env.DB_AP_URL
      : process.env.DB_US_URL;

export const primaryWriterUrl = process.env.DB_US_URL;

// Where a tenant's write must land, for residency and conflict avoidance.
export const homeRegionFor = (tenant: { homeRegion: string }) => tenant.homeRegion;
```

```ts title="routes/shell.ts" tab="Naive" group="geo-cache" groupTitle="Caching the shell at the edge"
import express from "express";

const app = express();

// Everyone gets the same HTML, but this header makes every visit an ocean crossing.
app.get("/", (_request, response) => {
  response.set("Cache-Control", "no-store");
  response.send(renderShell());
});
```

```ts title="routes/shell.ts" tab="Fixed" group="geo-cache"
import express from "express";

const app = express();

// The shell is identical for every anonymous visitor: let the edge keep it.
// stale-while-revalidate hides origin latency from the next visitor after expiry.
app.get("/", (_request, response) => {
  response.set("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  response.set("Vary", "Accept-Encoding");
  response.send(renderShell());
});

// Personalized responses must never enter a shared cache.
app.get("/api/me", authenticate, (_request, response) => {
  response.set("Cache-Control", "private, no-store");
  response.json({ user: response.locals.user });
});
```

```ts title="middleware/home-region.ts" tab="Express" group="geo-writes" groupTitle="Sending writes to the home region"
import type { NextFunction, Request, Response } from "express";

const REGION_ENDPOINTS: Record<string, string> = {
  "us-east": "https://api-us-east.shop.example.com",
  "eu-west": "https://api-eu-west.shop.example.com",
  "ap-southeast": "https://api-ap.shop.example.com",
};

// Writes belong to the tenant's home region. 307 keeps the method and body,
// so the client is not silently turned into a GET.
export function routeWritesToHomeRegion(
  request: Request,
  response: Response,
  next: NextFunction
) {
  const homeRegion = request.user?.homeRegion ?? "us-east";
  if (request.method === "GET" || homeRegion === region) return next();

  const target = REGION_ENDPOINTS[homeRegion];
  if (!target) return response.status(503).json({ error: "region_unavailable" });

  return response.redirect(307, `${target}${request.originalUrl}`);
}
```

```ts title="guards/home-region.guard.ts" tab="NestJS" group="geo-writes"
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";

@Injectable()
export class HomeRegionGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const homeRegion: string = request.user?.homeRegion ?? "us-east";

    // Reads may be served from any regional replica.
    if (request.method === "GET") return true;

    // A write in the wrong region would create a cross-region conflict.
    if (homeRegion !== region) {
      throw new ServiceUnavailableException(
        `writes for this tenant are served from ${homeRegion}`
      );
    }

    return true;
  }
}
```

The other half of the fix is architectural, not a header: collapse the waterfall. Aggregate the product page server-side into one response, fetch independent calls in parallel, and move non-critical work behind the first paint. Six serial calls at 220 ms is a design choice; one call at 220 ms plus a streamed HTML response is a different product experience.

## Data strategies

| Strategy | Reads | Writes | Best for |
| --- | --- | --- | --- |
| Single primary, regional replicas | Local | Primary region | Most apps, including this one |
| Active-active per region | Local | Local with conflict resolution | Truly global writes |
| Geo-partitioned data | Local | Local to the data's region | Data residency and tenant isolation |
| Cache-only regional tier | Local cache | Primary | Read-heavy global apps with modest write rates |
| Global table with consensus | Local reads, quorum writes | Quorum across regions | Small, critical configuration data |

For `shop.example.com` the chosen shape is single primary plus regional replicas plus regional Redis, with carts partitioned by tenant home region. Orders always write to the primary, because an order is a financial record and last-write-wins on money is not a policy anyone should accept.

## Data residency

Some data must stay in a region. Partition by tenant or user region, store the partition marker with the tenant record, and route by it. Do not copy personal data across regions without a legal basis, and do not discover the requirement during an audit: the routing rule, the storage location, and the retention period belong in the data model.

Practically: a `tenant.home_region` column drives both routing and storage placement; backups inherit the region; logs and traces need a residency decision too, because they carry user identifiers as well.

> [!WARNING]
> Geo DNS without health checks is worse than no geo DNS. If the nearest region is unhealthy and DNS still returns it, every user in that geography fails fast instead of falling back. Pair latency-based routing with health checks that fail the region out of rotation, and keep the TTL low enough that removal propagates in a minute or two — not an hour.

## Production notes

- **Deploy regions in the same pipeline, in the same order, with the same artifacts.** Configuration drift between regions is the most common cause of "it only breaks in Europe".
- **Purge and warm the CDN on release.** A deploy that changes asset hashes empties the edge cache; the first visitors then pay full origin latency. Purge explicitly and prewarm the shell.
- **Keep read-your-writes explicit.** After a write, either read from the primary for a short window or route that session to the home region. Do not rely on a replica that lags 300 ms.
- **Bound write forwarding.** Redirecting writes cross-region doubles the latency and adds a failure mode; measure the forwarded-write rate and keep it near zero for normal traffic.
- **Rehearse regional failover.** Remove a region from rotation deliberately, watch error rates and latency, and confirm that the remaining regions have capacity for the extra load. Capacity that exists only in aggregate is not failover capacity.
- **Watch the cost.** Cross-region replication, egress, and duplicated per-region infrastructure are real money; a regional cache is often cheaper than a regional database.
- **Keep clocks and tracing aligned.** Comparing a span in Singapore with a log line in Virginia without a shared trace id and synchronized clocks is guesswork.

## Bottlenecks

- **Round-trip time floor.** Nothing fixes physics; every sequential hop costs a full RTT.
- **Connection setup.** Cold TLS plus TCP is two RTTs; on a long path that dominates short requests.
- **Request waterfalls.** Sequential API calls multiply latency; the frontend is often the real bottleneck.
- **Cross-region replication lag.** Async replicas serve stale reads, and the lag grows exactly when the primary is busy.
- **Cross-region write forwarding.** A write that travels 220 ms each way is slower than a local queue and a batch.
- **Cold edge cache.** Deploys, short TTLs, and cache keys that vary per user remove the benefit entirely.
- **DNS propagation and resolver caching.** Failover is only as fast as the TTL and the resolvers honouring it.
- **Per-region capacity imbalance.** Traffic shifts follow the sun; a region sized for its average fails at its peak.
- **Egress and quota limits.** Cross-region traffic is metered and throttled by providers.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Multi-region app tier | Lower latency and regional resilience | More infrastructure and more config surface |
| Single primary | Simple consistency and one write path | Higher latency far away; a long recovery path |
| Active-active writes | Local write latency | Conflict resolution, or data loss by policy |
| Geo-partitioned data | Residency compliance, local writes | Routing complexity and cross-tenant queries |
| Cache-only regional tier | Cheap latency win | Staleness and invalidation |
| Regional read replicas | Local reads | Stale reads and a second connection budget |
| Edge HTML caching | Removes the ocean from the critical path | Personalization has to move to the client or an API |
| Write forwarding | Single writer, simple invariants | Extra RTT on every write |

## Common mistakes

- Measuring only server-side latency and concluding the backend is fine.
- Adding a CDN while sending `no-store` on the HTML and every API response.
- Forgetting `Vary` on the cache key, then serving compressed bytes to a client that cannot decode them.
- Assuming a read replica is up to date because it is in the same cloud.
- Adding regions before deciding where the data lives.
- Copying personal data across regions without a legal basis, or without a retention rule.
- Geo-routing by DNS with no health check, so a broken region stays in rotation.
- Leaving a multi-minute DNS TTL and expecting instant failover.
- Serialising independent API calls in the client and blaming the network.
- Sizing each region for its average traffic when traffic follows the sun.
- Deploying regions at different times and debugging the version skew at 03:00.
- Treating active-active writes as a checkbox rather than a conflict-resolution design.

## Metrics to watch

- **Real-user TTFB and LCP by region and country**, which is the only direct measure of what users experience.
- **Server span duration versus client TTFB** for the same route; the gap is transport and edge.
- **CDN hit ratio and origin fetch count** for HTML, JS, CSS, and images, per region.
- **Edge TLS handshake time and session resumption rate**, plus 0-RTT acceptance.
- **Cross-region replication lag** in seconds and bytes, with a page-level alert on sustained lag.
- **Forwarded-write rate and latency**, the signal that residency or routing rules are firing more than expected.
- **Error and saturation by region**, because the slow region is usually the first to fail.
- **Failover duration**, measured in a drill, not estimated in a design document.
- **DNS answer time and routing distribution**, to confirm users land where you think.

## Prevention

- Budget latency in round trips during design review: list every sequential hop on the critical path and multiply by the worst region's RTT.
- Measure continuously from synthetic probes in each target geography, and reconcile with RUM.
- Treat cache headers as part of the API contract, reviewed alongside authentication.
- Decide data placement — and write it down per dataset — before adding the second region.
- Load-test each region independently at its own peak, plus one region's worth of failover traffic.
- Keep a runbook for removing a region, and rehearse it twice a year.

## Key takeaways

- Latency far from home is dominated by round trips, not by server work; measure the two separately.
- TLS and TCP setup are a fixed multiple of RTT, so terminating at the edge is the cheapest large win.
- Caching only helps when the response is cacheable; `no-store` turns a CDN into an expensive proxy.
- Sequential API calls multiply network latency. Collapse the waterfall before adding regions.
- Regional replicas make reads local and stale; write routing makes writes correct and slow. Choose deliberately per dataset.
- Data placement and residency are design decisions, not deployment details.
- DNS failover is minutes, anycast failover is seconds, and neither replaces a rehearsed incident runbook.

## Next

Read [Data loss risk](/topics/data-loss-risk) for durability across regions, then [Slow APIs](/topics/slow-apis) for the waterfall inside a single region.
