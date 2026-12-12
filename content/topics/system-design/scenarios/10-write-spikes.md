---
title: Write spikes
summary: Absorb bursts in a durable queue, return 202 with a job id, make consumers idempotent and bounded, and apply backpressure when the queue fills instead of letting the database absorb the spike.
difficulty: intermediate
topic: write-spikes
catalogTracks: [backend-system-design]
tags: [scenario, queue, messaging, backpressure, idempotency, workers, bullmq, dlq]
objectives:
  - Recognize bursts that do not fit synchronous request handling
  - Convert a write burst into an accepted job with a durable queue
  - Make consumers idempotent, bounded, and safe to retry
  - Apply backpressure and route poison messages to a dead-letter queue
---

## Overview

`promo.shop.example.com` runs flash sales for the marketplace. Baseline order creation is 300 writes per second. At 10:00:00 on the biggest sale of the year, 180,000 shoppers pressed "Buy now" within the first minute and order writes jumped to 12,400 per second for 90 seconds — a 41x spike on a path that had been sized for 3x.

The write path was a single synchronous transaction: insert the order, insert the items, decrement inventory, and create a payment intent. At roughly 25 ms per transaction, 12,400 writes per second needs about 310 concurrent transactions; the pool had 40 connections. Requests queued, p99 crossed 14 s, the load balancer timed out at 30 s, and clients retried. About 1,800 duplicate orders were created, because the retry re-ran the same insert with no idempotency key. The inventory row for the hottest SKU serialized every one of those transactions behind a row lock.

Nothing about that burst was out of capacity for the system as a whole: the database could do 3,000 order writes per second comfortably, and 1.1 million orders arrived over 90 seconds. The system needed to accept them at 12,400/s and write them at 3,000/s. That is a queue with a bounded drain rate, an honest `202 Accepted`, and an idempotent consumer — not a bigger connection pool.

## Symptom

- Write latency spikes at predictable times: a sale, a newsletter, a nightly import, a batch job opening.
- Timeouts climb, the connection pool saturates, and queue time (not execution time) dominates the latency budget.
- Retries amplify the load, and duplicate rows or duplicate side effects appear in exactly the burst window.
- After the spike, everything returns to normal, which makes the problem look like a capacity blip rather than a design gap.
- Error rates spike in dependent services — payment, email, inventory — because the burst is forwarded, not absorbed.

## Diagnose first

Establish the burst shape first: peak rate, burst duration, total work, and the drain rate the database can sustain.

```mermaid title="Accept at 12,400 per second, write at 3,000 per second"
flowchart TD
  S[180k shoppers at 10:00:00] --> API[Order API]
  API --> V{Stock check in Redis}
  V -->|sold out| M[409 out of stock]
  V -->|available| E[Enqueue order job]
  E --> A[202 with job id]
  E --> Q[(Durable queue 1.1M jobs)]
  Q --> W1[Worker with concurrency 8]
  Q --> W2[Worker with concurrency 8]
  W1 --> DB[(PostgreSQL at 3000 writes per second)]
  W2 --> DB
  W1 --> DLQ[(Dead letter queue)]
  Q --> ST[Status endpoint for the client]
```

Evidence to collect:

- Peak requests per second and peak *committed writes* per second, separately. The gap is the buffer you need.
- Burst duration and total work, so you can compute drain time: 1.1M jobs at 3,000/s is about six minutes after the burst ends.
- The business time budget: an order confirmation email can be six minutes late; a payment authorization cannot.
- Database commit latency and pool saturation during the burst, to find the real sustainable drain rate.
- Retry counts and duplicate detection during the last spike, which reveal whether the write path is idempotent.
- Which side effects must happen inline (stock reservation, payment) and which can be asynchronous (email, analytics, loyalty points).
- Available queue capacity and what happens at the limit. An unbounded queue is a delayed outage, not a buffer.

The drain-rate number is the one that shapes the design. If the consumers can only write 3,000 order rows per second and the burst delivers 12,400 per second for 90 seconds, the queue has to hold about 850,000 jobs at peak and the queue age must stay inside the business budget. Being explicit about that math is what turns "add a queue" into an actual plan.

## What a queue does — and what it does not do

A queue is a durable buffer between acceptance and processing. It converts a rate problem into a latency problem, which is usually a much cheaper problem to have.

| A queue does | Why it matters |
| --- | --- |
| Decouples acceptance from processing rate | The API answers in milliseconds while the database works at its own pace |
| Survives a consumer restart | Jobs stay in the queue until acknowledged |
| Absorbs predictable and unpredictable bursts | A sale and a nightly import use the same mechanism |
| Retries failures with backoff | Transient errors do not become lost work |
| Isolates priorities | Payment capture is not blocked behind analytics events |
| Captures poison messages | A DLQ turns an infinite retry loop into a reviewable queue |
| Makes load shedding explicit | A bounded queue gives you a defined rejection point |

| A queue does not do by itself | Use instead |
| --- | --- |
| Increase total database throughput | Batching, fewer indexes, then sharding |
| Guarantee exactly-once delivery | An idempotent consumer keyed by a job id |
| Preserve order across partitions | One queue per key, or a partitioned consumer |
| Give immediate read-after-write consistency | An optimistic UI, a status endpoint, or an inline path for the critical part |
| Fix a slow job | A faster query or a smaller unit of work |
| Absorb an unbounded backlog | Backpressure, bounded queues, and admission control |
| Replace a rate limiter for abuse | Per-key limits at the edge |
| Make retries safe for non-idempotent side effects | Idempotency keys sent to the payment provider |

> [!INFO]
> Most queues deliver at-least-once. That is a design constraint, not a bug: a worker can crash after committing the write but before acknowledging the job, so the retry re-runs the handler. The only reliable answer is an idempotent handler — a unique job id, a unique constraint, and an upsert.

## How it works

### The write path, split in two

The synchronous path keeps only what must be immediate: authentication, validation, a stock check against a fast store, and the decision to accept. Everything that touches the database more than once — order rows, items, payment intent, email, analytics — becomes a job.

Three details make this honest rather than a sleight of hand:

- **The acceptance must be durable.** `202 Accepted` is a promise that the work will be attempted. Enqueue before responding, and fail the request if the enqueue fails.
- **The client needs a way to observe progress.** A `jobId` returned in the body, plus `GET /orders/{jobId}/status` or a webhook, closes the loop.
- **The critical parts must not be deferred.** If stock is not reserved at acceptance time, the sale oversells. Reserve in Redis with an atomic decrement and reconcile to the database asynchronously, with a compensating release for failed orders.

### Delivery semantics and acknowledgement

A consumer receives a job, does the work, then acknowledges it. If it dies in between, the queue redelivers after a visibility timeout. That means:

- Every handler must be safe to run twice.
- A handler must not acknowledge before the side effect is durable.
- A job that fails deterministically must be retried a bounded number of times and then moved to a DLQ, or it will be redelivered forever and starve real work.

### Backpressure

A queue only helps while it can hold work. When the queue reaches its limit you have exactly two honest options: reject new work, or accept it and take longer than the business allows. Choose rejection:

- Bound the queue and return `503` with `Retry-After` when it is full. `503` is truthful — the service cannot take the work right now.
- Prefer `429` for per-client rate limiting; `503` for system-wide saturation.
- Scale consumers on queue depth and queue age, not CPU. A CPU-idle consumer waiting on a database lock is still not draining.
- Separate priority queues so urgent work is not stuck behind a million-row import.

```mermaid title="One burst, three phases"
sequenceDiagram
  participant C as Clients
  participant A as Order API
  participant Q as Queue
  participant W as Workers
  participant D as PostgreSQL
  C->>A: 12400 order requests per second
  A->>Q: enqueue one job per request
  A-->>C: 202 with job id
  Note over Q: Depth climbs to 850k in 90 seconds
  Q->>W: Deliver at 3000 jobs per second
  W->>D: Idempotent upsert per order
  Note over Q: Depth falls to zero in about six minutes
  W-->>Q: Acknowledge after commit
```

## Fix

Move the durable work behind a queue, bound the queue, and make the consumer idempotent. The tabs show the failing synchronous path, the queue-based version, and the backpressure check, followed by the consumer before and after idempotency.

```ts tab="Naive" group="enqueue" groupTitle="Accepting a 41x burst"
// Four statements in one transaction, executed inside the request.
// At 12,400 requests per second this needs ~310 concurrent transactions.
export async function createOrder(input: NewOrder) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO orders (user_id, total_minor) VALUES ($1, $2) RETURNING id`,
      [input.userId, input.totalMinor]
    );
    const orderId = rows[0].id;

    for (const item of input.items) {
      await client.query(
        `INSERT INTO order_items (order_id, sku, quantity) VALUES ($1, $2, $3)`,
        [orderId, item.sku, item.quantity]
      );
    }

    // Every one of these serializes on the same hot inventory row.
    await client.query(
      `UPDATE inventory SET reserved = reserved + $2 WHERE sku = $1`,
      [input.items[0].sku, input.items[0].quantity]
    );

    await client.query("COMMIT");
    return { orderId };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
```

```ts tab="Queue" group="enqueue"
import { Queue } from "bullmq";

const queue = new Queue("orders", { connection: redis });

export async function acceptOrder(input: NewOrder) {
  // Deterministic job id: a client retry of the same order collapses onto
  // the same job instead of creating a second one.
  const jobId = `order:${input.id}`;

  await queue.add("order", input, {
    jobId,
    attempts: 5,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });

  // 202 is a promise: the job is durable before the client hears about it.
  return { accepted: true, jobId };
}
```

```ts tab="Backpressure" group="enqueue"
import { Queue } from "bullmq";

const queue = new Queue("orders", { connection: redis });
const MAX_WAITING = 1_500_000;

export async function acceptOrderWithBackpressure(input: NewOrder) {
  const waiting = await queue.getWaitingCount();

  if (waiting >= MAX_WAITING) {
    // The queue is full. Reject early and truthfully rather than accepting
    // work that cannot be processed inside the business window.
    const error = new Error("queue_full");
    (error as Error & { status?: number }).status = 503;
    (error as Error & { retryAfterSeconds?: number }).retryAfterSeconds = 30;
    throw error;
  }

  return acceptOrder(input);
}
```

```ts tab="Naive consumer" group="worker" groupTitle="Draining the queue idempotently"
new Worker(
  "orders",
  async (job) => {
    const rows = await parseImport(job.data);

    await db.query("BEGIN");
    try {
      for (const chunk of chunks(rows, 500)) {
        // A retry after a partial commit inserts the same rows again.
        await insertChunk(chunk);
      }
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  },
  { connection: redis, concurrency: 4 }
);
```

```ts tab="Idempotent consumer" group="worker"
new Worker(
  "orders",
  async (job) => {
    const { id, userId, totalMinor, items } = job.data;

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Natural key from the job: a redelivered job hits this constraint and
      // does nothing, so at-least-once delivery becomes an idempotent write.
      const { rows } = await client.query(
        `INSERT INTO orders (id, user_id, total_minor)
         VALUES ($1, $2, $3)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [id, userId, totalMinor]
      );

      if (!rows[0]) {
        // Already written by an earlier attempt. Acknowledge by returning.
        await client.query("COMMIT");
        return { duplicate: true };
      }

      for (const chunk of chunks(items, 500)) {
        await client.query(
          `INSERT INTO order_items (order_id, sku, quantity)
           SELECT $1, sku, quantity FROM unnest($2::text[], $3::int[]) AS t(sku, quantity)`,
          [id, chunk.map((item) => item.sku), chunk.map((item) => item.quantity)]
        );
      }

      await client.query("COMMIT");
      return { duplicate: false };
    } catch (error) {
      await client.query("ROLLBACK");
      // Throwing lets the queue retry with the configured backoff.
      throw error;
    } finally {
      client.release();
    }
  },
  { connection: redis, concurrency: 8 }
);
```

The acceptance endpoint stays small: validate, reserve stock atomically, enqueue, answer. Keep the same contract in both frameworks.

```ts tab="Express" group="endpoint" groupTitle="The 202 contract in both frameworks"
app.post("/orders", async (req, res, next) => {
  try {
    const input = orderSchema.parse(req.body);

    // Reserve stock in Redis at acceptance time so the sale cannot oversell.
    const reserved = await reserveStock(input.items);
    if (!reserved) return res.status(409).json({ error: "out_of_stock" });

    const { jobId } = await acceptOrderWithBackpressure(input);
    return res.status(202).json({ jobId, status: "queued" });
  } catch (error) {
    return next(error);
  }
});

app.get("/orders/:jobId/status", async (req, res) => {
  const job = await queue.getJob(req.params.jobId);
  if (!job) return res.status(404).json({ error: "unknown_job" });

  const state = await job.getState();
  return res.json({ jobId: req.params.jobId, state });
});
```

```ts tab="NestJS" group="endpoint"
import { Body, Controller, Get, Param, Post, Res } from "@nestjs/common";
import type { Response } from "express";

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  async create(@Body() body: NewOrder, @Res({ passthrough: true }) res: Response) {
    const input = orderSchema.parse(body);

    const reserved = await this.orders.reserveStock(input.items);
    if (!reserved) {
      res.status(409);
      return { error: "out_of_stock" };
    }

    const { jobId } = await this.orders.accept(input);
    res.status(202);
    return { jobId, status: "queued" };
  }

  @Get(":jobId/status")
  async status(@Param("jobId") jobId: string) {
    return this.orders.jobStatus(jobId);
  }
}
```

> [!WARNING]
> A queue does not create capacity. If the consumers can write 3,000 rows per second and the burst delivers 12,400 per second for 90 seconds, a queue that accepts everything converts a 90-second outage into a six-minute backlog — and into an infinite backlog if the burst outlasts the drain rate. Bound the queue, watch queue age, and shed load while shedding still means a fast rejection.

## Production notes

- Enqueue before responding and fail the request if the enqueue fails. A `202` for work that was never persisted is worse than a `500`.
- Use a deterministic job id derived from the business key (`order:<id>`), so a client retry is the same job. Do not use a random id and rely on deduplication later.
- Delete the job or mark it complete only after the database commit. Acknowledging first loses work on a crash between ack and commit.
- Size consumer concurrency from the database pool, not from CPU: `concurrency × pool per worker ≤ available connections`. Sixteen workers with concurrency 8 and a 40-connection pool means most of them wait.
- Batch inside the consumer when the write is append-only, but keep the transaction under a few hundred milliseconds and cap rows per batch.
- Separate queues by urgency: payment capture, order confirmation email, loyalty points, analytics. One queue means a slow analytics job delays revenue.
- Give every queue a DLQ with an alert on non-zero depth. A poison message that retries forever consumes capacity silently.
- Make retries honour the error class: retry timeouts and deadlocks, do not retry a validation error.
- Add jitter to backoff. Synchronized retries from thousands of jobs produce a second spike right after the first.
- Publish the processing SLA, and monitor time-to-drain after every burst so the next sale is planned, not survived.

## Bottlenecks

- **Queue broker throughput and disk.** The buffer itself becomes the bottleneck: enqueue rate, persistence fsync, and replication to broker replicas.
- **A single hot partition or queue.** Ordering per queue serializes consumers. Partition by key if you need order and scale.
- **Consumer concurrency versus the database pool.** Consumers waiting on connections look busy and drain nothing.
- **Transaction size.** Larger batches raise throughput and hold locks longer; the optimum is a few hundred rows per transaction.
- **Hot row contention.** Inventory or counter rows serialize regardless of how many workers you add.
- **Acknowledgement and visibility overhead.** Every job costs a receive and an ack; very small jobs make that overhead the dominant cost.
- **DLQ growth.** Poison messages consume consumer slots until they are quarantined.
- **Backlog age, not depth.** A million short jobs is a different problem from a thousand hour-long jobs; depth alone misleads.
- **Database locks during drain.** A six-minute catch-up competes with live traffic and can starve it if there is no priority isolation.

## Prevention

- Load-test with realistic burst shapes — 40x for 90 seconds — not a smooth ramp.
- Pre-size pools and batch sizes from the measured drain rate, and document the arithmetic.
- Monitor queue age p99, not just depth, and alert on the projected time to drain.
- Add idempotency from the first version, before the first retry exists.
- Rehearse draining a large backlog deliberately, in staging, with live traffic simulated.
- Keep a manual admission-control switch for sales and launches: a limit you can lower in seconds beats a redeploy.
- Record every burst as a postmortem input: peak rate, total work, drain time, and the number of duplicate suppressions.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Queue | Absorbs bursts, survives restarts | Eventual processing and a new dependency |
| Synchronous writes | Immediate consistency | Fragile under spikes, cascading failures |
| Larger batches | Higher throughput | Longer transactions and lock windows |
| More consumers | Faster drain | More database contention |
| Bounded queue | Defined rejection point and honest latency | Some requests rejected at peak |
| Unbounded queue | Accepts everything | Unbounded backlog and delayed outage |
| Dead-letter queue | Captures poison messages | Operational follow-up and re-drive tooling |
| Priority queues | Urgent work is never blocked | More queues and more configuration |
| Status endpoint | Client can observe progress | Extra read path and job retention |

## Common mistakes

- Enqueueing after the database write instead of before the response, so a slow database still blocks the request.
- Returning `202` for a job that was never persisted, or for a job the queue rejected.
- A random job id and no idempotency key, so every retry creates a second order.
- Acknowledging the job before the transaction commits.
- Consumers with concurrency far above the database pool, so throughput is limited by connection waits.
- One queue for payment capture, emails, and analytics.
- No DLQ, or a DLQ with no alert, so poison messages retry silently for days.
- Retrying validation errors five times with exponential backoff.
- Unbounded queue used as a substitute for capacity planning.
- Estimating drain time from queue depth alone, when the jobs have wildly different durations.
- Reserving stock asynchronously and overselling the flash sale.
- Forgetting to release the Redis stock reservation when the order job ultimately fails.

## Metrics to watch

- Enqueue rate and consumer completion rate, on the same chart. The gap is the backlog.
- Queue depth and, more importantly, queue age at p50, p95, and p99.
- Projected time to drain: depth divided by the sustained completion rate.
- Acceptance latency p99 for the `202` path, and the `503` rate when the queue is full.
- Job failure rate, retry count, and retries per job — a rising ratio means a systematic error, not noise.
- DLQ depth and the age of the oldest message.
- Duplicate suppressions per minute, which measures how often idempotency saved you.
- Database commit latency and pool saturation during drain, to confirm consumers are not starving live traffic.
- Consumer concurrency in use versus available, and time spent waiting for a connection.
- Ordering violations per key, if ordering matters for the workflow.

## Key takeaways

- Do the math first: peak rate, burst duration, total work, sustainable drain rate, and the business time budget.
- Accept fast with a durable enqueue and `202`, then let bounded consumers drain at the rate the database can take.
- At-least-once delivery is the norm; an idempotent consumer with a deterministic job id is what makes retries safe.
- Bound the queue and shed load with `503` and `Retry-After`; an unbounded queue is a delayed outage.
- Separate priorities, cap retries, and route poison messages to a DLQ with an alert.
- A queue converts a rate problem into a latency problem. Make sure the latency is acceptable to the business before shipping it.

## Next

Read [Long-running tasks](/topics/long-running-tasks) when the work is slow rather than bursty, then [Duplicate requests](/topics/duplicate-requests) for the idempotency contract in depth. For the broker choice behind this queue, continue with [Kafka and RabbitMQ](/topics/kafka-and-rabbitmq).
