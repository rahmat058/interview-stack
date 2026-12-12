---
title: Slow APIs
summary: Turn a vague p99 regression into a segment budget — queue, application, dependency, serialization — then fix the dominant segment instead of adding a cache.
difficulty: intermediate
topic: slow-apis
catalogTracks: [backend-system-design]
tags: [scenario, performance, profiling, apm, bottleneck, express, nestjs, latency]
objectives:
  - Break request latency into queue, application, dependency, and serialization time
  - Use traces and flame graphs to locate the bottleneck
  - Fix the dominant cost instead of adding random caches
  - Add an SLO and alerting so the regression is visible
  - Recognize when a pool connection held across network I/O turns one slow endpoint into an outage
---

## Overview

Threadline is a made-to-order apparel marketplace. Sellers publish designs, buyers place made-to-measure orders, and the platform releases limited "drops" every Thursday at 12:00 UTC. The API is a Node.js fleet: Express for checkout and orders, NestJS for catalog and search, six 4 vCPU nodes behind two Nginx edge nodes. PostgreSQL holds orders and inventory, MongoDB holds reviews, Redis holds sessions and the product cache. Baseline traffic is about 900 req/s; the Thursday drop pushes it to 4,200 req/s for roughly eleven minutes.

On 2026-03-12 the drop started on time. Within six minutes `GET /v1/orders` went from p99 310 ms to p99 4.1 s. CPU on all six API nodes stayed between 20 and 24 percent. Nginx logged 4,100 `499`s and a matching rise in `504`s. The endpoint the support queue actually complained about was `GET /v1/products`, which nobody had touched in months.

The cause was a points badge added three weeks earlier. Rendering the orders list called the loyalty service synchronously with no client timeout, and the handler still held its PostgreSQL pool connection while awaiting that call. The fleet had 6 × 20 = 120 pooled connections against a primary configured with `max_connections = 200`. A 26-second stall on the loyalty side meant each connection was held for 26 seconds, which caps the whole pool at 120 ÷ 26 ≈ 4.6 queries per second. The drop was sending about 380 req/s to `/v1/orders`. Every other endpoint that shared the pool then queued behind it, which is why the unrelated product page looked like the victim.

The team's first instinct was a Redis cache in front of the orders list. It shipped on the Friday, raised the hit ratio to 6 percent — the endpoint is cursor-paginated, so every page is a different key — and left p99 at 3.9 s. The cache was masking nothing, because the expensive segment was a network wait, not a query. This lesson is the method they should have used first.

## What a latency budget solves — and what it does not solve

A segment budget is an accounting device. It splits the wall-clock time of one request into named buckets that a human can act on, and it makes the split visible on every request rather than only during an incident.

| A segment budget solves | Why it matters in production |
| --- | --- |
| Attributes latency to a segment you own | You stop arguing about which team's code is slow |
| Separates queue and pool wait from execution | A 4 s request with 20 ms of query time is a capacity bug, not a query bug |
| Exposes dependency cost per route | The loyalty call was invisible until it was a span with a name |
| Makes event-loop stalls measurable | CPU-bound handlers look identical to slow I/O in a request log |
| Turns an SLO into a per-route number | Error budgets and burn-rate alerts need a route-level denominator |
| Shows the payload-shape tail | p99 hides 40 MB JSON responses that only 0.4 percent of users request |
| Survives dependency changes | A span tree keeps working when a library or vendor changes |

| A segment budget does not solve | What to reach for instead |
| --- | --- |
| Make slow code fast | Algorithm and query work; the budget only locates the work |
| See inside a system you never instrumented | OpenTelemetry propagation at the dependency, or trusting its own metrics |
| Prove the fix worked under load | A load test with production-shaped traffic and payload distribution |
| Distinguish two equally slow segments by importance | Traffic-weighted totals, not per-segment percentiles |
| Catch contention outside the request | Pool, disk, and kernel metrics; the request view cannot see the queue it never entered |
| Replace an SLO | Percentile targets with an error budget and an owner |
| Detect a regression before users do | Synthetic probes on the critical journey |

> [!INFO]
> Do not add percentiles across segments. p99 of the query plus p99 of the dependency plus p99 of serialization overestimates route p99 badly, because the worst query and the worst dependency rarely happen on the same request. Use the span tree of the slow request, or compute the route percentile from total durations and then look at segment *medians* and *shares* to see where the time is.

## Symptom

Users report that requests take seconds. Dashboards show p95 and p99 climbing while CPU may be low, normal, or pegged. Some endpoints are slow for everyone, others only for a subset of users or payload sizes.

The 2026-03-12 incident had a distinctive shape worth memorizing:

| Elapsed | Signal | Reading |
| --- | --- | --- |
| 12:00 | Traffic 900 → 3,400 req/s | Expected drop ramp |
| 12:04 | `/v1/orders` p99 310 ms → 1,800 ms | First real symptom |
| 12:06 | Node CPU flat at 22 percent | Not a CPU problem |
| 12:06 | `pg` pool `waitingCount` pinned at 20 on every node | Pool exhaustion, not database slowness |
| 12:07 | `/v1/products` p99 4.1 s, no code change | Collateral damage through a shared resource |
| 12:09 | Nginx `499` count 4,100, `504` count 640 | Clients and the edge gave up before the app did |
| 12:31 | Loyalty service recovers, p99 falls to 260 ms | Cause confirmed as external, blast radius confirmed as internal |

Low CPU with high latency is the single most useful combination in this incident: it means the fleet is waiting, and waiting is either queue time or dependency time.

## How it works

Total request time decomposes into segments that fail for different reasons:

```text
t_total = t_edge + t_accept + t_pool_wait + t_app_cpu + t_dependency + t_serialize + t_writeback
```

- **`t_edge`** is time inside Nginx: TLS, buffering, and waiting for upstream headers. Nginx reports it as `request_time` minus `upstream_response_time`.
- **`t_accept`** is the gap between the kernel accepting the TCP connection and a Node process reading it. It grows when every process is busy or the listen backlog is full.
- **`t_pool_wait`** is the time a handler waits for a database or HTTP client connection. It is the most frequently missed segment, because it usually is not wrapped in a span by default.
- **`t_app_cpu`** is handler work: validation, template rendering, `JSON.stringify`, synchronous crypto, and GC pauses scheduled inside the request.
- **`t_dependency`** is the sum of every downstream wait, including waits that run sequentially. Two 300 ms calls awaited one after another cost 600 ms even if each is healthy.
- **`t_serialize`** is building the response body. A 40 MB array of order lines costs real time and real memory here.
- **`t_writeback`** is writing bytes to a slow client, which Nginx buffering usually absorbs.

The second mechanism that matters is Little's law, because it converts a stall into a throughput ceiling:

```text
concurrency = throughput × latency
```

At 4.1 s and 4,200 req/s the fleet needed roughly 17,000 concurrent requests in flight. It had 120 database connections and about 6 × 4 = 24 event-loop threads. The pool, not the CPU, was the binding constraint: 120 slots ÷ 26 s hold time ≈ 4.6 queries per second. Arithmetic like that is what tells you a timeout is a capacity control, not a nicety.

```mermaid title="Where request time goes"
flowchart LR
  Client[Client] --> Queue[Queue and connection wait]
  Queue --> App[Application code]
  App --> Dep[Dependencies]
  Dep --> DB[(Database)]
  Dep --> Ext[External APIs]
  App --> Serialize[Serialization]
  Serialize --> Response[Response]
```

```mermaid title="How one slow dependency exhausted the pool"
sequenceDiagram
  participant C as Mobile client
  participant N as Nginx edge
  participant A as Orders handler
  participant P as PostgreSQL pool
  participant L as Loyalty service
  C->>N: GET /v1/orders
  N->>A: Proxy request
  A->>P: Checkout connection
  P-->>A: Connection granted
  A->>P: SELECT orders for user
  P-->>A: 20 rows
  A->>L: GET points with no timeout
  Note over L: Stalls for 26 seconds
  Note over A: Pool connection still checked out
  C-->>N: Client gives up at 10s
  N-->>N: Logs 499
  Note over P: 120 slots times 26s means about 4.6 requests per second
```

## Diagnose first

Measure each segment independently. If time is spent waiting for a pool connection, the application is fine and the pool or database is saturated. If a span inside the request is long, inspect that span. Never start with the segment you can change most easily; start with the segment that owns the largest share.

## Evidence to collect

- Distributed traces with span durations for the slow endpoint, and the span tree of the single slowest request in the window.
- CPU profile or flame graph for synchronous requests.
- Database `pg_stat_statements` and slow-query logs.
- Connection-pool wait time and active connections, sampled per process, not per node.
- `pg_stat_activity` rows in state `idle in transaction`, which is exactly what a held connection looks like.
- External dependency latency and error rate, plus its timeout and retry configuration.
- Event-loop delay and garbage-collection pauses.

The instrumentation that makes the rest of the investigation possible should run on every request but stay cheap. The tabs below show what most services start with, then the same idea done properly in each framework.

```ts tab="Baseline" group="slowapis-instrument" groupTitle="Instrumentation that can be trusted on every request"
// Starts as this, which is correct but tells you nothing about where the time went.
export function timing(req: Request, res: Response, next: NextFunction) {
  const start = performance.now();
  res.on("finish", () => {
    const duration = performance.now() - start;
    logger.info({
      route: req.route?.path ?? req.path,
      method: req.method,
      status: res.statusCode,
      durationMs: Math.round(duration),
    });
  });
  next();
}
```

```ts tab="Express" group="slowapis-instrument"
import { performance } from "node:perf_hooks";

// One request, one mutable budget. Attach it to the request so handlers and
// the repository layer can add their own segments without threading arguments.
export type Budget = {
  poolWaitMs: number;
  dbMs: number;
  httpMs: number;
  serializeMs: number;
};

export function timing(req: Request, res: Response, next: NextFunction) {
  const start = performance.now();
  const budget: Budget = { poolWaitMs: 0, dbMs: 0, httpMs: 0, serializeMs: 0 };
  (req as Request & { budget: Budget }).budget = budget;

  res.on("finish", () => {
    const totalMs = performance.now() - start;
    logger.info({
      requestId: req.headers["x-request-id"],
      route: req.route?.path ?? req.path,
      method: req.method,
      status: res.statusCode,
      totalMs: Math.round(totalMs),
      // Named segments are the whole point: they turn a duration into an answer.
      poolWaitMs: Math.round(budget.poolWaitMs),
      dbMs: Math.round(budget.dbMs),
      httpMs: Math.round(budget.httpMs),
      serializeMs: Math.round(budget.serializeMs),
      // Everything the named segments do not explain. Following this number
      // finds the segment you forgot to instrument.
      unaccountedMs: Math.round(
        totalMs - budget.poolWaitMs - budget.dbMs - budget.httpMs - budget.serializeMs
      ),
    });
  });

  next();
}

// The pool wrapper is where poolWaitMs comes from. `pg` exposes the queue
// length, but only wrapping connect() tells you how long this request waited.
export async function withConnection<T>(
  req: Request,
  pool: Pool,
  work: (client: PoolClient) => Promise<T>
): Promise<T> {
  const queued = performance.now();
  const client = await pool.connect();
  (req as Request & { budget: Budget }).budget.poolWaitMs += performance.now() - queued;
  try {
    return await work(client);
  } finally {
    client.release();
  }
}
```

```ts tab="NestJS" group="slowapis-instrument"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { performance } from "node:perf_hooks";
import { Observable, tap } from "rxjs";

@Injectable()
export class TimingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(TimingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const start = performance.now();
    const http = context.switchToHttp().getRequest();
    const requestId = http.headers["x-request-id"];

    return next.handle().pipe(
      tap(() => {
        // `tap` runs after the handler resolves, so the duration includes the
        // controller, the service, and every awaited dependency inside them.
        this.logger.log({
          requestId,
          route: context.getHandler().name,
          totalMs: Math.round(performance.now() - start),
        });
      })
    );
  }
}
```

## Common root causes

| Cause | Evidence | Fix |
| --- | --- | --- |
| N+1 queries | Many short DB spans per request | Batch or join |
| Missing index | Sequential scan in `EXPLAIN` | Add the right index |
| Pool exhaustion | Long pool wait, low CPU, `idle in transaction` | Pool sizing, query tuning, PgBouncer |
| Connection held across I/O | `idle in transaction` while a HTTP span is open | Release before the network call |
| Synchronous external call | Long HTTP span | Timeout, async, cache |
| Blocking CPU loop | High CPU, event-loop delay | Worker thread or algorithm fix |
| Oversized payload | Large serialization span | Pagination and projections |
| Queue backlog | Long queue wait before handler | Scale workers or shed load |
| Retry storm | Retry count above baseline, 5xx from a dependency | Retry budget with jitter and a cap |

## Fix

Start with the dominant segment. If it is a database query, fix the query or index. If it is an external dependency, add a timeout, circuit breaker, and async path. If it is CPU work, move it off the request path. If it is pool wait, first ask what is holding the connection.

```ts title="express/profile-endpoint.ts"
router.get("/orders", async (req, res, next) => {
  const started = performance.now();
  try {
    const orders = await ordersRepository.listForUser(req.user.id, {
      limit: 20,
      projection: ["id", "status", "totalMinor", "createdAt"],
    });
    const queryMs = performance.now() - started;
    logger.info({ route: "/orders", queryMs, count: orders.length });
    res.json(orders);
  } catch (error) {
    next(error);
  }
});
```

That handler is fine. The incident version of it was not, and the difference is a single `await` placed inside a checked-out connection. The tabs below are the before and after from the postmortem.

```ts tab="Before" group="slowapis-fix" groupTitle="The orders list before and after the postmortem"
router.get("/v1/orders", async (req, res, next) => {
  const client = await pool.connect(); // checked out for the whole handler
  try {
    const { rows } = await client.query(
      `SELECT id, status, total_minor, created_at
         FROM orders
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [req.user.id]
    );

    // Added three weeks before the incident: a points badge.
    // No timeout, and the pool connection above is still checked out.
    const points = await fetch(`${process.env.LOYALTY_URL}/points/${req.user.id}`);

    res.json(rows.map((order) => ({ ...order, pointsBadge: points })));
  } finally {
    client.release();
  }
});
```

```ts tab="After — Express" group="slowapis-fix"
router.get("/v1/orders", async (req, res, next) => {
  try {
    // pool.query checks out and releases internally, so no connection is held
    // across anything except this statement.
    const { rows } = await pool.query(
      `SELECT id, status, total_minor, created_at
         FROM orders
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [req.user.id]
    );

    // Cosmetic enrichment is optional and bounded. A failure here must never
    // turn a 200 into a 500, and it must never cost the pool a connection.
    const points = await loadPointsBadge(
      req.user.id,
      req.headers["x-request-id"] as string
    );

    res.json(rows.map((order) => ({ ...order, pointsBadge: points })));
  } catch (error) {
    next(error);
  }
});

// 250 ms is a budget decision, not an accident: the orders list p99 SLO is
// 400 ms and the query already owns about 60 ms of it.
async function loadPointsBadge(
  userId: string,
  requestId: string
): Promise<number | null> {
  try {
    const response = await fetch(`${process.env.LOYALTY_URL}/points/${userId}`, {
      signal: AbortSignal.timeout(250),
      headers: { "x-request-id": requestId },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { points: number };
    return body.points;
  } catch {
    // Timeout, reset, or a 5xx all degrade the same way: no badge.
    return null;
  }
}
```

```ts tab="After — NestJS" group="slowapis-fix"
import { Injectable, Logger } from "@nestjs/common";
import { HttpService } from "@nestjs/axios";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { catchError, firstValueFrom, of, timeout } from "rxjs";

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    private readonly http: HttpService
  ) {}

  async listForUser(userId: string) {
    // The repository owns the connection for the length of this query only.
    const rows = await this.orders
      .createQueryBuilder("order")
      .where("order.userId = :userId", { userId })
      .orderBy("order.createdAt", "DESC")
      .limit(20)
      .getMany();

    const points = await this.pointsBadge(userId);
    return rows.map((order) => ({ ...order, pointsBadge: points }));
  }

  private async pointsBadge(userId: string): Promise<number | null> {
    const url = `${process.env.LOYALTY_URL}/points/${userId}`;
    try {
      const { data } = await firstValueFrom(
        this.http.get<{ points: number }>(url).pipe(
          timeout(250),
          // Degrade instead of failing the whole list.
          catchError((error) => {
            this.logger.warn({ msg: "loyalty badge degraded", url, error: error.message });
            return of({ data: { points: null } });
          })
        )
      );
      return data.points;
    } catch {
      return null;
    }
  }
}
```

Four properties make the fixed version safe, and none of them is a cache:

1. No connection is checked out while a network call is in flight, so a stalled dependency cannot starve unrelated endpoints.
2. Every external call has a timeout shorter than the route budget, and the timeout is enforced with `AbortSignal` rather than a `Promise.race` that leaves the socket open.
3. Enrichment failure degrades the payload instead of failing the request.
4. The degradation is logged with a name, so the next incident has a graph.

Do not add a cache until you know the read is expensive and tolerates staleness. A cache in front of a slow join hides the problem and doubles the invalidation surface. In this incident the cache would have hidden nothing at all, because the expensive segment was a wait, not a read.

## Production notes

- **Derive timeouts top-down.** Set the route SLO first (400 ms for the orders list), then allocate: 250 ms for optional enrichment, 150 ms for the database statement, leaving the remainder for framework overhead. Nginx `proxy_read_timeout` should sit above the route budget, not below it.
- **Set `statement_timeout` and `idle_in_transaction_session_timeout` on the application role.** Together they convert a forgotten `client.release()` and a runaway query into a fast error instead of a pool outage.
- **Separate pools per workload.** Requests, background jobs, and migrations should not compete for the same 20 connections. A worker pool that can starve the API is a single point of failure disguised as a configuration value.
- **Put a pooler in front of the primary** when node count times pool size approaches `max_connections`. PgBouncer in transaction mode multiplies the connection budget without multiplying backend processes, at the cost of session-level features.
- **Tail-sample traces.** Keeping every trace is unaffordable; keeping every trace slower than 1 s is not. Tail sampling on duration and error is what makes a postmortem possible without a 3 percent head sample that misses the rare slow request.
- **Bound concurrency, not just latency.** A semaphore per dependency turns an overload into a queue with a known length instead of an unbounded fan-out.
- **Test the degraded path.** Kill the loyalty service in staging and confirm the orders list still returns 200 with no badge and no pool growth.

> [!WARNING]
> Retries are load amplifiers. During the Threadline incident the mobile client retried three times and the loyalty client retried twice, so one slow call became six requests against a service that was already stalling. Add a retry budget and jittered backoff, never retry inside a request that already exceeded its budget, and only retry operations that are idempotent. A circuit breaker that fails fast is usually worth more than the retries it replaces.

## Bottlenecks

- **Connection-pool saturation.** The queue is invisible unless you instrument `connect()`. The tell is `waitingCount` at its maximum with low CPU and `idle in transaction` sessions on the server.
- **Event-loop delay.** One synchronous `JSON.stringify` over 20 MB, a `bcrypt` call with a high cost factor, or a large regex pins the loop. The tell is a p99 gap between the handler span and the sum of its children.
- **Dependency fan-out.** Ten sequential 40 ms calls cost 400 ms. The tell is a long request with a wide, shallow span tree.
- **Serialization and payload size.** The tell is a route whose p99 tracks response bytes rather than row count.
- **Accept queue and socket limits.** The tell is connection errors under load with idle CPU, and `somaxconn`/backlog counters in the kernel.
- **GC pauses.** Large short-lived object graphs, such as 40 MB response arrays, cause pauses that show up as simultaneous slow requests across unrelated routes.
- **Lock contention.** Row or advisory locks turn many fast requests into a few slow ones. The tell is a small number of requests with high wait time and a flat throughput ceiling.

## Prevention

- Define an error budget and a p99 SLO per endpoint.
- Alert on the SLO burn rate, not only raw latency.
- Keep a trace sample for every slow request.
- Review query plans for new endpoints before launch.
- Load-test the endpoint with realistic payload sizes.
- Require a timeout and a degradation path for every new outbound call in review.
- Add a lint rule or test that fails when a `pool.connect()` block contains an `await` on a non-database promise.
- Put the critical journey behind a synthetic probe that runs every 30 seconds from outside the network.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Add cache | Fast wins on hot reads | Staleness and invalidation |
| Add index | Fixes read cost | Write amplification |
| Async external call | Removes dependency from request path | More states to reconcile |
| Bigger pool | Absorbs bursts | Hides slow queries and overloads DB |
| Worker thread | Keeps event loop free | Serialization and lifecycle |
| Short dependency timeout | Bounds blast radius | More degraded responses |
| Circuit breaker | Fails fast under dependency failure | Recovery logic and tuning |
| Separate pools | Isolates workloads | More configuration and idle connections |
| Tail-based trace sampling | Keeps the interesting traces | Collector cost and pipeline complexity |

## Common mistakes

- Reaching for a cache before splitting the latency budget, so the real segment stays unfixed.
- Logging only total duration, which cannot distinguish a queue from a slow query.
- Measuring pool wait per node instead of per process, so one starved worker hides behind five healthy ones.
- Holding a database connection across an HTTP call, a file read, or an `await` on a queue publish.
- Using `Promise.race` for timeouts, which abandons the request but leaves the socket and the server work running.
- Setting a dependency timeout above the route SLO, so the request is already useless when the call returns.
- Turning an optional enrichment failure into a 500.
- Sizing the pool on average latency rather than p99 hold time.
- Scaling the application tier when the bottleneck is the database connection budget.
- Forgetting that retries multiply load on the service that is already failing.

## Metrics to watch

- Route p50, p95, p99 and the SLO burn rate per endpoint.
- Pool wait time histogram and `waitingCount` per process.
- `pg_stat_activity` count in `idle in transaction`, with the oldest transaction age.
- Dependency span p99 and error rate, per dependency and per route.
- Event-loop delay p99 and GC pause time per process.
- Nginx `upstream_header_time` versus `request_time`, plus `499` and `504` rates.
- Retry count and circuit-breaker state transitions per dependency.
- Response bytes p99 per route, which catches payload regressions before users do.

## Key takeaways

- Profile first; the bottleneck is usually not where you guessed.
- Split latency into queue, application, dependency, and serialization.
- Fix the dominant segment, then re-measure.
- A pool connection held across network I/O converts one slow dependency into a fleet-wide outage.
- Little's law turns a stall into a throughput ceiling you can compute in your head.
- Timeouts and degradation paths are capacity controls, not polish.
- Add an SLO so the next regression is caught early.

## Next

Read [Slow queries](/topics/slow-queries) for the most common database-side cause, or [Nginx in production](/topics/nginx-in-production) for the edge timings that separate the application from the network.
