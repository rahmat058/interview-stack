---
title: Slow APIs
summary: Profile before optimizing, separate queue time from execution time, and fix the real bottleneck instead of guessing.
difficulty: intermediate
topic: slow-apis
catalogTracks: [backend-system-design]
tags: [scenario, performance, profiling, apm, bottleneck, express]
objectives:
  - Break request latency into queue, application, and dependency time
  - Use traces and flame graphs to locate the bottleneck
  - Fix the dominant cost instead of adding random caches
  - Add an SLO and alerting so the regression is visible
---

## Overview

"Slow APIs" is a symptom, not a cause. A p99 of 3 seconds can come from a saturated connection pool, one slow database query, a synchronous external call, a blocking loop, or a queue backlog. The fix is to measure the time budget, not to add a cache reflexively.

## Symptom

Users report that requests take seconds. Dashboards show p95 and p99 climbing while CPU may be low, normal, or pegged. Some endpoints are slow for everyone, others only for a subset of users or payload sizes.

## Diagnose first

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

Measure each segment independently. If time is spent waiting for a pool connection, the application is fine and the pool or database is saturated. If a span inside the request is long, inspect that span.

## Evidence to collect

- Distributed traces with span durations for the slow endpoint.
- CPU profile or flame graph for synchronous requests.
- Database `pg_stat_statements` and slow-query logs.
- Connection-pool wait time and active connections.
- External dependency latency and error rate.
- Event-loop delay and garbage-collection pauses.

```ts title="express/timing.middleware.ts"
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

## Common root causes

| Cause | Evidence | Fix |
| --- | --- | --- |
| N+1 queries | Many short DB spans per request | Batch or join |
| Missing index | Sequential scan in `EXPLAIN` | Add the right index |
| Pool exhaustion | Long pool wait, low CPU | Pool sizing, query tuning, PgBouncer |
| Synchronous external call | Long HTTP span | Timeout, async, cache |
| Blocking CPU loop | High CPU, event-loop delay | Worker thread or algorithm fix |
| Oversized payload | Large serialization span | Pagination and projections |
| Queue backlog | Long queue wait before handler | Scale workers or shed load |

## Fix

Start with the dominant segment. If it is a database query, fix the query or index. If it is an external dependency, add a timeout, circuit breaker, and async path. If it is CPU work, move it off the request path.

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

Do not add a cache until you know the read is expensive and tolerates staleness. A cache in front of a slow join hides the problem and doubles the invalidation surface.

## Prevention

- Define an error budget and a p99 SLO per endpoint.
- Alert on the SLO burn rate, not only raw latency.
- Keep a trace sample for every slow request.
- Review query plans for new endpoints before launch.
- Load-test the endpoint with realistic payload sizes.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Add cache | Fast wins on hot reads | Staleness and invalidation |
| Add index | Fixes read cost | Write amplification |
| Async external call | Removes dependency from request path | More states to reconcile |
| Bigger pool | Absorbs bursts | Hides slow queries and overloads DB |
| Worker thread | Keeps event loop free | Serialization and lifecycle |

## Key takeaways

- Profile first; the bottleneck is usually not where you guessed.
- Split latency into queue, application, dependency, and serialization.
- Fix the dominant segment, then re-measure.
- Add an SLO so the next regression is caught early.

## Next

Read [Slow queries](/topics/slow-queries) for the most common database-side cause.
