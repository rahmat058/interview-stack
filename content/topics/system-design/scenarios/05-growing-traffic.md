---
title: Growing traffic
summary: Make the application stateless, scale horizontally behind a load balancer, and remove shared bottlenecks before adding nodes.
difficulty: intermediate
topic: growing-traffic
catalogTracks: [backend-system-design]
tags: [scenario, scaling, horizontal-scaling, stateless, load-balancer, autoscaling]
objectives:
  - Identify state that prevents horizontal scaling
  - Move sessions and files to shared services
  - Add a load balancer and health checks
  - Scale on the right signal instead of CPU alone
---

## Overview

Growing traffic is a capacity problem. Vertical scaling runs out; horizontal scaling adds nodes. The prerequisite is a stateless application: any node must be able to serve any request. State on local disk, in-memory sessions, and sticky routing all block clean scale-out.

## Symptom

Response times rise as concurrent users grow. CPU or memory on the single application node is saturated. Restarting the node causes logouts or lost uploads. Adding a second node produces inconsistent behavior.

## Diagnose first

```mermaid title="Scale-out readiness"
flowchart TD
  Traffic[More traffic] --> State{Node-local state}
  State -->|sessions| Shared[Move sessions to Redis]
  State -->|files| Object[Move files to object storage]
  State -->|in-memory cache| Redis[Use shared cache]
  State -->|none| LB[Add load balancer]
  LB --> Nodes[Multiple app nodes]
  Nodes --> DB[(Shared database)]
```

## Evidence to collect

- Per-node CPU, memory, and event-loop delay.
- Request distribution across nodes.
- Session storage and file upload paths.
- Database connection count per node.
- Autoscaling group and health-check configuration.

## Fix

1. Move sessions to a shared store.
2. Move uploads to object storage.
3. Make background jobs idempotent and safe to run on multiple nodes.
4. Put nodes behind a load balancer with health checks.
5. Scale on request concurrency, queue depth, or latency rather than CPU alone.

```ts title="express/session.ts"
import session from "express-session";
import RedisStore from "connect-redis";

app.use(
  session({
    store: new RedisStore({ client: redis }),
    secret: process.env.SESSION_SECRET!,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: true, sameSite: "lax" },
  })
);
```

```yaml title="deploy/service.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 4
  template:
    spec:
      containers:
        - name: api
          image: registry.example.com/api:1.2.3
          readinessProbe:
            httpGet:
              path: /health/ready
              port: 3000
```

## Watch the shared bottlenecks

Adding app nodes often moves the bottleneck to the database or a third-party API. Check connection-pool limits, database CPU, and external rate limits before scaling further. A shared bottleneck can make more nodes slower.

## Prevention

- Keep services stateless from day one.
- Load-test at 2× expected peak.
- Use graceful shutdown and connection draining.
- Add idempotency to background jobs.
- Track cost per request as you scale.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Horizontal scaling | Resilient and elastic | Coordination and shared state |
| Vertical scaling | Simple | Hard ceiling and downtime |
| Sticky sessions | Quick migration | Uneven load and failover pain |
| Shared Redis | Stateless nodes | Another dependency |
| Autoscaling | Matches demand | Cold starts and flapping |

## Key takeaways

- Statelessness is the prerequisite for horizontal scaling.
- Move sessions, files, and caches to shared services.
- Add a load balancer with health checks.
- Scale the bottleneck, not just the app tier.

## Next

Read [Too much traffic](/topics/too-much-traffic) for load-balancer specifics.
