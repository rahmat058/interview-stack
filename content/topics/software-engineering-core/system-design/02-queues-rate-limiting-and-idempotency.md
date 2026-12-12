---
title: Queues, rate limiting, and idempotency
summary: Move work off the request path without losing it — queue semantics and backpressure, token-bucket and sliding-window rate limits at the edge, idempotency keys backed by a unique constraint, API gateways, bloom filters, and why sagas beat two-phase commit.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [system-design, queues, backpressure, rate-limiting, idempotency, api-gateway, bloom-filter, sagas, bullmq]
objectives:
  - Use a queue to decouple producers from consumers, with a dead-letter path
  - Apply backpressure and rate limiting at the edge instead of inside the database
  - Make retried requests idempotent with a key, a unique constraint, and a stored response
  - Recognize when a bloom filter or a saga is the right tool
---

## Overview

At 09:12 on a Monday, `shop.example.com` starts timing out. A marketing email went out at 09:00 and checkout traffic triples within four minutes. Two things break at once:

- The order API calls the email provider and the warehouse API **inside** the request. The provider takes 4 s under load, so Node sockets pile up, the event loop stays busy, and `POST /api/v1/orders` goes from 280 ms to a 30 s timeout.
- Mobile clients retry on timeout. The order endpoint is not idempotent, so the retry creates a second order and a second Stripe charge. Support closes 214 duplicate-order tickets that afternoon.

The repair has three parts, and none of them is "add more servers": push the email and warehouse calls behind a queue so the request path only writes the order and enqueues work, put a token-bucket limiter in front of the API so a retry storm cannot consume all capacity, and require an `Idempotency-Key` on every unsafe retry so the second attempt returns the first response instead of charging the card again.

This lesson covers the mechanics of those three controls, where each one belongs, and what each one costs.

## What queues and rate limits do — and what they do not do

| Capability | What it buys | Production use |
| --- | --- | --- |
| Queue between producer and consumer | Decoupling and burst absorption | Emails, PDFs, image resizing, provider callbacks |
| Worker pools | Independent scaling and deploy cadence | Slow provider calls, CPU-heavy renders |
| Retries with backoff | Survives transient failures | Rate-limited third-party APIs |
| Dead-letter queue | Bounded failure with a replay path | Poison messages and schema drift |
| Rate limiting | Protects shared resources from abuse | Login, checkout, search, public API keys |
| Backpressure | Keeps memory and latency bounded | Streaming, ingestion, worker concurrency |
| Idempotency keys | Safe retries of unsafe operations | Payments, orders, refunds, webhooks |
| API gateway | One place for auth, limits, routing | Multi-service public surface |

| What it does not do | Use instead |
| --- | --- |
| Make a slow dependency fast | Timeouts, circuit breakers, a faster provider |
| Guarantee exactly-once delivery | At-least-once plus an idempotent consumer |
| Preserve ordering across many workers | One queue with a single consumer, or per-key ordering |
| Provide unlimited buffering | Bounded queues, `429`, autoscaling on depth |
| Replace authentication | Gateway auth plus per-resource authorization |
| Make a non-idempotent write retry-safe | A unique constraint or an idempotency record |
| Coordinate a multi-service transaction | A saga with compensations |
| Prove a record exists | A database lookup; a bloom filter only says "maybe" |

> [!INFO]
> A queue is not a fix for a slow dependency; it is a fix for a slow dependency **that does not need to finish before the response**. If the user must see the result, a queue makes the experience worse by adding a hop. Ask "can this response be a lie for two seconds?" before enqueuing anything.

## How it works

### Queues, workers, and delivery semantics

A producer appends a job; a broker stores it; a worker takes it, does the work, and acknowledges it. The acknowledgement is the promise that the job may be deleted. Everything else follows from when that ack happens:

| Guarantee | Ack timing | Failure |
| --- | --- | --- |
| At-most-once | Ack before processing | A crash loses the job |
| At-least-once | Ack after processing | A crash repeats the job |
| Effectively-once | At-least-once plus a dedupe key | Duplicates are harmless |

At-least-once is the practical default. Effectively-once is achieved by making the handler idempotent, not by hoping the broker is perfect.

```mermaid title="Async processing with a queue"
flowchart LR
  API[API] --> DB[(Database)]
  API --> Q[Queue]
  Q --> W1[Worker 1]
  Q --> W2[Worker 2]
  W1 --> Provider[External service]
  W2 --> Provider
  Q --> DLQ[Dead-letter queue]
  W1 --> Metrics[Metrics and alerts]
  DLQ --> Replay[Replay tool]
```

### Backpressure is the real design decision

Backpressure is what happens when producers outrun consumers. Options: bound the queue, reject with `429`, slow producers, or scale consumers. An unbounded queue is a memory leak with a delay.

Four places to apply it, and they are not interchangeable:

- **Queue depth.** Alarm at a depth that corresponds to a real latency budget, not at "10000". If 50 workers process 20 jobs/s each, a depth of 6,000 is five minutes of delay.
- **Worker concurrency.** `concurrency` per worker times worker count is your ceiling; provider rate limits usually cap it first.
- **Prefetch or in-flight limit.** Without it, a broker pushes far more work than the process can hold.
- **Request path.** Return `429 Too Many Requests` with `Retry-After` early, while the server still has the capacity to send a useful response.

### Rate limiting algorithms

| Algorithm | Behavior | Cost | Bug |
| --- | --- | --- | --- |
| Fixed window | Counter per window | One key, one `INCR` | Burst of 2× at the boundary |
| Sliding window log | Timestamp per request | Memory grows with traffic | Expensive at high volume |
| Sliding window counter | Weighted previous window | Two keys | Approximation at the edges |
| Token bucket | Tokens refill at a rate, burst up to capacity | One hash per key | Wrong capacity for the traffic shape |
| Leaky bucket | Queue drains at a constant rate | Queue state | Adds latency by design |

Token bucket is a good default because it allows bursts while enforcing an average. A bucket of capacity `C` refilling at `R` tokens/second allows a burst of `C` and an average of `R`. A fixed window of 20 requests per second allows 40 across a boundary, which is exactly the burst an attacker uses.

### The idempotency lifecycle

An idempotency key is a client-generated identifier for one logical operation. The server stores it with three pieces: a hash of the request body, the response status and body, and the outcome.

```mermaid title="Retry with an idempotency key"
sequenceDiagram
  participant C as Mobile client
  participant A as Orders API
  participant D as PostgreSQL
  C->>A: POST orders with Idempotency-Key k1
  A->>D: INSERT idempotency key k1
  D-->>A: inserted
  A->>D: create order inside transaction
  D-->>A: order o_9001
  A-->>C: 201 with order o_9001
  Note over C: network timeout, client retries
  C->>A: POST orders with Idempotency-Key k1
  A->>D: INSERT idempotency key k1
  D-->>A: unique violation, row exists
  A-->>C: stored 201 response with order o_9001
```

Four states have to be distinguishable: `in_progress`, `succeeded`, `failed`, and `key reused with a different body`. Returning `409` for the last one is what stops a client from politely corrupting its own request.

> [!WARNING]
> A retry with a fresh idempotency key is a new operation. Generate the key once per user action in the client, persist it before the first attempt, and reuse it for every retry of that action. Keys generated inside a retry loop protect nothing — this is the most common idempotency mistake in mobile clients.

## Implementation

The queue group below keeps the API fast, bounds the retries, and gives failures somewhere to go.

```ts tab="Producer" group="queue" groupTitle="BullMQ queue, worker, and depth alarm"
import { Queue } from "bullmq";
import Redis from "ioredis";

const connection = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });

export const emailQueue = new Queue("emails", { connection });

export async function enqueueWelcome(userId: string, orderId: string) {
  await emailQueue.add(
    "welcome",
    { userId, orderId },
    {
      // A deterministic job id makes a duplicate enqueue a no-op.
      jobId: `welcome:${orderId}`,
      attempts: 5,
      backoff: { type: "exponential", delay: 1_000 },
      removeOnComplete: 1_000,
      removeOnFail: 5_000,
    }
  );
}
```

```ts tab="Worker" group="queue"
import { Worker } from "bullmq";
import Redis from "ioredis";

const connection = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });

export const emailWorker = new Worker(
  "emails",
  async (job) => {
    // The handler must be idempotent: this job can run twice.
    await sendWelcomeEmail(job.data.userId, job.data.orderId);
  },
  {
    connection,
    concurrency: 20,
    // Global cap so the provider does not rate-limit us into failures.
    limiter: { max: 100, duration: 1_000 },
  }
);

emailWorker.on("failed", (job, error) => {
  // After the final attempt, BullMQ keeps the job in the failed set.
  console.error(JSON.stringify({ jobId: job?.id, name: job?.name, error: String(error) }));
});
```

```ts tab="Backpressure" group="queue"
import { emailQueue } from "./queue";

const MAX_DEPTH = 5_000; // about five minutes of work at 20 jobs/s

export async function enqueueOrShed(userId: string, orderId: string) {
  const counts = await emailQueue.getJobCounts("wait", "active", "delayed");
  const depth = counts.wait + counts.active + counts.delayed;

  if (depth > MAX_DEPTH) {
    // Shed the low-value job instead of growing the queue forever.
    // The order still exists; the email is best-effort and retried by a batch job.
    return { queued: false, reason: "queue_saturated" as const };
  }

  await emailQueue.add("welcome", { userId, orderId }, { jobId: `welcome:${orderId}` });
  return { queued: true as const };
}
```

The idempotency middleware from the original lesson is kept below and paired with the NestJS equivalent. The store is a PostgreSQL table with a unique constraint, because two concurrent retries must not both proceed.

```ts tab="Express" group="idem" groupTitle="Idempotency middleware in both frameworks"
import type { NextFunction, Request, Response } from "express";
import { createHash } from "node:crypto";

export function idempotency(store: IdempotencyStore) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = req.header("Idempotency-Key");
    if (!key) return next();

    // The hash binds the key to the body, so a different body is a client bug.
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

```ts tab="PostgreSQL store" group="idem"
import { Pool } from "pg";

const db = new Pool({ connectionString: process.env.DATABASE_URL });

export const store: IdempotencyStore = {
  async get(key) {
    const { rows } = await db.query(
      `SELECT request_hash, status, body
         FROM idempotency_keys
        WHERE key = $1 AND created_at > now() - interval '24 hours'`,
      [key]
    );

    if (!rows[0]) return null;
    return { hash: rows[0].request_hash, status: rows[0].status, body: rows[0].body };
  },

  async set(key, value) {
    // ON CONFLICT keeps concurrent retries from both storing a response.
    await db.query(
      `INSERT INTO idempotency_keys (key, request_hash, status, body)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (key) DO NOTHING`,
      [key, value.hash, value.status, JSON.stringify(value.body)]
    );
  },
};
```

```ts tab="NestJS" group="idem"
import {
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { Observable, from, switchMap } from "rxjs";
import type { Request } from "express";

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly store: IdempotencyStore) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const key = req.header("Idempotency-Key");
    if (!key) return next.handle();

    const hash = createHash("sha256").update(JSON.stringify(req.body)).digest("hex");

    return from(this.store.get(key)).pipe(
      switchMap((existing) => {
        if (existing && existing.hash !== hash) {
          throw new ConflictException({ error: "idempotency_key_reused" });
        }
        if (existing) {
          // Replay the stored response instead of running the handler again.
          return from(Promise.resolve(existing.body));
        }
        return next.handle();
      })
    );
  }
}
```

The limiter group keeps the token bucket atomic in Redis, so ten API pods share one budget rather than each allowing the full rate.

```ts tab="Express" group="limit" groupTitle="Shared token bucket at the API edge"
import type { NextFunction, Request, Response } from "express";
import Redis from "ioredis";

const redis = new Redis(process.env.REDIS_URL!);

// KEYS[1] bucket key, ARGV capacity, refill per ms, now ms, cost
const TOKEN_BUCKET = `
  local capacity = tonumber(ARGV[1])
  local refill = tonumber(ARGV[2])
  local now = tonumber(ARGV[3])
  local cost = tonumber(ARGV[4])

  local bucket = redis.call("HMGET", KEYS[1], "tokens", "ts")
  local tokens = tonumber(bucket[1]) or capacity
  local ts = tonumber(bucket[2]) or now

  tokens = math.min(capacity, tokens + (now - ts) * refill)

  if tokens < cost then
    redis.call("HSET", KEYS[1], "tokens", tokens, "ts", now)
    redis.call("PEXPIRE", KEYS[1], 60000)
    return 0
  end

  redis.call("HSET", KEYS[1], "tokens", tokens - cost, "ts", now)
  redis.call("PEXPIRE", KEYS[1], 60000)
  return 1
`;

export function rateLimit(capacity = 20, perSecond = 10) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const who = req.user?.id ?? req.ip;
    const allowed = await redis.eval(
      TOKEN_BUCKET,
      1,
      `shop:rate:orders:${who}`,
      capacity,
      perSecond / 1000,
      Date.now(),
      1
    );

    if (allowed !== 1) {
      res.set("Retry-After", "1");
      return res.status(429).json({ error: "rate_limited" });
    }
    next();
  };
}
```

```ts tab="NestJS" group="limit"
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
} from "@nestjs/common";
import Redis from "ioredis";

@Injectable()
export class TokenBucketGuard implements CanActivate {
  constructor(private readonly redis: Redis) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const bucket = `shop:rate:${req.route.path}:${req.user?.id ?? req.ip}`;

    // Same TOKEN_BUCKET Lua script as the Express tab, shared from one module.
    const allowed = await this.redis.eval(
      TOKEN_BUCKET,
      1,
      bucket,
      20, // capacity: allows a short burst
      0.01, // refill: 10 tokens per second
      Date.now(),
      1
    );

    if (allowed !== 1) {
      throw new HttpException({ error: "rate_limited" }, 429);
    }
    return true;
  }
}
```

`X-RateLimit-*` and `Retry-After` headers belong on both the allowed and the rejected path; a client that knows its remaining budget does not need to guess.

## Production notes

- **Bound every queue.** Configure a maximum depth, a TTL for stale jobs, and an alarm at the depth that maps to your latency budget.
- **Give failures an owner.** A dead-letter queue with no alert and no replay tool is a slower data loss.
- **Ack after the side effect.** Acking before is at-most-once; a crash silently drops work.
- **Use deterministic job ids** so a duplicate enqueue collapses into one job.
- **Separate queues by latency class.** A 30-second PDF render must not sit in front of 200 ms welcome emails.
- **Place limits at the edge.** The gateway or CDN absorbs abuse; application servers should not spend CPU rejecting it.
- **Rate limit by the right subject.** Per user for fairness, per IP for abuse, per API key for partners, and always per endpoint — one global bucket lets a login flood exhaust checkout.
- **Count failures, not just requests.** Credential stuffing looks like normal traffic until you count failed logins.

## Bottlenecks

- **Queue depth.** Producers outrun consumers; latency grows linearly with depth.
- **Worker concurrency.** CPU, memory, or provider rate limits cap throughput per worker.
- **Provider rate limits.** The external API, not your queue, is usually the ceiling.
- **Redis throughput.** Every job is a few Redis operations; a huge queue on a shared cache instance competes with reads.
- **Retry amplification.** A failing dependency plus three retries multiplies load by four at exactly the wrong moment.
- **Large payloads.** Multi-megabyte jobs consume broker memory and slow every consumer.
- **Rate limiter hot key.** One key per IP at high cardinality, or one key for all traffic at low cardinality.
- **Idempotency table growth.** Unpruned keys bloat the table and slow the unique index.
- **Database constraint contention.** Two concurrent retries serialize on the same key; that is the point, but it costs a round trip.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Queue | Decoupling and bursts | Duplicates and eventual processing |
| Edge rate limit | Protects origin | Another dependency in the path |
| API gateway | Central policy | Single point of failure if unmanaged |
| Modular monolith | Simple transactions | Coupled deploys |
| Saga | Works across services | Compensation complexity |
| Bloom filter | Cheap negative checks | False positives |
| In-process limiter | No network hop | Per-pod budgets, not global |
| Fixed window limiter | One `INCR` | 2× burst at the boundary |
| Idempotency store | Safe retries | Write amplification and cleanup |
| At-least-once delivery | Simple and durable | Handlers must be idempotent |

## Common mistakes

- Adding a queue without a dead-letter path.
- Retrying non-idempotent writes.
- Rate-limiting inside the database.
- Splitting into microservices before defining boundaries.
- Using a bloom filter as authoritative storage.
- Acking a job before the side effect completes.
- Setting a per-pod rate limit and expecting a global limit.
- Generating an idempotency key inside the retry loop.
- Leaving an unbounded queue and discovering it as an OOM kill.
- Retrying a permanent failure — a `400` from a provider — five times.

## Metrics to watch

- Queue depth, oldest-job age, and enqueue versus dequeue rate.
- Job success, retry, and dead-letter rates per queue and job name.
- Worker concurrency utilization and job duration p50/p95/p99.
- `429` rate by endpoint and subject, plus the ratio of limited to served requests.
- Token bucket rejections versus capacity at the edge.
- Idempotency key collisions, `409` rate, and replay hits.
- Time from enqueue to side effect, not just handler duration.
- Database connection pool saturation on the idempotency store.

## Key takeaways

- Queues decouple work but require idempotency and dead-letter handling.
- Rate limit at the edge and return actionable retry headers.
- Idempotency keys plus unique constraints make retries safe.
- Prefer sagas over distributed transactions for cross-service workflows.
- Backpressure is a queue of bounded size plus an honest rejection path.
- Token bucket allows bursts; fixed window allows a double burst at the boundary.

## Next

Read [SQL query patterns](/topics/sql-query-patterns) to query the data these systems store.
