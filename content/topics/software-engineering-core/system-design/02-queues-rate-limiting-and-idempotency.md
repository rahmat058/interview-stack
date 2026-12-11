---
title: Queues, rate limiting, and idempotency
summary: Message queues, backpressure, rate limiting, API gateways, monolith versus microservices, SQL versus NoSQL, proxies, health checks, bloom filters, and distributed transactions.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [system-design, queues, rate-limiting, idempotency, api-gateway, bloom-filter]
objectives:
  - Use a queue to decouple producers from consumers
  - Apply rate limiting and backpressure at the edge
  - Make retried requests idempotent
  - Recognize when a bloom filter or distributed transaction is appropriate
---

## Overview

Synchronous request paths are simple but fragile: every dependency must be available and fast. Queues move work off the request path, rate limiting protects shared resources, and idempotency makes retries safe.

## Queues and backpressure

A message queue buffers work between a producer and a consumer. Benefits: decoupling, burst absorption, retries, and independent scaling. Costs: eventual processing, duplicate delivery, and operational complexity.

```mermaid title="Async processing with a queue"
flowchart LR
  API[API] --> DB[(Database)]
  API --> Q[Queue]
  Q --> W1[Worker 1]
  Q --> W2[Worker 2]
  W1 --> Provider[External service]
  W2 --> Provider
  Q --> DLQ[Dead-letter queue]
```

Backpressure is what happens when producers outrun consumers. Options: bound the queue, reject with `429`, slow producers, or scale consumers. An unbounded queue is a memory leak with a delay.

## Rate limiting

Rate limiting controls how many requests a key may make in a window. Algorithms: fixed window, sliding window, token bucket, and leaky bucket. Token bucket is a good default because it allows bursts while enforcing an average.

Place limits at the edge (API gateway or CDN) so abusive traffic never reaches application servers. Return `429` with `Retry-After` and limit headers.

## API gateway and proxies

An API gateway centralizes authentication, rate limiting, routing, and request transformation. A forward proxy represents clients; a reverse proxy represents servers. Both can terminate TLS, compress responses, and cache.

Health checks (liveness and readiness) let load balancers remove unhealthy instances. A readiness check should verify dependencies, not just that the process is alive.

## Monolith versus microservices

| Concern | Monolith | Microservices |
| --- | --- | --- |
| Deploy | One unit | Independent services |
| Boundaries | In-process modules | Network contracts |
| Failure | Shared process | Isolated but networked |
| Transactions | Local | Sagas and compensation |
| Team fit | Small to medium | Multiple independent teams |

Start with a modular monolith. Split a service when a boundary has a real ownership, scaling, or release reason.

## SQL versus NoSQL, and indexing

Relational databases are strong for invariants, joins, and reporting. Document and key-value stores are strong for flexible documents, high write volume, and simple key lookups. Choose by access pattern and consistency requirement, not fashion.

Indexes make reads fast and writes slower. Index the columns used by equality, range, and sort predicates. Use `EXPLAIN` to prove the planner uses them.

## Idempotency

A retried request must not create a duplicate effect. Require an idempotency key, store the key with the request hash and response, and replay the stored response on retry.

```ts title="middleware/idempotency.ts"
import type { NextFunction, Request, Response } from "express";
import { createHash } from "node:crypto";

export function idempotency(store: IdempotencyStore) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = req.header("Idempotency-Key");
    if (!key) return next();

    const hash = createHash("sha256").update(JSON.stringify(req.body)).digest("hex");
    const existing = await store.get(key);
    if (existing) {
      if (existing.hash !== hash) {
        return res.status(409).json({ error: "idempotency_key_reused" });
      }
      return res.status(existing.status).json(existing.body);
    }

    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      void store.set(key, { hash, status: res.statusCode, body });
      return originalJson(body);
    };
    next();
  };
}
```

Use a unique constraint on the key so concurrent retries cannot both insert.

## Bloom filters and distributed transactions

- **Bloom filter** — a probabilistic set membership check. It can say "definitely not present" or "maybe present." Use it to avoid expensive lookups, not as the source of truth.
- **Distributed transaction** — a transaction spanning services or databases. Two-phase commit is expensive and brittle; prefer sagas with compensating actions and idempotent steps.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Queue | Decoupling and bursts | Duplicates and eventual processing |
| Edge rate limit | Protects origin | Another dependency |
| API gateway | Central policy | Single point of failure if unmanaged |
| Modular monolith | Simple transactions | Coupled deploys |
| Saga | Works across services | Compensation complexity |
| Bloom filter | Cheap negative checks | False positives |

## Common mistakes

- Adding a queue without a dead-letter path.
- Retrying non-idempotent writes.
- Rate-limiting inside the database.
- Splitting into microservices before defining boundaries.
- Using a bloom filter as authoritative storage.

## Key takeaways

- Queues decouple work but require idempotency and dead-letter handling.
- Rate limit at the edge and return actionable retry headers.
- Idempotency keys plus unique constraints make retries safe.
- Prefer sagas over distributed transactions for cross-service workflows.

## Next

Read [SQL query patterns](/topics/sql-query-patterns) to query the data these systems store.
