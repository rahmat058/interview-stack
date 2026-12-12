---
title: Growing traffic
summary: Make the application stateless, scale horizontally behind a load balancer with real health checks, and remove shared bottlenecks before adding nodes.
difficulty: intermediate
topic: growing-traffic
catalogTracks: [backend-system-design]
tags: [scenario, scaling, horizontal-scaling, stateless, load-balancer, autoscaling, kubernetes, sessions]
objectives:
  - Identify state that prevents horizontal scaling
  - Move sessions, files, and caches to shared services
  - Add a load balancer and health checks, and drain connections on shutdown
  - Size the database connection budget before scaling the app tier
  - Scale on the right signal instead of CPU alone
---

## Overview

Threadline ran on a single 8 vCPU API node for its first two years. That was fine at 400 req/s and wrong at 1,800. In February 2026 the node hit 94 percent CPU during a Thursday drop, p99 went to 3.4 s, and 6 percent of requests failed. The obvious answer was more nodes, so the platform team raised the fleet to six 4 vCPU instances behind a load balancer.

The scaling worked, and then five separate things broke at once, none of them about CPU:

- Users were randomly logged out. Sessions lived in `express-session`'s default in-memory store, which is per process, and the new load balancer was round-robin rather than sticky. One request in six landed on a node that had never seen that session.
- Seller uploads 404'd about a third of the time, because files were written to the node's local disk.
- The login rate limiter allowed six times the intended rate, because it was an in-memory `Map` and there were now six maps.
- The abandoned-cart email job fired six times per cart. Fourteen thousand customers received duplicate emails in one evening, which is the kind of incident everyone remembers.
- The database connection budget passed 120 of 200 allowed connections at six nodes. The planned autoscale ceiling was forty nodes, which would have requested 800.

The fix took a week and it was not a scaling fix. It was a statelessness fix: sessions to Redis, uploads to object storage, rate limits to a shared store, background jobs behind a leader lock, connection count through a pooler, and a scale-out signal that reflects what actually saturates the fleet.

## What horizontal scaling solves — and what it does not solve

| Horizontal scaling solves | Why it matters in production |
| --- | --- |
| A CPU-bound node ceiling | Throughput grows roughly linearly with well-behaved nodes |
| Single-node failure | Losing one of six instances is an inconvenience, not an outage |
| Elastic capacity for a known event | Add nodes before a drop, remove them after |
| Deploy without downtime | Rolling replacement instead of a restart window |
| Blast-radius isolation | A bad request type saturates one node, not the service |
| Bluer capacity for batch work | Nightly jobs get their own pool of instances |
| Operational predictability | Instances are replaceable and identical |

| Horizontal scaling does not solve | What to reach for instead |
| --- | --- |
| Any state kept in process memory | A shared store, or a stateless token |
| Files on local disk | Object storage |
| Duplicate scheduled jobs | A leader lock, or a single scheduler that enqueues work |
| Database connection exhaustion | A pooler, smaller pools, or fewer queries |
| Contention on one hot row | Queueing, sharding, or a different data model |
| A slow query | An index; six nodes run the same slow query six times faster in total, which is worse |
| Cache stampedes | Jitter and coalescing; more nodes mean more misses |
| External rate limits | Backoff and budgeting per dependency |
| Uneven load from one tenant | Hashed routing for that tenant only, or a bigger cell for them |
| Cost | More nodes cost more; fixed shared resources are the cheap part |

> [!INFO]
> Every node multiplies everything the application keeps locally. Six nodes means six pools, six in-process caches, six rate-limit buckets, six cron schedulers, and six JVM or V8 heaps. Before a scale-out, list every piece of process-local state and ask what happens when there are forty copies of it. That list is the real checklist; replica count is the easy part.

## Symptom

Response times rise as concurrent users grow. CPU or memory on the single application node is saturated. Restarting the node causes logouts or lost uploads. Adding a second node produces inconsistent behavior.

The postmortem table from the February scale-out is a good template, because it separates "capacity" symptoms from "state" symptoms:

| Symptom | Capacity or state | Signature |
| --- | --- | --- |
| p99 rose with traffic, single node at 94 percent CPU | Capacity | p99 tracks request rate; CPU is the ceiling |
| Random logouts after adding nodes | State | 1 in 6 requests behave as anonymous |
| Uploads 404 for a third of reads | State | Failures correlate with the node that answered |
| Rate limit allowed 6× | State | Effective limit scales with replica count |
| Duplicate emails | State | Each email sent once per node |
| Database refused connections at scale | Shared bottleneck | `too many clients already` on the primary |

## How it works

A stateless service can serve any request on any node because everything it needs lives somewhere else. Five things move:

- **Session state** → Redis, keyed by a signed session id, or a self-contained signed token.
- **Binary data** → object storage, with metadata in the database.
- **Rate-limit counters** → Redis, mutated atomically.
- **Scheduled work** → a single scheduler that enqueues jobs, or a lock so only one node runs.
- **Caches** → a shared cache for correctness, plus an optional per-node cache for latency.

What does not move is the database. That is why scale-out math is mostly connection arithmetic:

```text
pool_per_node = min(POOL_CAP, ceil(rps_per_node × p99_hold_seconds))
total_connections = nodes × pool_per_node
total_connections must stay below max_connections − reserved
```

At Threadline: 300 req/s per node × 0.05 s of hold time is about 15 concurrent queries, so a pool of 20 was right. But 40 nodes × 20 = 800 against `max_connections = 500`. The pool was correctly sized and the fleet was not, which is exactly the situation a pooler solves: PgBouncer in transaction mode lets 800 client connections share, say, 120 server connections, because the application holds a server connection only for the duration of a statement.

The second mechanism is the load balancer's view of health. A round-robin balancer spreads bytes, not work: if one node holds the state for a large reseller's websocket, or has a warm local cache, it will be busier than its peers. Readiness gates solve the deployment half of that; the steady-state half is solved by removing the state, not by adding stickiness.

```mermaid title="Scale-out readiness"
flowchart TD
  Traffic[More traffic] --> State{Node-local state}
  State -->|sessions| Shared[Move sessions to Redis]
  State -->|files| Object[Move files to object storage]
  State -->|in-memory cache| Redis[Use shared cache]
  State -->|none| LB[Add load balancer]
  LB --> Nodes[Multiple app nodes]
  Nodes --> DB[(Shared database)]
```

```mermaid title="Graceful shutdown on a rolling deploy"
sequenceDiagram
  participant LB as Load balancer
  participant K as Orchestrator
  participant A as Node process
  participant P as Database pool
  K->>A: Send SIGTERM
  A->>LB: Readiness now reports not ready
  LB->>LB: Stop sending new requests
  Note over A: In-flight requests continue
  A->>A: server.close waits for requests to finish
  A->>P: pool.end after the last request
  A-->>K: Exit before the grace period ends
```

## Diagnose first

Before adding a node, answer three questions with data:

1. **What saturates first?** If it is CPU on the app nodes, scale out. If it is the database, the pooler, or a third-party API, more nodes make it worse.
2. **What is process-local?** Sessions, uploads, rate limits, cron jobs, local caches, and websocket registries. Any item on that list must move before the fleet grows.
3. **What does the balancer steer on?** Round robin, least connections, or a hash. Then check whether the distribution you measure matches the distribution you configured.

## Evidence to collect

- Per-node CPU, memory, and event-loop delay.
- Request distribution across nodes, and the standard deviation of that distribution.
- Session storage and file upload paths.
- Database connection count per node, and `max_connections` headroom.
- Autoscaling group and health-check configuration, including probe timing.
- Scheduled job inventory, and how each one decides which node runs it.
- Cold-start time: how long a new node takes to be ready for real traffic.

## Fix

1. Move sessions to a shared store.
2. Move uploads to object storage.
3. Make background jobs idempotent and safe to run on multiple nodes.
4. Put nodes behind a load balancer with health checks.
5. Scale on request concurrency, queue depth, or latency rather than CPU alone.

Sessions are the smallest change with the largest effect, and the two frameworks wire them differently.

```ts tab="Express" group="growingtraffic-session" groupTitle="Session storage that survives a fleet"
import session from "express-session";
import RedisStore from "connect-redis";

// The default MemoryStore is per process, loses every session on restart,
// and is explicitly not for production. Redis is the shared replacement.
app.use(
  session({
    store: new RedisStore({ client: redis }),
    secret: process.env.SESSION_SECRET!,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: true, sameSite: "lax" },
  })
);
```

```ts tab="NestJS" group="growingtraffic-session"
import { NestFactory } from "@nestjs/core";
import session from "express-session";
import RedisStore from "connect-redis";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.use(
    session({
      store: new RedisStore({ client: redis }),
      secret: process.env.SESSION_SECRET!,
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, secure: true, sameSite: "lax" },
    })
  );

  // One trusted hop: the load balancer in front of this process. Without it,
  // secure cookies and absolute URLs break behind TLS termination.
  app.set("trust proxy", 1);

  app.enableShutdownHooks();
  await app.listen(3000, "0.0.0.0");
}

bootstrap();
```

Scheduled work is the part teams forget, because it works perfectly on one node and fails silently on forty. The tabs below are the naive version and the two locks that fix it.

```ts tab="Naive" group="growingtraffic-jobs" groupTitle="Who runs the cron job"
// Works on exactly one node. On six nodes it sends six emails per cart, and
// on forty it sends forty. Nobody notices until a customer replies.
cron.schedule("*/15 * * * *", async () => {
  const carts = await carts.findAbandonedOlderThan("2 hours");
  for (const cart of carts) await mailer.sendAbandonedCart(cart);
});
```

```ts tab="Advisory lock" group="growingtraffic-jobs"
// PostgreSQL advisory locks are cluster-wide and released when the session
// ends, so a crashed worker cannot leave the job permanently locked.
cron.schedule("*/15 * * * *", async () => {
  const client = await pool.connect();
  try {
    const { rows } = await client.query("SELECT pg_try_advisory_lock($1) AS got", [
      ABANDONED_CART_LOCK_ID,
    ]);
    if (!rows[0].got) return; // Another node is already running it.

    await runAbandonedCartJob();
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [ABANDONED_CART_LOCK_ID]);
    client.release();
  }
});
```

```ts tab="Queue" group="growingtraffic-jobs"
// The better shape: one scheduler enqueues, many workers consume. The job id
// is deterministic, so a duplicate enqueue is a no-op instead of a second email.
cron.schedule("*/15 * * * *", async () => {
  const carts = await carts.findAbandonedOlderThan("2 hours");
  await queue.addBulk(
    carts.map((cart) => ({
      name: "abandoned-cart",
      data: { cartId: cart.id },
      opts: { jobId: `abandoned:${cart.id}`, attempts: 5 },
    }))
  );
});
```

The deployment shape matters as much as the code. A rolling update only stays zero-downtime if readiness fails before the process stops accepting connections, and if the process finishes in-flight requests before the orchestrator kills it.

```yaml title="deploy/service.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 4
  template:
    spec:
      containers:
        - name: api
          image: registry.example.com/api:1.2.3
          readinessProbe:
            httpGet:
              path: /health/ready
              port: 3000
```

```yaml tab="Rolling update" group="growingtraffic-autoscale" groupTitle="Deployment and autoscaling policy"
# The parts that decide whether a rollout drops traffic.
spec:
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 2
      maxUnavailable: 0
  template:
    spec:
      # Long enough for server.close to finish in-flight requests before SIGKILL.
      terminationGracePeriodSeconds: 45
      containers:
        - name: api
          lifecycle:
            preStop:
              exec:
                # Give the load balancer time to stop routing to this pod.
                command: ["sleep", "5"]
```

```yaml tab="HPA" group="growingtraffic-autoscale"
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: api
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: api
  minReplicas: 4
  maxReplicas: 24
  metrics:
    # Requests per second per pod is the signal that tracks this workload;
    # CPU lags behind an I/O-bound slowdown by minutes.
    - type: Pods
      pods:
        metric:
          name: http_requests_per_second
        target:
          type: AverageValue
          averageValue: "150"
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 60
      policies:
        - type: Percent
          value: 100
          periodSeconds: 60
    scaleDown:
      # Slow down: a drop ends faster than a bad decision gets reversed.
      stabilizationWindowSeconds: 600
```

```ts tab="Graceful shutdown" group="growingtraffic-autoscale"
const server = app.listen(3000, "0.0.0.0");
let shuttingDown = false;

// Readiness must fail first so the balancer stops sending new work.
app.get("/health/ready", (_req, res) => {
  if (shuttingDown) return res.status(503).json({ ok: false });
  res.json({ ok: true });
});

process.on("SIGTERM", async () => {
  shuttingDown = true;

  // Stop accepting connections; the callback fires when in-flight work ends.
  server.close(async () => {
    await pool.end();   // Close the database pool last.
    await redis.quit();
    process.exit(0);
  });

  // Safety net: never outlive the orchestrator's grace period.
  setTimeout(() => process.exit(1), 40_000).unref();
});
```

## Watch the shared bottlenecks

Adding app nodes often moves the bottleneck to the database or a third-party API. Check connection-pool limits, database CPU, and external rate limits before scaling further. A shared bottleneck can make more nodes slower.

Three of these appear in almost every scale-out and are worth naming:

- **Connection arithmetic.** Nodes × pool size must fit under `max_connections` with headroom for migrations, replication, and operators. A pooler decouples the two numbers.
- **Write amplification.** Every node that writes to the same row, table, or index adds contention. Six nodes retrying a failed checkout six times is a load multiplier, not a capacity gain.
- **External quotas.** A payment provider metering you at 50 req/s does not care that you now have twenty-four pods. Budget per dependency and queue internally when the budget is exhausted.

> [!WARNING]
> Autoscaling on CPU is the wrong default for I/O-bound services. During the Threadline drop the fleet was waiting on the database with CPU at 25 percent, so the CPU-based autoscaler never added a pod while p99 climbed to 3.9 s. Scale on a signal that rises when latency rises — requests in flight, time to first byte, queue depth — and cap `maxReplicas` so a scaling loop cannot exhaust the database connection budget or the payment provider's quota.

## Bottlenecks

- **Database connections.** The tell is `too many clients already` on the primary, or pool wait climbing as nodes are added.
- **One hot row.** The tell is lock wait time rising with node count while CPU stays flat.
- **Session store latency.** The tell is every request paying a Redis round trip it did not pay before; check p99 of the session lookup, not just the cache.
- **Sticky routing skew.** The tell is one node at 92 percent CPU while five sit at 30 percent; standard deviation of per-node request count is the metric.
- **Cold start.** The tell is a latency spike at the start of every scale-up event, from empty caches and JIT warmup.
- **Duplicate background work.** The tell is job counts, email counts, or invoice counts that scale with replica count.
- **Egress and connection limits at a dependency.** The tell is 429s that appear only after a scale-out.
- **Load balancer connection churn.** The tell is a rising rate of new TLS handshakes instead of reused connections.

## Prevention

- Keep services stateless from day one.
- Load-test at 2× expected peak.
- Use graceful shutdown and connection draining.
- Add idempotency to background jobs.
- Track cost per request as you scale.
- Keep a written inventory of process-local state, and review it whenever replica count changes.
- Cap `maxReplicas` from the connection budget and dependency quotas, not from a round number.
- Load-test the scale-up event itself: add six pods under load and watch latency, connections, and cache hit ratio.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Horizontal scaling | Resilient and elastic | Coordination and shared state |
| Vertical scaling | Simple | Hard ceiling and downtime |
| Sticky sessions | Quick migration | Uneven load and failover pain |
| Shared Redis | Stateless nodes | Another dependency |
| Autoscaling | Matches demand | Cold starts and flapping |
| Signed cookie sessions | No session store at all | Cannot revoke a session before expiry |
| Pooler in transaction mode | Many clients, few backends | Session-level features stop working |
| Leader-locked cron | One runner without new infrastructure | A failure to acquire is silent unless logged |
| Queue plus workers | Durable, retryable, scalable | More moving parts |

## Common mistakes

- Adding nodes before removing process-local state.
- Relying on sticky sessions to hide in-memory sessions, then losing all of them on a deploy.
- Writing uploads to the node's local disk in an environment with more than one node.
- Using an in-memory map for rate limits and expecting a fleet-wide limit.
- Running the same cron schedule on every replica.
- Scaling the app tier when the database connection budget is already the ceiling.
- Setting `maxReplicas` higher than the connection budget allows.
- Autoscaling on CPU for a workload that waits on I/O.
- A readiness probe that reports ready before caches, migrations, or warm-up finish.
- A liveness probe that restarts a slow pod that is actually serving traffic.
- Killing a process on SIGTERM without `server.close`, so every rolling deploy drops requests.
- Assuming more nodes fix a slow query; they multiply it.

## Metrics to watch

- Requests per second per node, and the standard deviation across nodes.
- p95 and p99 latency per node, which exposes a hot or unhealthy member.
- Pool wait time and total database connections per node and in aggregate.
- `max_connections` headroom, and connections used by non-application clients.
- Replica count, scale-up and scale-down events, and time to ready for a new node.
- Session store latency and session-miss rate, which catches a broken store before users do.
- Job executions per scheduled run, which should be exactly one.
- 5xx rate during rollouts, and connection-drain errors.

## Key takeaways

- Statelessness is the prerequisite for horizontal scaling.
- Move sessions, files, and caches to shared services.
- Add a load balancer with health checks, and make readiness fail before shutdown.
- Scale the bottleneck, not just the app tier; connection arithmetic decides your ceiling.
- Anything that runs on a schedule must be lock-protected or queued.
- Scale on a latency or concurrency signal for I/O-bound services, and cap the ceiling deliberately.
- Graceful shutdown is part of scaling: a rolling deploy that drops requests is an outage.

## Next

Read [Too much traffic](/topics/too-much-traffic) for load-balancer algorithms and health checks, and [Too many database connections](/topics/too-many-db-connections) for the connection budget that caps every scale-out.
