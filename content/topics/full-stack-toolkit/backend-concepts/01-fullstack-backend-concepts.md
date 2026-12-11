---
title: Full-stack backend concepts
summary: Client-server flow, HTTP and REST, SQL versus NoSQL, auth, caching, concurrency, queues, background jobs, logging, testing, deployment, and security.
difficulty: intermediate
catalogTracks: [full-stack-toolkit, backend-system-design]
tags: [fullstack, backend, http, rest, caching, queues, devops, security]
objectives:
  - Trace a request through a full-stack application
  - Choose data storage and caching for a feature
  - Add background jobs for slow work
  - Ship with logging, tests, and deployment basics
---

## Overview

A full-stack developer needs enough backend depth to design a feature end to end: request, validation, persistence, caching, background work, errors, and deployment. This lesson is the working map.

## Request flow

```mermaid title="Full-stack request flow"
flowchart LR
  Browser[Browser] --> CDN[CDN or static host]
  Browser --> API[API server]
  API --> Auth[Auth and validation]
  Auth --> DB[(Database)]
  Auth --> Cache[(Redis)]
  Auth --> Queue[Job queue]
  Queue --> Worker[Worker]
  Worker --> Email[Email or provider]
  API --> Logs[Logs and metrics]
```

## HTTP and REST

A request has a method, path, headers, and optional body. A response has a status, headers, and body. REST models resources and uses methods semantically: `GET` reads, `POST` creates, `PUT` replaces, `PATCH` updates, `DELETE` removes.

```http title="Create an order"
POST /api/orders
Content-Type: application/json
Authorization: Bearer <token>

{ "items": [{ "sku": "keyboard", "quantity": 1 }] }

HTTP/1.1 201 Created
Location: /api/orders/o_123
{ "id": "o_123", "status": "pending", "totalMinor": 12900 }
```

Validate input at the boundary, authorize the resource, and return consistent error shapes. Never trust client-supplied prices or ownership ids.

## Data: SQL and NoSQL

Use relational databases when you need joins, constraints, transactions, and reporting. Use document or key-value stores when the access pattern is a simple key lookup or a bounded document.

```ts title="api/orders.repository.ts"
export async function createOrder(db: Pool, input: NewOrder) {
  return withTransaction(db, async (client) => {
    const order = await client.query(
      `INSERT INTO orders (user_id, total_minor, status)
       VALUES ($1, $2, 'pending')
       RETURNING id, status, total_minor`,
      [input.userId, input.totalMinor]
    );
    await client.query(
      `INSERT INTO order_items (order_id, sku, quantity, unit_price_minor)
       SELECT $1, * FROM UNNEST($2::text[], $3::int[], $4::bigint[])`,
      [order.rows[0].id, ...input.columns]
    );
    return order.rows[0];
  });
}
```

## Auth and authorization

- Authenticate at the edge or middleware; authorize per resource.
- Hash passwords with bcrypt or Argon2; never store plaintext.
- Use short-lived access tokens and rotate refresh tokens.
- Check ownership for every read and write, not only for mutations.
- Apply role-based or attribute-based policy in one place.

## Caching and Redis

Cache read-heavy data with an explicit TTL and invalidation path. Redis is also useful for rate limits, sessions, locks, and queues.

```ts title="api/products.service.ts"
export async function getProduct(id: string) {
  const key = `product:${id}`;
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached);

  const product = await db.query("SELECT * FROM products WHERE id = $1", [id]);
  if (!product.rows[0]) return null;

  await redis.set(key, JSON.stringify(product.rows[0]), { EX: 60 });
  return product.rows[0];
}
```

## Concurrency, queues, and background jobs

Node handles many I/O-bound requests on one thread, but CPU work blocks everyone. Move CPU-heavy tasks to worker threads or a separate service. Move slow side effects (email, PDFs, exports, webhooks) to a queue.

```ts title="jobs/email.job.ts"
export async function enqueueWelcomeEmail(userId: string) {
  await queue.add(
    "welcome-email",
    { userId },
    { jobId: `welcome:${userId}`, attempts: 5, backoff: { type: "exponential", delay: 1000 } }
  );
}
```

A deterministic `jobId` plus an idempotent handler prevents duplicate sends when a job is retried.

## Errors, logging, and testing

- Return structured errors with a code, message, and request id.
- Log JSON with level, timestamp, route, and trace id; never log secrets.
- Test units, integration paths, and critical API contracts.
- Use a real database in integration tests and a disposable container where possible.

## Deployment and security

- Build once, deploy the same artifact to every environment.
- Keep secrets in a secret manager, not in Git.
- Enforce HTTPS, secure cookies, CSRF protection, and rate limits.
- Run migrations before the app version that needs them.
- Monitor error rate, latency, saturation, and queue depth.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Monolith | Simple transactions | Coupled deployment |
| Separate services | Independent scaling | Network complexity |
| Redis cache | Fast reads | Staleness and invalidation |
| Queue | Reliable slow work | Eventual processing |
| Server sessions | Easy revocation | Shared session store |
| JWT | Stateless checks | Revocation complexity |

## Common mistakes

- Trusting the client for price, role, or ownership.
- Doing slow work inside the request handler.
- Caching without invalidation.
- Logging tokens or personal data.
- Deploying without a rollback plan.

## Key takeaways

- Trace the full request path before choosing tools.
- Validate and authorize at the boundary.
- Cache reads, queue slow writes, and keep handlers fast.
- Logs, tests, and a deployment plan are part of the feature.

## Next

Read [React essentials](/topics/react-essentials) for the frontend half of the stack.
