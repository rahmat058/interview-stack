---
title: Full-stack backend concepts
summary: Trace one production request end to end — HTTP and REST contracts, boundary validation, a transaction across PostgreSQL or MongoDB, auth, caching, idempotency, queues, structured errors, deployment, and the metrics that prove the handler is not the bottleneck.
difficulty: intermediate
catalogTracks: [full-stack-toolkit, backend-system-design]
tags: [fullstack, backend, http, rest, caching, queues, devops, security, express, nestjs, postgresql, mongodb, idempotency]
objectives:
  - Trace a request through every boundary it crosses in a full-stack application
  - Separate what the HTTP handler owns from what belongs to the edge, the queue, or the database
  - Choose storage and caching for a feature, including its transaction and invalidation story
  - Implement the same endpoint, error contract, and job in Express and NestJS
  - Make slow or repeatable work safe with idempotency, queues, and a deployment plan
---

## Overview

A full-stack developer needs enough backend depth to design a feature end to end: request, validation, persistence, caching, background work, errors, and deployment. This lesson is the working map.

The production scenario is the commerce API at `api.shop.example.com`. On a normal day it serves 200 requests per second; during a flash sale it peaks near 1,800 per second on four Node processes behind an Nginx edge, with PostgreSQL as the source of truth for orders and inventory, MongoDB for product reviews and CMS documents, and Redis for the product cache, sessions, and rate limits. That is a boring stack, and it still produced three real incidents in one quarter:

1. A mobile client retried `POST /api/orders` after its 30-second socket timeout, and the customer was charged twice. The handler was correct; the contract had no idempotency key.
2. A `GET /api/products/:id` route with no cache put 40,000 queries per minute on a replica during a marketing email, and the database connection pool queued for 8 seconds.
3. A PDF export ran inline in the request handler, blocked the event loop for 4 seconds per call, and every other route on that process timed out.

Every section below is one of those three failures answered properly.

## What the backend layer does — and what it does not do

The backend owns the request contract, the invariants, and the durable record. It is not the place for edge policy or long-running work.

| The backend does | Why it belongs there |
| --- | --- |
| Parse and validate untrusted input at the boundary | Only the backend knows the schema and the limits |
| Authenticate the caller and authorize the resource | Ownership and role checks need the data |
| Enforce invariants inside a transaction | The database is the only shared source of truth |
| Own the HTTP contract: status codes, error shape, pagination | Clients depend on one stable contract |
| Coordinate idempotency for retried writes | Retries are a client behaviour, never a client guarantee |
| Cache reads with an explicit invalidation path | The backend knows when data changed |
| Hand slow side effects to a queue | The handler must stay short and predictable |
| Emit structured logs, traces, and business metrics | Only the backend can name the domain event |
| Serve a health signal that reflects real dependencies | Readiness must test the database and the cache |
| Run schema migrations before the code that needs them | Deployment order is an application concern |

| The backend does not do by itself | Use instead |
| --- | --- |
| TLS, compression, buffering, static assets | The edge proxy, as covered in [Nginx in production](/topics/nginx-in-production) |
| Global per-tenant rate limits across replicas | Redis or the application with a shared counter |
| Serve a built SPA fast globally | A CDN or a static host |
| Guarantee exactly-once delivery | Idempotency keys, unique constraints, and an outbox |
| Long-running CPU work inside the request | Worker threads or a separate worker service |
| Durable job scheduling and retries | A queue with persistence and backoff |
| Cross-service transactions | Sagas, compensation, or a single owning service |
| Full-text and relevance search | A search engine or the database's search index |
| A complete observability stack | OpenTelemetry plus a tracing and metrics backend |
| Client-side authorization | The server; the client check is UX only |

> [!INFO]
> "The API validates input" is not the same as "the API is safe". Validation proves the shape; authorization proves the caller may act on that specific row. A handler that validates `{ itemId }` and then updates by `itemId` without checking `userId` is a textbook broken object-level authorization bug, and no schema library will catch it.

## How it works

A single Node process handles many concurrent requests because almost all of its work is I/O: reading a socket, waiting on PostgreSQL, waiting on Redis. The event loop runs one callback at a time, so every handler must be short and every wait must be asynchronous. Follow one order creation through the layers:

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

The same path with the boundaries that matter during an incident:

```mermaid title="Checkout request lifecycle"
sequenceDiagram
  participant C as Client
  participant E as Nginx edge
  participant A as API handler
  participant R as Redis
  participant P as PostgreSQL
  participant Q as Queue
  C->>E: POST api orders with idempotency key
  E->>A: Forward with request id and client IP
  A->>A: Validate body and authorize user
  A->>R: SET NX idempotency key
  alt key already present
    R-->>A: Duplicate request
    A-->>C: Return the stored order
  else new request
    A->>P: BEGIN insert order and items
    P-->>A: Committed order
    A->>Q: Enqueue confirmation job
    A->>R: Store the idempotent result
    A-->>C: 201 with Location header
  end
```

The layers, and the question each one answers:

| Layer | Question it answers | Failure it prevents |
| --- | --- | --- |
| Transport and routing | Is this request for me, and who sent it? | Wrong host, spoofed client IP, oversized body |
| Auth middleware | Who is the caller? | Anonymous access, expired sessions |
| Validation | Is the payload the shape I expect? | Injection, `NaN` totals, missing fields |
| Authorization | May this caller touch this row? | Cross-tenant reads, privilege escalation |
| Service and transaction | What is the new consistent state? | Partial writes, oversold stock |
| Cache | Can this read skip the database? | Database saturation on hot reads |
| Queue | What can happen after the response? | Slow handlers, lost side effects |
| Error boundary | What does the client see? | Leaked stack traces, inconsistent contracts |
| Telemetry | What will I know at 3 a.m.? | Blind debugging during an incident |

> [!WARNING]
> Anything you write inside the request handler competes with the event loop. A `for` loop over 50,000 rows, a synchronous `fs.readFileSync`, or a `bcrypt` round at a high cost factor will stall every other in-flight request on that process, including health checks. Health checks that time out are what turn a slow route into a removed upstream and a full outage.

## HTTP and REST

A request has a method, path, headers, and optional body. A response has a status, headers, and body. REST models resources and uses methods semantically: `GET` reads, `POST` creates, `PUT` replaces, `PATCH` updates, `DELETE` removes.

```http title="Create an order"
POST /api/orders
Content-Type: application/json
Authorization: Bearer <token>
Idempotency-Key: 8f14e45f-ea0a-4f2b-9d3d-6f1c2b7a91aa

{ "items": [{ "sku": "keyboard", "quantity": 1 }] }

HTTP/1.1 201 Created
Location: /api/orders/o_123
{ "id": "o_123", "status": "pending", "totalMinor": 12900 }
```

Validate input at the boundary, authorize the resource, and return consistent error shapes. Never trust client-supplied prices or ownership ids.

| Status | Meaning in this API | When to return it |
| --- | --- | --- |
| `200` | Read succeeded | `GET` that found the row |
| `201` | Resource created | Successful `POST`, always with `Location` |
| `204` | No content | `DELETE` that succeeded |
| `400` | Malformed request | Broken JSON, missing idempotency key |
| `401` | No valid identity | Missing or expired token |
| `403` | Identity lacks permission | Valid token, wrong tenant or role |
| `404` | Not found for this caller | Also use for rows the caller may not see |
| `409` | State conflict | Duplicate SKU, stock already reserved |
| `422` | Well-formed but invalid | Schema validation failures |
| `429` | Rate limited | Edge or application limit, with `Retry-After` |
| `503` | Not ready to serve | Readiness failure, dependency down |

Two contract details repay their cost immediately. First, pagination: cursor-based (`?after=o_123&limit=50`) stays correct while rows are inserted, offset-based drifts and gets slower deep into the table. Second, one error envelope for every failure — `{ code, message, requestId, details? }` — so the frontend writes one error renderer instead of ten. Add a request id at the edge or in the first middleware and echo it in every log line and every error body.

## The same endpoint in both frameworks

The framework changes the ceremony, not the design: validate, authorize, transact, respond, and let one error boundary shape the failure.

```ts tab="Express" group="endpoint" groupTitle="The same order endpoint in Express and NestJS"
import express from "express";
import { z } from "zod";

const NewOrder = z.object({
  items: z
    .array(z.object({ sku: z.string().min(1), quantity: z.number().int().positive() }))
    .min(1),
});

export const orders = express.Router();

orders.post("/orders", async (request, response, next) => {
  try {
    // `request.user` is added by the auth middleware's type augmentation.
    const user = request.user;
    if (!user) {
      return response.status(401).json({ code: "UNAUTHENTICATED", requestId: request.id });
    }

    // Prices and totals are computed here, never accepted from the body.
    const input = NewOrder.parse(request.body);

    const idempotencyKey = request.header("idempotency-key");
    if (!idempotencyKey) {
      return response.status(400).json({ code: "IDEMPOTENCY_KEY_REQUIRED", requestId: request.id });
    }

    const order = await createOrder(pool, {
      userId: user.id,
      items: input.items,
      idempotencyKey,
    });

    return response.status(201).location(`/api/orders/${order.id}`).json(order);
  } catch (error) {
    // Validation and database errors both reach the shared error middleware.
    return next(error);
  }
});
```

```ts tab="NestJS" group="endpoint"
import { Body, Controller, Headers, Post, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { ArrayMinSize, IsArray, IsInt, IsString, Min, ValidateNested } from "class-validator";

class OrderItemDto {
  @IsString() sku!: string;
  @IsInt() @Min(1) quantity!: number;
}

class CreateOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @UseGuards(AuthGuard) // authentication
  create(
    @Body() dto: CreateOrderDto, // validation by the global ValidationPipe
    @Headers("idempotency-key") idempotencyKey: string,
    @CurrentUser() user: AuthenticatedUser // authorization input
  ) {
    // The service owns the transaction; the controller only translates HTTP.
    return this.orders.create(user.id, dto.items, idempotencyKey);
  }
}
```

The Express version leans on `zod` plus an error middleware. The NestJS version leans on DTO classes plus `ValidationPipe` in `main.ts` with `{ whitelist: true, forbidNonWhitelisted: true }`. Either way, the validation rule lives in one place, and unknown fields are rejected rather than silently dropped.

## One error contract from two frameworks

An error boundary is what stops stack traces from reaching clients and stops five different error shapes from reaching the frontend.

```ts tab="Express" group="errors" groupTitle="One error contract in both frameworks"
import { ZodError } from "zod";

// `request.id` is set by the request-id middleware that runs before the router.
export function errorHandler(error, request, response, _next) {
  const requestId = request.id;

  if (error instanceof ZodError) {
    return response.status(422).json({
      code: "VALIDATION_FAILED",
      requestId,
      details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    });
  }

  // A unique constraint is a business outcome, not a 500.
  if (error?.code === "23505") {
    return response.status(409).json({ code: "CONFLICT", requestId });
  }

  request.log.error({ err: error, requestId }, "unhandled request error");
  return response.status(500).json({ code: "INTERNAL_ERROR", requestId });
}
```

```ts tab="NestJS" group="errors"
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    const request = host.switchToHttp().getRequest();
    const requestId = request.id;

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return response.status(status).json({
        code: exception.name,
        message: exception.getResponse(),
        requestId,
      });
    }

    this.logger.error({ err: exception, requestId }, "unhandled request error");
    return response
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ code: "INTERNAL_ERROR", requestId });
  }
}
```

Both versions log the full error internally and return a stable shape externally. The frontend can key on `code`; the on-call engineer keys on `requestId` to find the matching log line.

## Data: SQL and NoSQL

Use relational databases when you need joins, constraints, transactions, and reporting. Use document or key-value stores when the access pattern is a simple key lookup or a bounded document.

| Need | PostgreSQL | MongoDB |
| --- | --- | --- |
| Multi-row atomic write | Natural: one `BEGIN ... COMMIT` | Needs a replica set and explicit sessions |
| Enforcing uniqueness | `UNIQUE` constraint, cheap and fast | Unique index, also enforced |
| Inventory decrement | `UPDATE ... WHERE stock > 0 RETURNING` | `findOneAndUpdate` with a stock guard |
| Evolving content shape | JSONB plus migrations | Native: documents grow per version |
| Reporting and ad hoc joins | The reason to pick it | Aggregation pipeline, no joins across collections |
| Read-heavy document fetch | Fine, one row per fetch | One document per screen, fewer round trips |

The order write has to be atomic: an order row with no items, or items whose total disagrees with the order, is worse than a failed request.

```ts tab="PostgreSQL" group="datastore" groupTitle="One order write in PostgreSQL and MongoDB"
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

```ts tab="MongoDB" group="datastore"
export async function createOrder(mongoClient: MongoClient, input: NewOrder) {
  const session = mongoClient.startSession();

  try {
    // startSession plus withTransaction requires a replica set or a sharded cluster.
    const order = await session.withTransaction(async () => {
      const document = {
        userId: input.userId,
        // Embed the items: they are read with the order and never queried alone.
        items: input.items,
        totalMinor: input.totalMinor,
        status: "pending" as const,
        createdAt: new Date(),
      };

      const result = await mongoClient
        .db("shop")
        .collection("orders")
        .insertOne(document, { session });

      return { id: result.insertedId.toString(), ...document };
    });

    return order;
  } finally {
    await session.endSession();
  }
}
```

> [!INFO]
> The document model earns its keep here: embedding the items means one read per order-detail screen instead of a join, and the array is bounded by a cart size. The schema would be wrong if items needed independent updates, per-item refunds, or reporting across all items — those want a separate collection with a reference.

## Auth and authorization

- Authenticate at the edge or middleware; authorize per resource.
- Hash passwords with bcrypt or Argon2; never store plaintext.
- Use short-lived access tokens and rotate refresh tokens.
- Check ownership for every read and write, not only for mutations.
- Apply role-based or attribute-based policy in one place.

The distinction that matters in review: authentication is a fact about the caller, authorization is a decision about a row. Session cookies and JWTs both answer the first; neither answers the second.

| Choice | Strength | Cost |
| --- | --- | --- |
| Server session in Redis | Instant revocation, opaque to the client | Shared store on every request |
| Short-lived JWT | No per-request store lookup | Revocation needs a denylist or short TTL |
| Role in the token | Fast checks, no query | Stale after a role change until expiry |
| Policy in the database | Always current | Extra query per request |

Load the policy from the database for anything destructive, and keep the role claim in the token only for coarse UI gating.

## Caching and Redis

Cache read-heavy data with an explicit TTL and invalidation path. Redis is also useful for rate limits, sessions, locks, and queues.

```ts tab="Express" group="cache" groupTitle="Cache-aside reads in both frameworks"
export async function getProduct(id: string) {
  const key = `product:${id}`;
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached);

  const product = await db.query("SELECT * FROM products WHERE id = $1", [id]);
  if (!product.rows[0]) return null;

  // TTL bounds staleness; the write path still deletes the key explicitly.
  await redis.set(key, JSON.stringify(product.rows[0]), { EX: 60 });
  return product.rows[0];
}
```

```ts tab="NestJS" group="cache"
import { Injectable } from "@nestjs/common";
import { InjectRedis } from "@nestjs-modules/ioredis";
import Redis from "ioredis";

@Injectable()
export class ProductsService {
  constructor(
    @InjectRedis() private readonly redis: Redis,
    @InjectRepository(Product) private readonly products: Repository<Product>
  ) {}

  async getProduct(id: string) {
    const key = `product:${id}`;
    const cached = await this.redis.get(key);
    if (cached) return JSON.parse(cached);

    const product = await this.products.findOne({ where: { id } });
    if (!product) return null;

    // ioredis takes the TTL as positional flags instead of an options object.
    await this.redis.set(key, JSON.stringify(product), "EX", 60);
    return product;
  }
}
```

The two clients take different call signatures for the same operation, which is a common source of copy-paste bugs. Beyond the read path, three rules keep the cache honest: delete the key after the database commit and not before, add jitter to TTLs so a whole family does not expire at once, and version the key prefix (`product:v3:`) so a schema change is invalidated by deploy instead of a mass delete.

## Concurrency, queues, and background jobs

Node handles many I/O-bound requests on one thread, but CPU work blocks everyone. Move CPU-heavy tasks to worker threads or a separate service. Move slow side effects (email, PDFs, exports, webhooks) to a queue.

```ts tab="Express" group="jobs" groupTitle="Queue the slow side effect after the commit"
export async function enqueueWelcomeEmail(userId: string) {
  await queue.add(
    "welcome-email",
    { userId },
    { jobId: `welcome:${userId}`, attempts: 5, backoff: { type: "exponential", delay: 1000 } }
  );
}
```

```ts tab="NestJS" group="jobs"
import { InjectQueue } from "@nestjs/bullmq";
import { Injectable } from "@nestjs/common";
import { Queue } from "bullmq";

@Injectable()
export class EmailQueue {
  constructor(@InjectQueue("email") private readonly queue: Queue) {}

  async enqueueWelcome(userId: string) {
    // The deterministic job id is what makes a retry a no-op instead of a second email.
    await this.queue.add(
      "welcome-email",
      { userId },
      { jobId: `welcome:${userId}`, attempts: 5, backoff: { type: "exponential", delay: 1000 } }
    );
  }
}
```

A deterministic `jobId` plus an idempotent handler prevents duplicate sends when a job is retried. Two more rules matter as much:

- **Enqueue after the commit, not inside it.** A job published before the transaction commits can run against a row that does not exist yet, and a rollback leaves a job for work that never happened. Publish through an outbox row if the enqueue itself must not be lost.
- **Bound every wait.** A fetch to a payment provider needs a timeout and a retry budget; without both, one slow dependency becomes a queue of stuck workers.

For CPU-bound work — image resizing, PDF generation, CSV exports — use `worker_threads` or a dedicated worker service. A pool of Node processes does not help: the blocking work still occupies an event loop, it just occupies a different one.

## Errors, logging, and testing

- Return structured errors with a code, message, and request id.
- Log JSON with level, timestamp, route, and trace id; never log secrets.
- Test units, integration paths, and critical API contracts.
- Use a real database in integration tests and a disposable container where possible.

A workable testing pyramid for this API: pure functions and validators as units, the service layer against a real PostgreSQL container started by the test harness, the HTTP contract against a running app with `supertest`, and two or three end-to-end flows (signup, checkout, cancel) that must never break. Mocking the database tests your mocks, not your SQL.

Logs should carry `requestId`, `userId` when known, the route, the status, and the duration. Add domain events — `order.created`, `order.cancelled` — because "how many orders per minute" is a business question that no access log answers.

## Deployment and security

- Build once, deploy the same artifact to every environment.
- Keep secrets in a secret manager, not in Git.
- Enforce HTTPS, secure cookies, CSRF protection, and rate limits.
- Run migrations before the app version that needs them.
- Monitor error rate, latency, saturation, and queue depth.

Schema changes follow expand-and-contract because old and new code run at the same time during a rollout: add the nullable column and backfill, deploy code that writes both shapes, then drop the old column in a later release. A migration that renames or drops a column in one step guarantees a failed deploy with half the processes on the old code.

Feature flags decouple deploy from release. Ship the code dark, flip the flag, and roll back by flipping it again instead of redeploying.

## Production notes

The configuration that most often causes incidents is not in the business logic.

- **Timeouts on every outbound call.** A query timeout, a Redis command timeout, and an HTTP client timeout are all mandatory. A missing timeout is an unbounded wait, and an unbounded wait is a held connection.
- **A bounded connection pool.** PostgreSQL can accept about a hundred comfortable connections; four Node processes with a 20-connection pool each is 80. Size the pool to the database, not to the CPU count, and alert on pool wait time.
- **Graceful shutdown.** On `SIGTERM`, stop accepting new requests, finish in-flight work, close the pool, then exit. Node needs `server.close()` plus a deadline; a `process.exit()` in the handler drops live requests.
- **Correct proxy trust.** Behind Nginx, set `app.set("trust proxy", 1)` so `request.ip` and secure cookies see the real client and scheme. Wrong trust settings either log the load balancer's IP or accept a spoofed `X-Forwarded-For`.
- **A readiness endpoint that tests dependencies.** `SELECT 1` and a Redis `PING`, both with a timeout, and a `503` while migrating. This is what lets the edge and the orchestrator remove an instance before users hit it.
- **Body and response limits.** Set `express.json({ limit: "1mb" })` and reject oversized payloads at the edge too.
- **One error boundary.** Unhandled rejections must be caught per request, logged, and turned into a 500 — never into a crashed process on modern Node, but never silent either.

## Bottlenecks

- **Blocking the event loop.** Synchronous hashing, JSON parsing of huge payloads, or a 50k-row loop. Signal: p99 rises on every route at once while CPU is pegged on one core.
- **Connection pool exhaustion.** Signal: pool wait time grows, `pg_stat_activity` shows more active sessions than cores. Fix: fewer, faster queries or a connection pooler.
- **N+1 queries.** A list endpoint that issues one query per row. Signal: query count scales with page size.
- **Slow queries.** Missing index or a filter the planner cannot use. Signal: one route's p95 diverges from its p50.
- **Cache stampede.** A hot key expires and thousands of readers hit the database. Signal: periodic database spikes correlated with TTL boundaries.
- **Chatty synchronous calls.** Five sequential upstream calls in one handler. Signal: latency equals the sum of dependency latencies.
- **Queue depth and age.** Signal: `waiting` count and the age of the oldest waiting job; the second is the one users feel.
- **Payload size.** Signal: response bytes per route and `body_bytes_sent` at the edge.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Monolith | Simple transactions | Coupled deployment |
| Separate services | Independent scaling | Network complexity |
| Redis cache | Fast reads | Staleness and invalidation |
| Queue | Reliable slow work | Eventual processing |
| Server sessions | Easy revocation | Shared session store |
| JWT | Stateless checks | Revocation complexity |
| PostgreSQL | Constraints and multi-row transactions | Schema migrations and a join-heavy read path |
| MongoDB | Document-shaped reads and flexible fields | No cross-collection transaction by default |
| Validation in the controller | One obvious place to look | Shared rules need a shared module |
| Validation in the service | Reusable from jobs and tests | Easier to forget at the boundary |

## Common mistakes

- Trusting the client for price, role, or ownership.
- Doing slow work inside the request handler.
- Caching without invalidation.
- Logging tokens or personal data.
- Deploying without a rollback plan.
- Accepting a write without an idempotency key and then adding retries.
- Computing money in floating point instead of integer minor units.
- Enqueueing a job inside the database transaction and rolling back afterwards.
- Returning `500` for validation failures and `200` with `{ error }` bodies.
- Setting no outbound timeouts, so one slow dependency consumes the whole pool.
- Using `SELECT *` in list endpoints and shipping the whole row to the client.

## Metrics to watch

- Request rate and error rate by route and status code.
- p50, p95, and p99 latency per route, split into handler time and dependency time.
- Event loop lag and CPU saturation per process.
- Database pool wait time, active connections, and slow query count.
- Cache hit ratio and the rate of cache-derived stale reads.
- Queue depth, oldest waiting job age, and failure rate by job name.
- Idempotency replays — a spike means a client retry storm is in progress.
- Readiness flaps and process restarts per hour.

## Key takeaways

- Trace the full request path before choosing tools.
- Validate and authorize at the boundary.
- Cache reads, queue slow writes, and keep handlers fast.
- Every retried write needs an idempotency key and, where it matters, a unique constraint.
- The framework is ceremony: Express and NestJS both reduce to validate, authorize, transact, respond, and one error boundary.
- Logs, tests, and a deployment plan are part of the feature, not a phase after it.

## Next

Read [React essentials](/topics/react-essentials) for the frontend half of the stack, then [Nginx in production](/topics/nginx-in-production) for the edge in front of this API and [Docker](/topics/docker) for shipping it.
