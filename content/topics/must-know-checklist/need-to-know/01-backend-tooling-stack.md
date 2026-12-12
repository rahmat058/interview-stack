---
title: Backend tooling you should know
summary: A working map of the networking, runtime, data, auth, queue, deployment, and typing tools that show up in backend interviews — where each one sits in the request path, the configuration that makes it production-ready, and the cost that configuration adds.
difficulty: intermediate
catalogTracks: [must-know-checklist, backend-system-design]
tags: [backend, tooling, docker, redis, bullmq, prisma, postgresql, graphql, nestjs, jwt, passport]
objectives:
  - Place each tool in the request lifecycle
  - Know when a tool is the right choice and when it is overkill
  - Skim a working configuration for each major tool
  - Explain the trade-offs in an interview
  - Read the SQL and the failure mode behind a tool instead of trusting the abstraction
---

## Overview

Interviewers rarely ask "what is Docker" in isolation. They ask how the pieces fit: how a request reaches the app, where auth happens, how background work runs, how data is modeled, and how the service is deployed.

The shop.example.com order platform is a six-person team's stack: Nginx in front, an Express API and a NestJS API behind it, PostgreSQL with Prisma for orders, MongoDB for review content, Redis for sessions and rate limits, BullMQ for email and PDF jobs, and a multi-stage Docker image deployed to a container host. Peak load is 1,800 requests per second, p95 is 320 ms, and the on-call rotation is one week long.

Three findings from one on-call week explain why this lesson exists:

- A product page took 2.6 s at p95. Prisma was issuing 34 queries per request — one for the product plus one per review author, per image, and per variant — because a nested `include` was resolved as N+1. The page hit 1,240 queries per second against a PostgreSQL primary with `max_connections = 200`.
- The API container was `OOMKilled` twice a night. The Node heap had no cap, so it grew until the container limit killed it, and the restart loop dropped sessions held in process memory instead of Redis.
- A support engineer removed a role from a user, and the user kept admin access for 6 more days. The access token had a 7 day expiry and no revocation path, because the token was treated as a session.

None of those were "which tool" problems. All three were "the tool was configured as a demo" problems.

## What the tooling stack does — and what it does not do

Each tool owns one job. The interview signal is knowing which job, and which jobs it does not do.

| Tool | Job it actually does | What it gives you |
| --- | --- | --- |
| Nginx | TLS termination, static files, proxy, rate limiting at the edge | One place for certs, compression, and connection handling |
| Node.js and Express | HTTP parsing, routing, middleware, I/O concurrency | A small surface you can read end to end |
| NestJS | Modules, dependency injection, guards, pipes, interceptors, filters | Convention and testability once the app has many contributors |
| Docker | Reproducible process packaging and isolation | The same runtime from laptop to host |
| PostgreSQL | Durable relational state, constraints, transactions | Correctness enforced by the database |
| Prisma | Typed query builder, schema, migrations | Compile-time contracts and reviewable migrations |
| Redis | Shared ephemeral state: cache, sessions, rate limits, locks | Sub-millisecond access with TTLs |
| BullMQ | Retries, delay, concurrency, and failure tracking on Redis | Background work that survives a restart |
| Passport and JWT | Authentication strategy and a signed claim format | Stateless verification at every service |
| GraphQL | Client-shaped queries over one endpoint | Fewer round trips for varied clients |
| TypeScript | Static contracts across module boundaries | Errors found at build time, not at 3 a.m. |

| What none of these do for you | Where the responsibility actually lives |
| --- | --- |
| Keep an unbounded query fast | Indexes, `pg_stat_statements`, and a query review |
| Make a container safe to run | Non-root user, pinned digests, resource limits, read-only root |
| Provide instant revocation for a JWT | A server-side session or token version check |
| Guarantee a job runs once | An idempotency key and a unique constraint |
| Protect an endpoint from abuse | Rate limits at the edge plus per-user quotas |
| Make GraphQL cheap | Depth, complexity, and page-size limits you write |
| Recover a database | Tested backups and a restore drill |
| Replace an architect | Service boundaries and data ownership |

> [!INFO]
> `depends_on` in Docker Compose waits for the dependency container to *start*, not to be ready to accept connections. An API that connects on boot will crash-loop whenever PostgreSQL takes two seconds longer than it does on your laptop. Use a `healthcheck` with `condition: service_healthy`, and keep a bounded connect retry in the app so a restart is not the only recovery path.

## How it works

Every tool in this lesson sits at a known point in one request. Reading the path with numbers is the fastest way to answer "where does this belong".

```mermaid title="Backend tool map"
flowchart TD
  Client[Client] --> Proxy[Proxy or load balancer]
  Proxy --> App[NestJS or Express]
  App --> Auth[Passport and JWT]
  App --> DB[(PostgreSQL via Prisma)]
  App --> Cache[(Redis)]
  App --> Queue[BullMQ]
  Queue --> Worker[Worker]
  App --> GraphQL[GraphQL or REST]
  App --> Cloud[GCP or container host]
  Docker[Docker] --> Cloud
  TS[TypeScript] --> App
```

```mermaid title="One request and what each tool costs"
sequenceDiagram
  participant C as Browser
  participant N as Nginx
  participant A as Node API
  participant P as Passport
  participant O as Prisma
  participant D as PostgreSQL
  participant R as Redis
  C->>N: TLS handshake and GET catalog
  N->>A: proxy_pass over keepalive
  A->>P: verify JWT signature and claims
  P-->>A: subject and roles
  A->>R: GET catalog page cache
  R-->>A: miss
  A->>O: findMany with include
  O->>D: one query per relation
  D-->>O: rows
  O-->>A: typed objects
  A->>R: SET page cache EX 300
  A-->>C: JSON response
```

The path matters because latency is additive and each hop has a different failure mode. TLS and Nginx add sub-millisecond overhead when configured with keepalive; a missing Prisma index adds hundreds of milliseconds; a JWT verification with a remote JWKS fetch adds a network round trip to every request unless the key is cached.

## Networking and architecture

Know the request path: DNS → TLS → reverse proxy/load balancer → application → database/cache. Know the difference between a monolith, a modular monolith, and microservices. Most teams should start with a modular monolith.

The operating system matters too: processes, file descriptors, ports, memory limits, and signal handling. A container is not a virtual machine; it shares the host kernel.

- A file descriptor leak appears as `EMFILE` under load, not as a code smell.
- `SIGTERM` handling decides whether a deploy drops requests; a Node process needs an explicit `server.close()` and a drain window.
- Connection pools are per process. Eight pods with a pool of 25 each is 200 connections, which is exactly `max_connections` with nothing left for migrations or a psql session.
- A modular monolith keeps one deployable and one database while giving each module its own folder, schema, and public interface. Split a module into a service when it needs a different scaling profile, a different failure domain, or a different team.

## Docker

Docker packages an application and its runtime. A multi-stage build keeps the image small.

```dockerfile tab="Multi-stage Dockerfile" group="tooling-docker" groupTitle="Image, local stack, and runtime flags"
# Build stage: dependencies first so a source edit does not bust the install cache.
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
CMD ["node", "dist/main.js"]
```

```dockerfile tab="Hardened runtime" group="tooling-docker"
# Same build, but the runtime stage installs production dependencies only and runs
# as a non-root user. Dev dependencies are most of node_modules and most of the
# vulnerability surface that a scanner will report against the image.
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
```

```yaml tab="Local stack" group="tooling-docker"
services:
  api:
    build: .
    environment:
      DATABASE_URL: postgres://app:app@db:5432/app
      REDIS_URL: redis://cache:6379
    ports:
      - "3000:3000"
    depends_on:
      db:
        condition: service_healthy
      cache:
        condition: service_healthy
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: app
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d app"]
      interval: 5s
      timeout: 3s
      retries: 10
  cache:
    image: redis:7
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10
```

```bash tab="Production run" group="tooling-docker"
# Pin the digest, cap the heap below the container limit, and let SIGTERM drain.
docker run --rm \
  --memory 768m --cpus 1 \
  --read-only --tmpfs /tmp \
  --user 1000:1000 \
  -e NODE_ENV=production \
  -e NODE_OPTIONS="--max-old-space-size=512" \
  registry.example.com/shop-api@sha256:4f9c1a... \
  node dist/main.js
```

`--max-old-space-size=512` inside a 768 MB container leaves room for libuv, buffers, and native allocations; without it the V8 default is computed from host memory and the kernel OOM killer becomes your garbage collector. Pin images by digest in production so a re-deploy does not silently pick up a new `node:22-alpine` patch.

## PostgreSQL and Prisma

PostgreSQL is the default relational choice: constraints, transactions, joins, JSONB, and strong tooling. Prisma is a typed ORM with migrations and a schema file.

```prisma tab="Schema" group="tooling-data" groupTitle="Naive Prisma call versus the SQL that actually runs"
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Order {
  id         String   @id @default(uuid())
  userId     String
  totalMinor BigInt
  status     String   @default("pending")
  createdAt  DateTime @default(now())
  items      OrderItem[]

  // The index that makes the dashboard query cheap.
  @@index([userId, status, createdAt(sort: Desc)])
}

model OrderItem {
  id      String @id @default(uuid())
  orderId String
  sku     String
  qty     Int
  order   Order  @relation(fields: [orderId], references: [id])
}
```

```ts tab="Naive call" group="tooling-data"
// Reads well. Issues one query for the orders, then one query per order for items.
const orders = await prisma.order.findMany({
  where: { userId, status: "paid" },
  orderBy: { createdAt: "desc" },
  take: 20,
  include: { items: true },
});
```

```sql tab="SQL it generates" group="tooling-data"
-- 1 + 20 queries: the classic N+1 that turns a 30 ms page into 400 ms.
SELECT id, "userId", "totalMinor", status, "createdAt"
  FROM "Order"
 WHERE "userId" = $1 AND status = 'paid'
 ORDER BY "createdAt" DESC
 LIMIT 20;

SELECT id, "orderId", sku, qty
  FROM "OrderItem"
 WHERE "orderId" = $1;  -- executed once per returned order
```

```sql tab="EXPLAIN and fix" group="tooling-data"
-- Before the index: a sequential scan and a sort on every dashboard load.
EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM "Order" WHERE "userId" = 'u_42' AND status = 'paid'
 ORDER BY "createdAt" DESC LIMIT 20;
-- Seq Scan on "Order"  (rows=412000) (actual time=38.2..142.9 ms)

-- After the composite index: an index scan that stops after 20 rows.
-- Seq Scan disappears; actual time drops to 0.4 ms.
CREATE INDEX "Order_userId_status_createdAt_idx"
  ON "Order" ("userId", status, "createdAt" DESC);

-- One round trip instead of 21: page the orders first, then join their items.
SELECT o.id, o."totalMinor", i.sku, i.qty
  FROM (SELECT id, "totalMinor"
          FROM "Order"
         WHERE "userId" = $1 AND status = 'paid'
         ORDER BY "createdAt" DESC
         LIMIT 20) o
  LEFT JOIN "OrderItem" i ON i."orderId" = o.id;
```

Prisma is convenient, but know the SQL it generates. Watch for N+1 queries, missing indexes, and transactions that span too much work. Turn on `log: ["query"]` in development once and read the output; the ratio of queries to rendered rows is the number that matters.

## Redis and BullMQ

Redis is an in-memory data store used for caching, rate limits, sessions, and queues. BullMQ builds reliable job queues on Redis with retries, delays, and concurrency.

```ts tab="Producer" group="tooling-queue" groupTitle="Enqueue, work, and fail well"
import { Queue, Worker } from "bullmq";

const connection = { url: process.env.REDIS_URL! };
export const emailQueue = new Queue("email", { connection });

// A deterministic jobId makes the enqueue idempotent: the same order cannot
// enqueue two welcome emails even if the request handler retries.
await emailQueue.add(
  "welcome",
  { userId: "42", template: "welcome.v3" },
  {
    jobId: `welcome:42`,
    attempts: 5,
    backoff: { type: "exponential", delay: 1_000 },
    removeOnComplete: 1_000,
    removeOnFail: 5_000,
  }
);
```

```ts tab="Worker" group="tooling-queue"
new Worker(
  "email",
  async (job) => {
    await sendEmail(job.data);
  },
  { connection, concurrency: 10 }
);
```

```ts tab="Worker connection" group="tooling-queue"
import IORedis from "ioredis";
import { Worker } from "bullmq";

// A worker blocks on BRPOPLPUSH waiting for a job. It needs its own connection,
// and maxRetriesPerRequest: null stops the client from aborting the blocking
// command and turning a quiet queue into a reconnect loop.
const workerConnection = new IORedis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: null,
});

new Worker(
  "email",
  async (job) => {
    // The handler must be idempotent: BullMQ guarantees at-least-once delivery.
    await sendEmail(job.data);
  },
  { connection: workerConnection, concurrency: 10 }
);
```

```ts tab="Failure policy" group="tooling-queue"
import { QueueEvents } from "bullmq";

const events = new QueueEvents("email", { connection });

// Failed jobs are the queue's dead-letter path. Without an alert here, a
// broken template fails silently for a week.
events.on("failed", ({ jobId, failedReason }) => {
  logger.error({ jobId, failedReason }, "email job failed");
  metrics.increment("jobs.failed", { queue: "email" });
});

await emailQueue.add(
  "reconcile-unsubscribed",
  { runId: new Date().toISOString().slice(0, 10) },
  { repeat: { pattern: "0 3 * * *" }, jobId: "reconcile-unsubscribed" }
);
```

Make jobs idempotent and set a dead-letter or failed-job policy. Keep workers in their own deployment: a resize job that pegs the CPU should not steal the API's event loop or shrink its memory headroom.

## Auth: Passport and JWT

Passport is an authentication middleware ecosystem; JWT is a token format. Use short-lived access tokens, refresh tokens stored in `HttpOnly` cookies, and server-side authorization checks. A JWT proves claims, not current permissions; revoke or re-check when roles change.

```ts tab="Express" group="tooling-auth" groupTitle="The same protected route in two frameworks"
import passport from "passport";
import { Strategy, ExtractJwt } from "passport-jwt";

passport.use(
  new Strategy(
    {
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: process.env.JWT_PUBLIC_KEY!.replace(/\\n/g, "\n"),
      // Pin the algorithm. Accepting the token's own header invites alg confusion.
      algorithms: ["RS256"],
      issuer: "api.example.com",
      audience: "web",
    },
    async (payload, done) => {
      // Roles are read from the database, not trusted from a 15 minute old token.
      const user = await users.findById(payload.sub);
      return user ? done(null, user) : done(null, false);
    }
  )
);

app.get(
  "/orders",
  passport.authenticate("jwt", { session: false }),
  listOrdersHandler
);
```

```ts tab="NestJS" group="tooling-auth"
import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  SetMetadata,
  UseGuards,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

export const Roles = (...roles: string[]) => SetMetadata("roles", roles);

@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") {}

// Roles belong in a guard, not in every controller method.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext) {
    const roles = this.reflector.get<string[]>("roles", context.getHandler());
    if (!roles?.length) return true;
    const { user } = context.switchToHttp().getRequest();
    return roles.includes(user.role);
  }
}

@Controller("orders")
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrdersController {
  @Get()
  @Roles("admin", "support")
  list() {
    return this.ordersService.list();
  }
}
```

The `algorithms: ["RS256"]` pin is not optional. Verify signature, expiry, issuer, and audience; keep access tokens to 15 minutes; and keep a revocation path — a token version column, a session id that Redis can delete, or a `jti` deny-list with a TTL equal to the token lifetime. Rotation of the signing key needs an overlap window, so verify against a key set rather than one hard-coded secret.

## GraphQL, TypeScript, and NestJS

- **GraphQL** is useful when clients need varied shapes and one endpoint. Add depth limits, persisted queries, and per-field authorization.
- **TypeScript** catches contract mistakes at compile time; keep runtime validation at the boundary.
- **NestJS** provides modules, dependency injection, guards, pipes, interceptors, and filters. Use it when structure and convention matter more than minimal boilerplate.

```ts tab="REST" group="tooling-api" groupTitle="One contract, two transports"
import { z } from "zod";

const ListOrders = z.object({
  status: z.enum(["pending", "paid", "shipped"]).default("paid"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

app.get("/orders", async (req, res) => {
  // Validate at the boundary so the service can trust its input type.
  const query = ListOrders.parse(req.query);
  const orders = await ordersService.list(req.user.id, query);
  res.json({ data: orders });
});
```

```ts tab="GraphQL" group="tooling-api"
import { Args, Int, Query, Resolver } from "@nestjs/graphql";

@Resolver(() => Order)
export class OrdersResolver {
  constructor(private readonly orders: OrdersService) {}

  // A bound on page size is a cost control, not a nicety: without it one query
  // can ask for every order a user ever placed.
  @Query(() => [Order])
  orders(
    @Args("status", { type: () => String, defaultValue: "paid" }) status: string,
    @Args("first", { type: () => Int, defaultValue: 20 }) first: number
  ) {
    const take = Math.min(Math.max(first, 1), 50);
    return this.orders.listForCurrentUser(status, take);
  }
}
```

GraphQL moves cost from the number of requests to the shape of one request. Track operation naming, query depth, and per-operation latency; without those, a single deep query can do the work of a thousand REST calls.

## Production notes

- Keep one source of truth for configuration, and load it through validation at boot. A missing `DATABASE_URL` should fail the container in the first second, not the first request.
- Run migrations as a separate step before the rollout, never from every replica at boot. Two containers racing `migrate deploy` is how a schema change becomes an incident.
- Give each process its own connection pool and size it against the database, not against the instance count you hope for.
- Set `NODE_OPTIONS` heap limits, container memory limits, and `terminationGracePeriodSeconds` together. A drain window longer than the grace period guarantees truncated requests.
- Emit structured logs with a request id, user id, route, and status; correlate API, worker, and database logs with the same id.
- Health endpoints should distinguish liveness from readiness. Liveness checks the process, readiness checks the database and Redis, so a traffic spike does not trigger a restart loop.
- Put rate limiting at the edge and quota checks in the app. One layer alone either misses authenticated abuse or adds a database round trip to every anonymous request.
- Keep secrets out of the image and out of `NEXT_PUBLIC`-style variables; inject them at runtime and rotate them with overlap.

> [!WARNING]
> Never run `prisma migrate deploy` from the application's start command. On a rolling deploy every replica executes it against the same database, so a lock wait plus a retry can produce two concurrent schema changes, and a failed migration leaves the pod in a restart loop while the schema is half applied. Run it once as its own job, gate the rollout on it, and make each migration backward compatible with the previous release so old and new pods can run side by side.

## Bottlenecks

- **N+1 queries.** The relationship-friendly ORM call is the most common cause of a slow page; query count per request is the metric.
- **Missing or wrong index.** A composite index in the wrong column order still forces a sort; `EXPLAIN` is the only proof.
- **Connection pool exhaustion.** Pool size times replica count exceeds `max_connections`, and requests queue on `pool.connect()`.
- **Container memory limit.** The heap grows to the limit, the kernel kills the process, and in-flight requests and in-memory state die with it.
- **Single-threaded event loop.** JSON serialization of a large payload or a synchronous crypto call blocks every concurrent request.
- **Worker starvation.** A queue with concurrency 10 and a 3 second provider call caps throughput at about 3 jobs per second per pod.
- **JWT verification cost.** RSA verification plus a database user lookup on every request; an uncached JWKS fetch makes it a network hop.
- **Image size and cold start.** A 1 GB image and a slow boot make rollouts and autoscaling react minutes late.
- **GraphQL query cost.** Deeply nested queries multiply database work per HTTP request.

## Trade-offs

| Tool | Strength | Cost |
| --- | --- | --- |
| Docker | Reproducible runtime | Image and networking complexity |
| Prisma | Typed queries and migrations | Generated SQL can surprise |
| Redis | Fast shared state | Another dependency |
| BullMQ | Reliable background jobs | Queue operations |
| JWT | Stateless verification | Revocation complexity |
| GraphQL | Flexible queries | Cost control and caching |
| NestJS | Structure and DI | More ceremony than Express |
| Express | Minimal, readable surface | Conventions are yours to invent |
| Postgres-only monolith | One transaction boundary, one backup | Scales as one unit |
| Multi-stage images | Small runtime, no build tools | Longer CI, more Dockerfile surface |
| Managed database | Patching and backups handled | Less control, per-hour cost |

## Common mistakes

- Using Redis as the primary database.
- Running CPU-heavy work in the API process.
- Shipping a Prisma query without checking the index.
- Treating a JWT as a session with instant revocation.
- Adding GraphQL without query-cost limits.
- Copying `COPY . .` before `npm ci`, then wondering why every build reinstalls.
- Running the container as root and writing to the image filesystem.
- Leaving the Node heap uncapped under a container memory limit.
- Using `depends_on` without healthchecks and calling the local stack "the same as production".
- Shipping one pool size to every environment and hitting `max_connections` in production only.
- Pinning `node:22` with no digest, so the base image changes under you.
- Treating a green test suite as proof: no test exercised the queue worker's retry path.

## Metrics to watch

- Requests per second and p50/p95/p99 latency per route, split by status class.
- Event loop lag and `process_resources` heap used versus limit.
- Container restarts, `OOMKilled` count, and container memory working set versus limit.
- Queries per request and `pg_stat_statements` mean and total execution time per statement.
- PostgreSQL `numbackends` versus `max_connections`, plus pool wait time.
- Redis hit ratio, evictions, and command latency.
- BullMQ queue depth, active, waiting, failed, and job duration per queue.
- JWT verification failures, 401 rate by route, and token age at use.
- Image size, cold start time, and deploy duration.
- Nginx 499, 502, and 504 counts, which separate client aborts from upstream timeouts.

## Key takeaways

- Learn the request path and where each tool sits.
- PostgreSQL and Prisma cover most relational needs.
- Redis and BullMQ handle caching and background work.
- Choose GraphQL and NestJS for a reason, not by default.
- Every tool has a production configuration; the demo configuration is the incident waiting to happen.
- Read the SQL, the container limits, and the token lifetime — that is where the interview follow-up always goes.

## Next

Read [SOLID, design patterns, and TDD](/topics/solid-and-design-patterns) for the design skills behind these tools, then [Docker in production](/topics/docker) for image, network, and volume details. Continue with [Redis in production](/topics/redis) for the cache and queue layer in depth.
