---
title: Backend tooling you should know
summary: A working map of the networking, runtime, data, auth, queue, deployment, and typing tools that show up in backend interviews.
difficulty: intermediate
catalogTracks: [must-know-checklist, backend-system-design]
tags: [backend, tooling, docker, redis, bullmq, prisma, postgresql, graphql, nestjs]
objectives:
  - Place each tool in the request lifecycle
  - Know when a tool is the right choice and when it is overkill
  - Skim a working configuration for each major tool
  - Explain the trade-offs in an interview
---

## Overview

Interviewers rarely ask "what is Docker" in isolation. They ask how the pieces fit: how a request reaches the app, where auth happens, how background work runs, how data is modeled, and how the service is deployed.

## The stack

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

## Networking and architecture

Know the request path: DNS → TLS → reverse proxy/load balancer → application → database/cache. Know the difference between a monolith, a modular monolith, and microservices. Most teams should start with a modular monolith.

The operating system matters too: processes, file descriptors, ports, memory limits, and signal handling. A container is not a virtual machine; it shares the host kernel.

## Docker

Docker packages an application and its runtime. A multi-stage build keeps the image small.

```yaml title="docker-compose.yaml"
services:
  api:
    build: .
    environment:
      DATABASE_URL: postgres://app:app@db:5432/app
      REDIS_URL: redis://cache:6379
    ports:
      - "3000:3000"
    depends_on:
      - db
      - cache
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: app
  cache:
    image: redis:7
```

```dockerfile title="Dockerfile"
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

## PostgreSQL and Prisma

PostgreSQL is the default relational choice: constraints, transactions, joins, JSONB, and strong tooling. Prisma is a typed ORM with migrations and a schema file.

```prisma title="prisma/schema.prisma"
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Order {
  id        String   @id @default(uuid())
  userId    String
  totalMinor BigInt
  status    String   @default("pending")
  createdAt DateTime @default(now())
}
```

```ts title="orders.service.ts"
const orders = await prisma.order.findMany({
  where: { userId, status: "paid" },
  orderBy: { createdAt: "desc" },
  take: 20,
});
```

Prisma is convenient, but know the SQL it generates. Watch for N+1 queries, missing indexes, and transactions that span too much work.

## Redis and BullMQ

Redis is an in-memory data store used for caching, rate limits, sessions, and queues. BullMQ builds reliable job queues on Redis with retries, delays, and concurrency.

```ts title="jobs/email.queue.ts"
import { Queue, Worker } from "bullmq";

const connection = { url: process.env.REDIS_URL! };
export const emailQueue = new Queue("email", { connection });

new Worker(
  "email",
  async (job) => {
    await sendEmail(job.data);
  },
  { connection, concurrency: 10 }
);
```

Make jobs idempotent and set a dead-letter or failed-job policy.

## Auth: Passport and JWT

Passport is an authentication middleware ecosystem; JWT is a token format. Use short-lived access tokens, refresh tokens stored in `HttpOnly` cookies, and server-side authorization checks. A JWT proves claims, not current permissions; revoke or re-check when roles change.

## GraphQL, TypeScript, and NestJS

- **GraphQL** is useful when clients need varied shapes and one endpoint. Add depth limits, persisted queries, and per-field authorization.
- **TypeScript** catches contract mistakes at compile time; keep runtime validation at the boundary.
- **NestJS** provides modules, dependency injection, guards, pipes, interceptors, and filters. Use it when structure and convention matter more than minimal boilerplate.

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

## Common mistakes

- Using Redis as the primary database.
- Running CPU-heavy work in the API process.
- Shipping a Prisma query without checking the index.
- Treating a JWT as a session with instant revocation.
- Adding GraphQL without query-cost limits.

## Key takeaways

- Learn the request path and where each tool sits.
- PostgreSQL and Prisma cover most relational needs.
- Redis and BullMQ handle caching and background work.
- Choose GraphQL and NestJS for a reason, not by default.

## Next

Read [SOLID, design patterns, and TDD](/topics/solid-and-design-patterns) for the design skills behind these tools.
