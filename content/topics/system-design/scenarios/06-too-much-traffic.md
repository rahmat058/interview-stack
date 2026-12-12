---
title: Too much traffic
summary: Distribute traffic with a load balancer instead of DNS round-robin, match the algorithm to request variance, gate traffic on real readiness, and drain nodes so a spike or a deploy does not become an outage.
difficulty: intermediate
topic: too-much-traffic
catalogTracks: [backend-system-design]
tags: [scenario, load-balancer, health-checks, traffic, l4, l7, nginx, connection-draining, autoscaling]
objectives:
  - Choose between L4 and L7 load balancing for a concrete traffic shape
  - Pick a distribution algorithm that matches request duration variance
  - Configure readiness, liveness, and connection draining so deploys do not drop requests
  - Recognize connection-level skew, hot nodes, and retry amplification
---

## Overview

`api.shop.example.com` is the checkout API for a mid-size marketplace: three Node.js nodes on 8 vCPU each, PostgreSQL behind them, and a client that keeps one HTTP/1.1 keepalive connection per session. At 09:58 on the first day of a seasonal sale, the edge reported 1.4k requests per second. By 10:00 it was 9.2k, a 6.5x ramp in under 90 seconds. The mix was 68% product reads, 22% cart writes, and 10% checkout. Reads cost about 24 ms at p50, checkout cost about 900 ms at p99.

The load balancer was healthy and the request distribution was still roughly even per connection. It was wildly uneven per request. A corporate proxy on one egress IP had opened four long-lived connections, and each of those carried hundreds of requests per second. Two of them landed on `api-node-c`. Node C hit 100% CPU at 10:03, its event loop lag crossed two seconds, and the TCP-only health check kept reporting it alive because the process was still accepting sockets. Clients saw p99 at 8.5 s and 6% 5xx for eleven minutes. An hour later a rolling deploy repeated the lesson: nodes were removed as soon as the replacement was up, with no drain, and 4,700 requests failed with 502 in one minute.

Nothing here was a code bug. The bug was the shape of the distribution: a connection-level balancer, a health check that could not see saturation, and a removal procedure with no draining. Adding two more nodes without fixing those three things just moves the failure to a larger number.

## Symptom

- One node is saturated while siblings sit near idle, and the imbalance lasts far longer than a single request.
- p99 latency is acceptable per node but terrible per client, because a client is pinned to the loaded node by its own connection.
- Every node is busy during the peak while the balancer reports every target healthy.
- 5xx clusters in short bursts that line up with deploys, autoscaling events, or node restarts.
- Client retries make the peak taller after the first errors appear.

DNS round-robin adds symptoms of its own: a fixed share of traffic keeps hitting an instance that was removed minutes ago, a failed instance keeps receiving its share until caches expire, and there is no single place where health or draining can be expressed.

## Diagnose first

Measure per node, not per fleet. A fleet average hides exactly the failure this lesson is about.

```mermaid title="Connection-level skew during the sale"
flowchart TD
  Mobile[Mobile clients] --> LB[L4 network load balancer]
  Proxy[Corporate proxy on one egress IP] --> LB
  LB -->|two long-lived connections carrying most requests| C[api node C at CPU ceiling]
  LB -->|several connections carrying little traffic| A[api node A near idle]
  LB -->|several connections carrying little traffic| B[api node B near idle]
  A --> PG[(PostgreSQL primary)]
  B --> PG
  C --> PG
  Probe[TCP probe on port 3000] -.->|always passes| A
  Probe -.->|always passes| B
  Probe -.->|passes while the event loop is stalled| C
```

Collect these before changing configuration:

- Requests per second per node, and the ratio between the busiest and quietest node.
- CPU, event loop lag, and p99 latency per node, sampled at the same interval as the traffic graph.
- Connection counts per node with `ss -s`, to see whether request volume or connection volume is skewed.
- Balancer targets, weights, algorithm, and health-check interval and thresholds.
- Upstream connect time and new TCP connections per second; a high handshake rate means the balancer is not reusing connections.
- The 5xx timeline joined against deploy and scaling events.
- Request-duration distribution per route, because a fleet tuned for 24 ms reads behaves differently under 900 ms checkouts.

The decisive number is usually the simplest one: busiest-node load divided by quietest-node load. A ratio above roughly 1.3 on a fleet that claims to be load balanced means the algorithm, the connection model, or the traffic itself is not what the diagram says.

## What a load balancer does — and what it does not do

A load balancer is a traffic distribution and health-gating device. It decides which instance receives a unit of work, and when an instance stops receiving work.

| A load balancer does | Why it belongs there |
| --- | --- |
| Distribute connections at L4 or requests at L7 | One stable entry point in front of a changing fleet |
| Terminate TLS and hold keepalive to clients and upstreams | Handshakes happen once, not per request |
| Health-gate targets with active and passive checks | Traffic skips instances that cannot serve it |
| Drain in-flight requests before removal | Deploys and scale-in stop dropping connections |
| Route coarsely by host, path, header, or weight | Canaries, blue-green, A/B splits |
| Retry idempotent requests on another instance | Absorbs single-node failures |
| Bound connections and queue depth per target | Backpressure before the application melts |
| Emit per-target request, error, and latency metrics | The first place skew becomes visible |

| A load balancer does not do by itself | Use instead |
| --- | --- |
| Speed up a slow endpoint | Fix the handler, the query, or the payload |
| Make uneven request costs even | Fewer expensive requests, caching, or least-connections instead of round-robin |
| Enforce per-user or per-tenant quotas | Application rate limiting with a shared store |
| Autoscale the fleet | A metrics pipeline plus an autoscaler |
| Keep session state consistent across nodes | A shared store such as Redis, or stateless tokens |
| Guarantee read-your-writes on the database | Application routing to the primary |
| Absorb a volumetric attack | A scrubbing service or CDN in front |
| Fix DNS caching by clients and resolvers | Short TTLs and a balancer that survives address changes |
| Provide exactly-once retries | Idempotency keys in the application |

> [!INFO]
> A load balancer balances the unit it can see. An L4 balancer sees TCP connections, so a client that reuses one connection for 300 requests is one unit. An L7 balancer sees HTTP requests, so the same client is 300 units. That single difference explains most "the load balancer is broken" incidents involving keepalive, HTTP/2 multiplexing, WebSockets, or gRPC streaming.

## How it works

### L4 versus L7

An L4 balancer forwards TCP or UDP packets. It learns nothing about HTTP, so it cannot retry one failed request, route on a path, or drain at request granularity — but it is cheap and works for any protocol. An L7 balancer terminates the HTTP connection, parses each request, and can route, retry, buffer, and rewrite per request. L7 costs CPU per byte and needs a correct HTTP model: timeouts, keepalive, body limits, and forwarded headers.

The sale incident was an L4 balancer in front of keepalive clients. The fix was not "more nodes"; it was moving request-level decisions to L7 while keeping L4 for cheap TCP distribution in front of it.

### Distribution algorithms

| Algorithm | Unit of distribution | Use when |
| --- | --- | --- |
| Round robin | Even requests or connections per target | Every request costs about the same |
| Weighted round robin | Proportional to weight | Mixed instance sizes or a canary |
| Least connections | Fewest active connections | Request durations vary widely |
| Least response time | Fastest target by measured latency | You have trustworthy per-target latency |
| IP hash | Deterministic by client IP | Sticky sessions with no shared store |
| Consistent hash on a key | Deterministic by cookie, header, or path | Cache locality for a tenant or a user |
| Random two choices | Pick the less loaded of two random targets | Large fleets; cheap and near-optimal |

Least connections is the practical default for an API with variable database latency: a 900 ms checkout holds its slot, so the next request goes elsewhere. It does not help when one long-lived connection carries hundreds of requests — that is why the L7 layer matters in this incident.

### Health checks

Health checks are a contract about traffic eligibility, not a liveness indicator for a dashboard.

- **Liveness** answers "should this process be restarted?" It should fail only for a wedged process, never for a dependency outage.
- **Readiness** answers "should this process receive traffic right now?" It must fail while the process is warming, migrating, or unable to reach the database it needs.

Active checks poll a URI on a schedule. Passive checks observe real proxied requests — that is what `max_fails` and `fail_timeout` do in open-source Nginx. Both are needed: active checks catch an instance receiving no traffic, passive checks catch an instance failing only the expensive route.

Tuning that has bitten real fleets:

- An interval and timeout shorter than the application's own p99 produce false failures under load, removing healthy capacity exactly when it is needed.
- A `failureThreshold` of 1 turns one garbage-collection pause into a removal.
- A readiness endpoint that returns 200 without touching the database sends traffic to an instance that will fail every query.
- A readiness endpoint that fails on a *degradable* dependency removes the whole fleet at once.

### Draining and removal

Removing a node is a three-step operation: stop advertising it, let in-flight work finish, then terminate. Skipping the middle step produces the deploy-shaped 502 bursts. The balancer deregistration delay must be shorter than the orchestrator's `terminationGracePeriodSeconds`, or the process dies while the balancer still believes it is draining.

```mermaid title="Removing one node without dropping requests"
sequenceDiagram
  participant Ops as Deploy pipeline
  participant LB as L7 balancer
  participant N as api node B
  participant DB as PostgreSQL
  Ops->>N: Fail readiness on purpose
  LB->>LB: Health check marks the target unhealthy
  LB->>N: No new requests are routed
  N-->>N: In-flight requests finish
  LB-->>Ops: Deregistration delay elapses
  Ops->>N: Send SIGTERM
  N->>DB: Close the pool after the last query
```

## Fix

Replace per-connection luck with per-request distribution, then gate traffic on readiness and drain before removal. The tabs show the same intent at three layers: what not to rely on, a concrete Nginx configuration, and the Kubernetes equivalent.

```text tab="Naive" group="balance" groupTitle="Distributing requests across three API nodes"
; Zone file for api.shop.example.com
api.shop.example.com.  60  IN  A  10.0.1.11
api.shop.example.com.  60  IN  A  10.0.1.12
api.shop.example.com.  60  IN  A  10.0.1.13

; The resolver round-robins the three addresses.
; No health awareness: a dead node keeps its share until the TTL expires.
; No weights: an 8 vCPU node and a 2 vCPU node get the same share.
; No draining: removing an address drops every open connection to it.
```

```nginx tab="L7 balancer" group="balance"
upstream api_upstream {
  zone api_upstream 64k;
  least_conn;

  server app-1.internal:3000 max_fails=3 fail_timeout=10s;
  server app-2.internal:3000 max_fails=3 fail_timeout=10s;
  server app-3.internal:3000 max_fails=3 fail_timeout=10s;

  # Warm TCP connections to the app processes. Without this the balancer
  # opens a new connection per request and burns ephemeral ports.
  keepalive 64;
}

server {
  listen 443 ssl;
  http2 on;
  server_name api.shop.example.com;

  location /api/ {
    proxy_pass http://api_upstream;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host              $host;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    proxy_connect_timeout 3s;
    proxy_read_timeout    30s;

    # Retry only what is safe to retry. The statuses are listed explicitly
    # so a POST is never replayed onto another node.
    proxy_next_upstream error timeout http_502 http_503;
    proxy_next_upstream_tries 2;

    proxy_buffering on;
  }
}
```

```yaml tab="Kubernetes" group="balance"
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector:
    app: api
  ports:
    - name: http
      port: 80
      targetPort: 3000
  # Distribute per request, not per connection.
  sessionAffinity: None
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: api
  annotations:
    nginx.ingress.kubernetes.io/load-balance: "least_conn"
    nginx.ingress.kubernetes.io/upstream-keepalive-connections: "64"
    nginx.ingress.kubernetes.io/proxy-connect-timeout: "5"
    nginx.ingress.kubernetes.io/proxy-read-timeout: "30"
    nginx.ingress.kubernetes.io/proxy-next-upstream: "error timeout http_502 http_503"
    nginx.ingress.kubernetes.io/proxy-next-upstream-tries: "2"
spec:
  rules:
    - host: api.shop.example.com
      http:
        paths:
          - path: /api
            pathType: Prefix
            backend:
              service:
                name: api
                port:
                  number: 80
```

Readiness and liveness must ask different questions. The readiness handler checks only the dependencies a request cannot be served without, and the liveness handler checks the process.

```ts tab="Express" group="health" groupTitle="Readiness versus liveness endpoints"
import { Router } from "express";

const router = Router();

// Liveness: can the process answer at all?
// A database outage must not restart every pod.
router.get("/health/live", (_req, res) => res.json({ ok: true }));

// Readiness: should this process receive traffic right now?
router.get("/health/ready", async (_req, res) => {
  const [dbOk, redisOk] = await Promise.all([
    db.query("SELECT 1").then(() => true).catch(() => false),
    redis.ping().then((reply) => reply === "PONG").catch(() => false),
  ]);

  if (!dbOk || !redisOk) {
    return res.status(503).json({ ok: false, dbOk, redisOk });
  }

  return res.json({ ok: true });
});

export default router;
```

```ts tab="NestJS" group="health"
import { Controller, Get, Res } from "@nestjs/common";
import type { Response } from "express";
import { Pool } from "pg";
import Redis from "ioredis";

@Controller("health")
export class HealthController {
  constructor(
    private readonly pool: Pool,
    private readonly redis: Redis
  ) {}

  @Get("live")
  live() {
    return { ok: true };
  }

  @Get("ready")
  async ready(@Res({ passthrough: true }) res: Response) {
    const [dbOk, redisOk] = await Promise.all([
      this.pool.query("SELECT 1").then(() => true).catch(() => false),
      this.redis.ping().then((reply) => reply === "PONG").catch(() => false),
    ]);

    // 503 while a required dependency is down, so the balancer stops routing here.
    if (!dbOk || !redisOk) {
      res.status(503);
      return { ok: false, dbOk, redisOk };
    }

    return { ok: true };
  }
}
```

```yaml tab="Probe config" group="health"
readinessProbe:
  httpGet:
    path: /health/ready
    port: 3000
  periodSeconds: 5
  timeoutSeconds: 2
  failureThreshold: 2
  successThreshold: 1
livenessProbe:
  httpGet:
    path: /health/live
    port: 3000
  periodSeconds: 10
  timeoutSeconds: 2
  # Tolerate a couple of long pauses before restarting the process.
  failureThreshold: 6
lifecycle:
  preStop:
    exec:
      # Give the balancer time to stop routing here.
      command: ["sleep", "15"]
# Must be longer than preStop plus the slowest request.
terminationGracePeriodSeconds: 45
```

Three numbers have to agree, or draining silently fails: the balancer deregistration delay, the `preStop` sleep, and `terminationGracePeriodSeconds`. If the delay is 30 s, `preStop` is 5 s, and the grace period is 20 s, the process is killed while requests are still being routed to it.

> [!WARNING]
> Making readiness depend on every downstream hides outages as capacity loss. If a shared Redis instance blips and every pod reports unready, the balancer removes the entire fleet and the site goes down for a dependency that was degradable. Check only the dependencies without which a request cannot be served.

## Production notes

- Terminate TLS at the balancer but keep host and forwarded headers intact; the application needs `X-Forwarded-Proto` to set secure cookies and `X-Forwarded-For` plus an explicit trust setting to see the real client IP.
- Keep upstream keepalive on. A balancer that opens a new TCP connection per request shows a large `upstream_connect_time` share and burns ephemeral ports at a few thousand requests per second.
- Retry only idempotent requests. A retry count of 2 already gives three attempts per client request; add a retrying client and one bad node becomes a 9x amplification.
- Set `proxy_read_timeout` just above the slowest legitimate handler. A 60 s default holds a slot for a minute instead of failing over in 30 s.
- Prefer least-connections for mixed-duration APIs. Checkout at p99 900 ms and reads at 24 ms have different costs; round-robin ignores that entirely.
- Add capacity with a weight change or a canary weight, not by rewriting DNS. Weighted traffic lets you watch one node at 5% before it takes a third.
- Cross-zone traffic is billed and adds latency. Prefer zone-aware balancing unless the fleet is too small to survive losing a zone.
- Keep a documented manual drain procedure. Autoscaling during an incident is exactly when the drain path gets exercised for the first time.
- Load-test through the balancer with the production client connection model. A keepalive client and a connection-per-request client produce completely different distributions.

## Bottlenecks

- **Balancer throughput and TLS CPU.** At high request rates the balancer itself becomes the ceiling: handshakes, symmetric crypto, and per-request parsing all cost CPU. Terminate TLS once, reuse sessions, and scale the balancer.
- **Ephemeral port exhaustion.** Per-request upstream connections exhaust the 16-bit source-port space against one target. It appears as intermittent connection errors and rising `TIME_WAIT`.
- **Per-node connection limits.** Nginx `worker_connections`, or a balancer's max connections per target, drops requests silently once reached.
- **Uneven request cost.** The fleet is evenly loaded by count and unevenly loaded by CPU, because checkout costs 40x a product read.
- **Long-lived connections.** WebSockets, SSE, gRPC streams, and HTTP/2 multiplexing concentrate on one target and defeat count-based balancing.
- **Health-check storms.** Hundreds of pods with 1 s probes and 1 s timeouts add real load and flap under saturation.
- **A shared downstream.** Three nodes behind one balancer are still three nodes behind one primary database. Distribution does not add database capacity.
- **Retry amplification.** Balancer retries, client retries, and sidecar retries multiply. A 6x spike with three retry layers is a 54x spike at the database.

## Prevention

- Load-test through the balancer, with the production client connection model, to 2x the expected peak.
- Alert on per-node utilization skew, not only the fleet average.
- Alert on in-flight request spikes, and on 5xx bursts joined to deploy events.
- Cap retries at every layer and give clients a retry budget instead of an unbounded loop.
- Keep request durations bounded with server-side timeouts, so a slow node cannot hold slots indefinitely.
- Rehearse removing one node at peak, and rehearse a balancer failover, before you need either.
- Autoscale on the metric that saturates first — in-flight requests or latency, not CPU alone.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| L7 load balancer | Per-request routing, retries, draining, header policy | CPU per request, more configuration surface |
| L4 load balancer | Very high throughput, protocol agnostic | No per-request decisions, connection-level skew |
| Least connections | Handles variable request durations | More state, no benefit for uniform requests |
| Sticky sessions | Simple stateful application | Uneven load, session loss on failure |
| Aggressive health checks | Fast detection of a bad node | False positives under load, capacity loss |
| Aggressive draining | No dropped requests during deploys | Slower deploys and scale-in |
| Conservative retries | No amplification | Single-node blips become visible errors |
| More nodes | More concurrency and headroom | More health checks, more DB connections, more cost |

## Common mistakes

- Treating DNS round-robin as a load balancer, then discovering that removal, health, and draining have no home.
- Balancing TCP connections with a keepalive client and assuming requests are evenly distributed.
- A TCP or "port is open" health check in front of an application that is failing every query.
- A readiness check that pings the database but not the connection pool, so a saturated pool still reports ready.
- Removing an instance the moment its replacement is up, producing a deploy-shaped 502 burst.
- Mismatched deregistration delay, `preStop` sleep, and `terminationGracePeriodSeconds`.
- Round-robin in front of a fleet where one route costs 40x another.
- Enabling retries on non-idempotent requests and duplicating orders on a failover.
- Scaling the API fleet while the primary database is the real bottleneck.
- Load-testing a single node directly and calling that number the fleet capacity.
- Forgetting upstream keepalive, then debugging intermittent connection resets during the next peak.
- Adding sticky sessions to avoid designing for shared state.

## Metrics to watch

- Requests per second per target, and the busiest-to-quietest ratio.
- p50, p95, and p99 latency per target, not only fleet-wide.
- CPU, memory, and event loop lag per target, sampled at the same interval as traffic.
- Healthy versus total targets, plus health-check failures and flap counts.
- New upstream connections per second and `upstream_connect_time`.
- 5xx, 499, and 429 rates by target and route, joined to deploy markers.
- In-flight requests per target and time spent queued before the upstream is contacted.
- Retry count and retry success rate per layer.
- Deregistration-to-termination time during deploys, and 5xx during the deploy window.
- Balancer TLS handshakes per second and session reuse ratio.

## Key takeaways

- Traffic has to be distributed by a load balancer that understands the unit you care about; for HTTP APIs that unit is the request, not the TCP connection.
- Match the algorithm to variance: least connections for mixed durations, weighted targets for mixed sizes, consistent hashing only for cache locality.
- Health checks are a traffic contract. Liveness restarts a wedged process; readiness removes a process that cannot serve.
- Draining is three settings that must agree, and it is the difference between a boring deploy and a 502 burst.
- A load balancer distributes load; it does not make a slow endpoint fast, add database capacity, or replace application-level quotas.
- Retry layers multiply. Decide once where retries live and cap the total.

## Next

Read [Too many requests](/topics/too-many-requests) to protect the origin from abuse and retry storms, then [Growing traffic](/topics/growing-traffic) for the capacity plan behind these numbers. For the edge configuration in depth, continue with [Nginx in production](/topics/nginx-in-production).
