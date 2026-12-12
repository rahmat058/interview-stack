---
title: Failing services
summary: Detect a failing dependency from a rolling window, open a breaker, fail fast with a bounded fallback, isolate connection pools, and keep liveness probes from turning a degradation into a restart loop.
difficulty: intermediate
topic: failing-services
catalogTracks: [backend-system-design]
tags: [scenario, circuit-breaker, resilience, fallback, dependencies, timeouts, bulkhead, express, nestjs]
objectives:
  - Recognize a cascading failure caused by one slow dependency
  - Implement a circuit breaker with closed, open, and half-open states over a rolling window
  - Separate timeouts, breakers, and bulkheads so each solves one problem
  - Choose fallbacks that degrade the product instead of lying to it
  - Tune thresholds against real traffic volume and alert on breaker state
---

## Overview

Meridian Store serves product pages at `shop.meridian.example` and gets 18,000 requests per second at peak. Every product page calls `recommendations.example.com` to render a "you may also like" rail: 45 ms at p50, and a dependency that is genuinely optional to the page.

At 20:05 UTC the recommendation service deployed a bad index and its p99 went from 45 ms to 9 seconds. The product-page handler called it with the HTTP client's default timeout of 30 seconds, no breaker, and a single shared `http.Agent` per pod with `maxSockets: 64`. Within 90 seconds all 64 sockets in every pod were occupied by requests waiting on recommendations, so unrelated routes — cart, login, session refresh — queued behind them on the same agent. Node's CPU sat at 12%: the service was not computing, it was waiting.

Two multipliers made it worse. Kubernetes liveness probes had a 3-second timeout and shared the event loop, so the kubelet began killing pods that were merely waiting; the restarts dropped warm in-process caches and each new pod opened a fresh set of sockets to the failing dependency. And bounded retries inside the recommendation client sent three attempts per page, so the dependency saw about 54,000 calls per second while it was already at 9-second latency. The outage lasted 23 minutes, product-page p99 reached 14 seconds, and 4.2% of sessions abandoned the site.

The fix was four separate mechanisms, not one: a per-dependency timeout short enough to bound socket occupancy, a breaker that stops calling at all, a bulkhead that keeps the dependency from consuming the shared pool, and a fallback that renders the page without the rail.

## What dependency protection does — and what it does not do

Timeouts, breakers, bulkheads, and fallbacks are complementary. Reaching for one when another is missing is the usual reason the failure still cascades.

| Mechanism | Question it answers | Failure it prevents |
| --- | --- | --- |
| Timeout | How long will I wait? | Sockets and memory held by a slow dependency |
| Circuit breaker | Should I call at all right now? | Repeated doomed calls that add load and latency |
| Bulkhead | How much of my capacity may this dependency use? | One dependency starving unrelated routes |
| Fallback | What do I return when it fails? | A user-facing error for a non-essential feature |
| Retry | Is another attempt likely to succeed? | One-off transient errors |
| Load shedding | Whose request do I drop first? | Total collapse under overload |
| Cache | Can I answer without calling? | Anyway-repeated reads hitting a slow dependency |

| It does not do by itself | Use instead |
| --- | --- |
| Fix the dependency | The owning team; you can only bound the blast radius |
| Distinguish slow from wrong | Request-scoped metrics and dependency dashboards |
| Preserve correctness of a degraded page | Explicit UI states and product decisions |
| Stop a restart loop | Startup and liveness separation, plus tuned probe timeouts |
| Protect shared resources across dependencies | One pool per dependency, not one pool per process |
| Recover automatically on the first success | Half-open probing with a single permit |
| Handle a dependency that fails slowly but never errors | Latency-based breaking, not just error-rate breaking |
| Replace capacity planning | Headroom, autoscaling, and admission control |
| Give you consistent results across pods | Per-pod breakers trip at different times; some requests succeed and some do not |
| Prevent thundering herds on recovery | Jittered cooldown and ramp-up limits |

> [!INFO]
> A breaker is a latency tool as much as an error tool. In this incident the dependency returned mostly `200` responses, just nine seconds late. If the breaker only counted errors, it would never have opened. Break on a configurable mix of error rate, timeout rate, and p99 above budget — and keep the timeout short enough that a slow call becomes a countable timeout rather than an invisible wait.

## Symptom

- Error rates rise across endpoints that do not use the failing dependency, because a shared pool, executors, or an event loop are saturated.
- CPU is low while latency is high: the system is waiting, not computing.
- p99 latency grows in multiples of the dependency's timeout, and in-flight request counts climb while throughput falls.
- One dependency's dashboards look fine for errors but terrible for latency.
- Restarting a pod fixes it for a minute, then the problem returns — or gets worse as fresh pods re-connect.
- Liveness probe failures correlate with the incident, producing restarts that extend it.
- Traffic to the dependency is several times your normal rate during its own degradation, from retries.

## Diagnose first

| Evidence | What it decides |
| --- | --- |
| Dependency p50/p95/p99 alongside your own | Whether the dependency is slow rather than broken |
| In-flight requests per pod and socket pool utilization | Whether you are blocked on connection availability |
| Route-level latency for routes that do not call the dependency | Whether the whole process is affected |
| Node event-loop lag and CPU utilization | Whether the system is waiting or computing |
| Kubernetes restart counts and probe failure times | Whether probes are amplifying the incident |
| Dependency error rate and rate-limit responses | Whether the breaker should count these |
| Outbound call volume per page view | How much retry amplification you are adding |
| Timeout values on every hop | The ladder that determines how long resources are held |

```mermaid title="One slow dependency becomes a restart loop"
sequenceDiagram
  participant U as Users
  participant API as Product API
  participant P as Socket pool
  participant R as Recommendations
  participant K as Kubelet
  U->>API: 18000 requests per second
  API->>P: acquire socket
  P->>R: call with 30 second timeout
  Note over P: all 64 sockets occupied
  API--xU: cart and login now queue on the same pool
  K--xAPI: liveness probe times out at 3 seconds
  K->>API: kill and restart pod
  Note over API: warm cache lost, new sockets opened at the slow dependency
  R-->>P: responses finally arrive after the restart
```

## How it works

A circuit breaker is two states and one transition guard. `closed` sends traffic and records outcomes; `open` rejects immediately; `half-open` lets a single probe through, and either closes on success or reopens on failure.

```mermaid title="Circuit breaker states"
stateDiagram-v2
  [*] --> Closed
  Closed --> Open: failure threshold exceeded
  Open --> HalfOpen: cooldown elapsed
  HalfOpen --> Closed: probe succeeds
  HalfOpen --> Open: probe fails
```

The parts that matter in production:

- **Rolling window, not a lifetime counter.** A consecutive-failure counter never resets after a partial success and trips on a handful of errors during low traffic. A 60-second window in 10-second buckets tracks the dependency's current state.
- **Minimum throughput.** Below a floor — say 20 calls in the window — do not evaluate the rate at all, or one failure out of two calls opens the breaker for a quiet endpoint.
- **Failure rate, not failure count.** 5 failures per minute is a healthy payment provider and a dying cache. Break at a rate like 50% of calls in the window, and count timeouts as failures.
- **A single half-open permit.** Half-open must admit one probe, not the full traffic. Otherwise the recovery instant becomes the second spike.
- **Jittered cooldown.** 15 seconds plus `random(0, 5s)` prevents every pod from probing in the same instant.
- **Per-dependency, per-endpoint state.** A dependency's read path can be broken while its write path is fine. Scope the breaker as narrowly as the failure modes differ.

> [!WARNING]
> A breaker without a timeout is decorative. If each call waits 30 seconds, the breaker only notices after a slow queue has already consumed every socket. Set the timeout first so a bad call becomes a countable failure in a few hundred milliseconds, then let the breaker stop issuing them.

## Fix: timeout, breaker, bulkhead, and fallback

The tabs move from the call that caused the incident, through the simple counter that everyone writes first, to the rolling-window breaker and the two framework shapes that use it.

```ts tab="Naive call" group="breaker" groupTitle="From an unguarded dependency call to a guarded one"
// GET /api/products/:id — the handler that took the site down.
app.get("/api/products/:id", async (request, response) => {
  const product = await products.get(request.params.id);

  // No timeout, no breaker, no isolation. The default agent has 64 sockets for
  // the whole process, and every route shares it.
  const recommendations = await http.get(
    `https://recommendations.example.com/v1/reco?productId=${product.id}`
  );

  return response.json({ ...product, recommendations: recommendations.data });
});
```

```ts tab="Threshold counter" group="breaker"
type State = "closed" | "open" | "half-open";

// The first breaker most teams write. Correct for a single hot endpoint, but it
// counts consecutive failures and ignores traffic volume.
export class CircuitBreaker {
  private state: State = "closed";
  private failures = 0;
  private openedAt = 0;

  constructor(private readonly threshold = 5, private readonly cooldownMs = 30_000) {}

  async run<T>(operation: () => Promise<T>, fallback?: () => Promise<T>): Promise<T> {
    if (this.state === "open") {
      if (Date.now() - this.openedAt < this.cooldownMs) {
        return fallback ? fallback() : Promise.reject(new Error("CIRCUIT_OPEN"));
      }
      this.state = "half-open";
    }

    try {
      const result = await operation();
      this.failures = 0;
      this.state = "closed";
      return result;
    } catch (error) {
      this.failures += 1;
      if (this.failures >= this.threshold) {
        this.state = "open";
        this.openedAt = Date.now();
      }
      if (fallback) return fallback();
      throw error;
    }
  }
}
```

```ts tab="Rolling window" group="breaker"
type State = "closed" | "open" | "half-open";
interface Bucket { start: number; total: number; failures: number }

export class DependencyBreaker {
  private state: State = "closed";
  private openedAt = 0;
  private probeInFlight = false;
  private readonly buckets: Bucket[];
  private readonly windowMs: number;
  private readonly bucketMs: number;

  constructor(
    private readonly name: string,
    private readonly options: {
      windowMs?: number;
      bucketMs?: number;
      failureRate?: number;
      minThroughput?: number;
      cooldownMs?: number;
      onStateChange?: (name: string, state: State) => void;
    } = {}
  ) {
    this.windowMs = options.windowMs ?? 60_000;
    this.bucketMs = options.bucketMs ?? 10_000;
    this.buckets = Array.from(
      { length: Math.ceil(this.windowMs / this.bucketMs) },
      () => ({ start: 0, total: 0, failures: 0 })
    );
  }

  get status(): State {
    return this.state;
  }

  private bucketFor(now: number): Bucket {
    const start = now - (now % this.bucketMs);
    const bucket = this.buckets[Math.floor(now / this.bucketMs) % this.buckets.length];
    // Reusing a slot means the previous window has expired from it.
    if (bucket.start !== start) {
      bucket.start = start;
      bucket.total = 0;
      bucket.failures = 0;
    }
    return bucket;
  }

  private snapshot() {
    const now = Date.now();
    let total = 0;
    let failures = 0;
    for (const bucket of this.buckets) {
      if (now - bucket.start < this.windowMs) {
        total += bucket.total;
        failures += bucket.failures;
      }
    }
    return { total, failures };
  }

  private setState(next: State) {
    if (this.state === next) return;
    this.state = next;
    this.options.onStateChange?.(this.name, next);
  }

  async run<T>(operation: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
    const cooldownMs = this.options.cooldownMs ?? 15_000;

    if (this.state === "open") {
      if (Date.now() - this.openedAt < cooldownMs) return fallback();
      this.setState("half-open");
    }

    // Half-open admits exactly one probe; everyone else keeps the fallback.
    const probing = this.state === "half-open";
    if (probing) {
      if (this.probeInFlight) return fallback();
      this.probeInFlight = true;
    }

    try {
      const result = await operation();
      this.bucketFor(Date.now()).total += 1;
      if (probing) this.setState("closed");
      return result;
    } catch (error) {
      const bucket = this.bucketFor(Date.now());
      bucket.total += 1;
      bucket.failures += 1;

      if (probing) {
        this.openedAt = Date.now();
        this.setState("open");
      } else {
        const { total, failures } = this.snapshot();
        const minThroughput = this.options.minThroughput ?? 20;
        const failureRate = this.options.failureRate ?? 0.5;
        // Tiny windows are noisy: one failure out of two calls is not a signal.
        if (total >= minThroughput && failures / total >= failureRate) {
          this.openedAt = Date.now();
          this.setState("open");
        }
      }

      return fallback();
    } finally {
      if (probing) this.probeInFlight = false;
    }
  }
}
```

```ts tab="Express route" group="breaker"
const recoBreaker = new DependencyBreaker("recommendations", {
  windowMs: 60_000,
  failureRate: 0.5,
  minThroughput: 20,
  cooldownMs: 15_000,
  onStateChange: (name, state) =>
    metrics.gauge(`dependency.breaker.open`, state === "open" ? 1 : 0, { name }),
});

app.get("/api/products/:id", async (request, response) => {
  const product = await products.get(request.params.id);
  if (!product) return response.status(404).json({ error: "product_not_found" });

  const recommendations = await recoBreaker.run(
    // The 300 ms signal aborts the request and frees the socket. The breaker
    // turns those aborts into state instead of into a queue.
    () => reco.list(product.id, { signal: AbortSignal.timeout(300) }),
    // Degrade the rail, never the page: cached rail first, empty list after that.
    () => cachedRecommendations(product.id)
  );

  return response.json({
    ...product,
    recommendations,
    degraded: recoBreaker.status === "open",
  });
});
```

```ts tab="NestJS service" group="breaker"
import { Injectable, Logger } from "@nestjs/common";
import { HttpService } from "@nestjs/axios";
import { firstValueFrom } from "rxjs";

@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name);

  private readonly breaker = new DependencyBreaker("recommendations", {
    windowMs: 60_000,
    failureRate: 0.5,
    minThroughput: 20,
    cooldownMs: 15_000,
    onStateChange: (name, state) => this.logger.warn(`${name} breaker ${state}`),
  });

  constructor(
    private readonly http: HttpService,
    private readonly cache: CatalogCache
  ) {}

  async forProduct(productId: string) {
    return this.breaker.run(
      async () => {
        // timeout is the axios request timeout; it aborts the socket, unlike a
        // Promise.race that leaves the connection open.
        const response = await firstValueFrom(
          this.http.get<Recommendation[]>("/v1/reco", {
            params: { productId },
            timeout: 300,
          })
        );
        return response.data;
      },
      () => this.cache.lastKnownGood(productId)
    );
  }
}
```

## Timeouts, bulkheads, and the pool

The breaker stops the *calls*. It does not free the socket that is already waiting, and it does not stop the dependency's slow calls from consuming the resources of unrelated routes. That is the bulkhead's job.

- **One pool per dependency.** Separate `http.Agent` instances with their own `maxSockets` (16 for recommendations, 32 for payments, 8 for the address book). A shared agent is a shared fate.
- **A concurrency limit above the pool.** A semaphore of 12 against `maxSockets: 16` keeps a queue inside your process rather than in the kernel, where you cannot shed it.
- **A deadline ladder.** User-facing budget 800 ms, product handler 600 ms, recommendations 300 ms, dependency's own read timeout 250 ms. Each hop is strictly smaller than its caller.
- **Load shedding past the limit.** When the semaphore is full, return the fallback immediately instead of queueing. A queue with no deadline is a memory leak with extra steps.
- **Probe separation.** Liveness answers "is this process wedged"; readiness answers "should it get traffic". A dependency outage should not fail a liveness probe.

```mermaid title="Guarded dependency call"
flowchart LR
  Req[Product request] --> Bulk{Bulkhead permit}
  Bulk -->|denied| Fallback[Cached or empty rail]
  Bulk -->|granted| Brk{Breaker closed}
  Brk -->|open| Fallback
  Brk -->|closed| Call[Call with 300 ms timeout]
  Call -->|ok| Render[Render with rail]
  Call -->|timeout or error| Record[Record failure]
  Record --> Fallback
  Fallback --> RenderDegraded[Render without rail]
```

## Fallbacks and degradation

| Dependency | Acceptable fallback | Not acceptable |
| --- | --- | --- |
| Recommendations | Last-known-good rail from Redis, then an empty rail | Blocking the page on the rail |
| Product reviews | Cached reviews with an "as of" timestamp | Showing stale prices next to them |
| Stock count | Last snapshot with "checking availability" | Selling inventory you do not have |
| Tax calculation | No fallback; fail the checkout | Guessing a tax rate |
| Payment authorization | No fallback; queue and retry later | Marking the order paid |
| Currency rates | Cached rate with a visible timestamp | Silent zero or default currency |
| Search | Popular items and a message | Empty results that look like "no matches" |

The rule: a fallback may be stale or partial, but it must not be wrong about money, inventory, or identity. When the answer must be correct, remove the dependency from the request path or fail honestly.

## Prevention

- **Add per-dependency timeouts before the first deploy of the integration.** A default 30-second HTTP timeout is a design decision nobody made.
- **Isolate resource pools with bulkheads.** One agent, one concurrency limit, and one fallback per dependency.
- **Cache read paths that can tolerate staleness.** The cache is what turns a dependency outage into a slightly worse page.
- **Test dependency failure with fault injection.** Latency and error injection in staging, and a short chaos window in production for non-critical dependencies.
- **Alert on breaker-open events.** The transition is the earliest reliable signal, and it arrives before the error-rate alert.
- **Remove dependency failures from liveness probes.** Probe the process, not its neighbours.
- **Review every new dependency for a degraded mode.** If there is nothing sensible to return when it fails, it belongs in a different request path.

## Production notes

- **Tune against real volume.** With 18,000 rps, a 60-second window is about a million samples; at 3 rps on an internal admin route, it is 180. Use different settings per dependency and record them in config, not in code.
- **Warm the breaker on deploy.** A new pod starts `closed` with an empty window, so it will call a dependency that is already down for a few hundred milliseconds per pod. That is acceptable; a million retries from a fleet is not, which is why cooldown and half-open permits are jittered.
- **Keep state in-process, on purpose.** Per-pod breakers mean partial failure is visible in aggregate — some pods open, some do not — but they need no shared store and cannot become a new dependency. Aggregate state in metrics, do not coordinate it.
- **Alert on transitions, not just on errors.** `open` is the signal, and `open` count across the fleet is the severity.
- **Emit the fallback path.** A request served from a fallback should carry a header or tag (`x-degraded: recommendations`) so latency and error dashboards separate the degraded path from the healthy one.
- **Do not break on client errors.** A `400` caused by a bad request is your bug, not the dependency's failure; count only timeouts, connection errors, `5xx`, and `429`.
- **Test it by breaking it.** Inject a 5-second delay and 50% errors in staging and verify the page still renders, the breaker opens, and the alert fires.

## Bottlenecks

- **Socket pool exhaustion.** The first resource to saturate, and the reason unrelated routes fail. Recognize it by in-flight requests pinned at `maxSockets` with low CPU.
- **Event-loop lag from timers and retries.** Thousands of pending timeouts and retry timers add scheduler work on top of the waiting.
- **Memory from queued requests.** A queue in front of a semaphore grows until the request deadline expires; without a cap it grows until OOM.
- **The breaker's own window under high volume.** Summing buckets on every failure is cheap; doing it on every request is not. Evaluate on failure, not on success.
- **Recovery surge.** The instant the breaker closes, every waiting request and every retried request arrives at once, which can re-open it. Ramp up with a small permitted concurrency after recovery.
- **Probe timeouts.** Liveness probes that share a saturated event loop fail for reasons unrelated to process health, and restarts make recovery slower.
- **Log volume.** One warning per rejected call during a 20-minute outage can fill a disk and slow the logger. Rate-limit breaker logs and aggregate counters.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Circuit breaker | Prevents cascading failure | False opens without tuning |
| Fallback | Keeps UX working | Stale or partial data |
| Low threshold | Fast protection | Trips on normal blips |
| Long cooldown | Avoids hammering | Slower recovery |
| No breaker | Simpler | One dependency can take you down |
| Per-pod breaker | No shared dependency | Inconsistent state across pods |
| Shared breaker state | Consistent decisions | A new store on the critical path |
| Short timeout | Bounds resource occupancy | Cuts off legitimately slow calls |
| Aggressive shedding | Protects the whole service | Some users get degraded output |
| Failing the feature honestly | Correct data always | A worse user experience |

## Common mistakes

- Adding a breaker without a timeout, so sockets are already gone before it opens.
- Breaking on consecutive failures only, so a low-traffic route opens after two errors.
- Counting validation errors as dependency failures and opening on user mistakes.
- Reaching half-open and letting all queued traffic through at once.
- Sharing one HTTP agent across every dependency, which is the actual cause of the cross-route outage.
- Calling the fallback and forgetting to mark the response as degraded.
- Falling back to a default that is wrong for money, tax, or inventory.
- Applying a breaker to a call whose failure must fail the request anyway, then hiding the failure.
- Letting the dependency's failure fail the liveness probe, which restarts healthy pods.
- Retrying inside the breaker, so the breaker counts attempts instead of logical calls.
- Not alerting on breaker state, so the first signal is a customer complaint.
- Never testing the open path, so the fallback turns out to throw too.

## Metrics to watch

- Breaker state per dependency and the number of transitions per hour.
- Rejected calls while open, and the share of traffic served from fallbacks.
- Dependency request rate, p50/p95/p99, and timeout rate — split from your own handler latency.
- In-flight requests per dependency against `maxSockets`, and semaphore utilization.
- Socket pool wait time: how long a request waits for a connection before it even calls out.
- Event-loop lag and CPU utilization on the API pods — low CPU plus high latency is the cascade signature.
- Pod restart count and liveness/readiness probe failures correlated with dependency health.
- Error budget burn per dependency, and the recovery time from `open` to `closed`.
- Degraded-response ratio by route, so the product can see what users actually experienced.

## Key takeaways

- One slow dependency can fail a whole process through a shared pool, not through shared code.
- A breaker without a timeout is decorative; set the timeout first and let it produce countable failures.
- Break on a rolling window with a minimum throughput, using a rate rather than a count.
- Allow exactly one half-open probe, with jittered cooldowns, or recovery becomes the second spike.
- Isolate every dependency with its own pool, concurrency limit, and fallback.
- Degrade features, not correctness: no fallback for money, tax, inventory, or identity.
- Keep dependency failures out of liveness probes, and alert on breaker state before customers notice.

## Next

Read [Single point of failure](/topics/single-point-of-failure) for infrastructure-level resilience, then [Temporary failures](/topics/temporary-failures) for the retry policy that has to coexist with the breaker.
