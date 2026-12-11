---
title: Too much traffic
summary: Put a load balancer in front of the application, choose the right algorithm, and use health checks and draining to avoid outages.
difficulty: intermediate
topic: too-much-traffic
catalogTracks: [backend-system-design]
tags: [scenario, load-balancer, health-checks, traffic, l4, l7]
objectives:
  - Choose between L4 and L7 load balancing
  - Pick a distribution algorithm for the workload
  - Configure health checks and connection draining
  - Avoid sticky-session and hot-node failure modes
---

## Overview

When traffic exceeds one node, a load balancer distributes requests across many. The goal is not only throughput but even utilization, fast failure detection, and safe deploys.

## Symptom

One node is saturated while others are idle, or all nodes are saturated during peak. Direct DNS round-robin sends traffic to unhealthy instances. Deploys drop connections because nodes are removed abruptly.

## Diagnose first

```mermaid title="Load-balanced path"
flowchart TD
  Client[Clients] --> DNS[DNS]
  DNS --> LB[Load balancer]
  LB --> A[App node A]
  LB --> B[App node B]
  LB --> C[App node C]
  A --> DB[(Database)]
  B --> DB
  C --> DB
  LB --> HC[Health checks]
```

## Fix

- Use an L7 load balancer for HTTP routing, TLS termination, and path-based rules.
- Use an L4 load balancer when you need raw TCP/UDP throughput.
- Choose round robin for uniform requests, least connections for variable durations, and consistent hashing only when cache locality matters.
- Add readiness and liveness checks.
- Drain connections before removing a node.

```yaml title="ingress/load-balancer.yaml"
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: api
  annotations:
    nginx.ingress.kubernetes.io/load-balance: "least_conn"
    nginx.ingress.kubernetes.io/proxy-connect-timeout: "5"
    nginx.ingress.kubernetes.io/proxy-read-timeout: "30"
spec:
  rules:
    - host: api.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: api
                port:
                  number: 80
```

## Health checks and draining

```ts title="express/health.ts"
router.get("/health/live", (_req, res) => res.json({ ok: true }));

router.get("/health/ready", async (_req, res) => {
  const dbOk = await db.query("SELECT 1").then(() => true).catch(() => false);
  const redisOk = await redis.ping().then(() => true).catch(() => false);
  if (!dbOk || !redisOk) return res.status(503).json({ ok: false, dbOk, redisOk });
  res.json({ ok: true });
});
```

During deploy, mark the node unready, wait for in-flight requests to finish, then terminate. Without draining, every rolling deploy produces a burst of 502s.

## Prevention

- Load-test through the balancer, not directly against a node.
- Alert on per-node utilization skew.
- Cap retries at the client to avoid retry amplification.
- Keep request durations bounded.
- Test failover by removing a node during peak.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| L7 balancer | Smart routing and TLS | More processing |
| L4 balancer | High throughput | Less HTTP awareness |
| Least connections | Handles slow requests | More state |
| Sticky sessions | Simple state | Uneven load and failover |
| Aggressive health checks | Fast detection | False positives under load |

## Key takeaways

- Distribute traffic with a load balancer, not DNS round-robin.
- Match the algorithm to request variance.
- Health checks must reflect dependency health.
- Drain connections before removing nodes.

## Next

Read [Too many requests](/topics/too-many-requests) to protect the origin from abuse.
