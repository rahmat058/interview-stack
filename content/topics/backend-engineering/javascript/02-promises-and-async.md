---
title: Promises, async/await, and asynchronous error handling
summary: Promise states and combinators, async/await pitfalls, microtasks, timeouts, cancellation, bounded concurrency, and retries — with the production incidents that each pattern prevents and the metrics that reveal them.
difficulty: intermediate
catalogTracks: [nodejs-javascript]
tags: [javascript, promises, async-await, microtasks, error-handling, concurrency, cancellation, retries]
objectives:
  - Explain promise states, the microtask queue, and when an await resumes
  - Choose the right promise combinator from the failure semantics you need
  - Avoid unhandled rejections and sequential-await mistakes
  - Add timeouts, cancellation, and retries without hiding the original error
  - Bound concurrency so parallelism does not become a thundering herd
---

## Overview

A promise represents a future value in one of three states: **pending**, **fulfilled**, or **rejected**. It settles once. `async` functions always return a promise; `await` pauses the function, not the whole runtime.

The scenario is the seller dashboard at `api.shop.example.com`. One endpoint, `GET /sellers/:id/dashboard`, renders six widgets: profile, order counts, revenue, open tickets, payout status, and inventory alerts. Six independent services answer those questions, and each takes 150–400 ms. Three incidents from this endpoint drive the patterns below.

- **Six awaits in a row.** The handler awaited each service in turn, so p95 was 1.9 seconds for work that needed 400 ms. The fix was five lines; the endpoint had been "acceptable" for two quarters because the average looked fine.
- **The fire-and-forget crash.** A handler called `sendReceipt(order)` without awaiting it to keep the response fast. On the first refund that the receipt service rejected, Node 20's default unhandled-rejection behavior terminated the process, and every in-flight request in that worker died with it.
- **The retry storm.** A worker retried a failing payment capture three times with no backoff and no idempotency key. When the provider degraded, every worker retried in lockstep, doubling load every second, and a handful of payments were captured twice when the first response was lost.

Promise semantics are the difference between those three incidents and a quiet dashboard.

## What promises do — and what they do not do

| Promises do | Why it matters in a service |
| --- | --- |
| Represent a single settling result | Callbacks compose without inversion of control |
| Propagate rejection through a chain | One `catch` handles a whole pipeline |
| Order continuations deterministically | Microtasks run before timers and I/O callbacks |
| Compose fan-out with combinators | `all`, `allSettled`, `any`, and `race` cover the real shapes |
| Integrate with timers, I/O, and `fetch` | Almost every Node API is promise-based |
| Let `async`/`await` linearize async code | Stack traces and `try`/`catch` work like sync code |

| Promises do not do by themselves | Use instead |
| --- | --- |
| Cancel work that is already running | `AbortController` with a signal the operation honors |
| Bound concurrency | A queue, a worker pool, or a semaphore around the async call |
| Give you a timeout | `AbortSignal.timeout(ms)` or a race against a timer plus cancellation |
| Retry transient failures safely | Your own retry loop with backoff, jitter, and idempotency keys |
| Prevent unhandled rejections | Await, attach `catch`, or register a process-level handler |
| Recover lost work when the process dies | A durable queue with acknowledgement and a dead-letter path |
| Distribute work across cores | `worker_threads`, a cluster, or separate worker processes |
| Guarantee ordering between independent calls | An explicit sequence or a queue with a visible order |
| Replace backpressure | Streams, bounded queues, and a consumer that can say "slow down" |

> [!INFO]
> `await` does not yield to the operating system; it schedules a continuation as a **microtask**. The current function suspends, the rest of the turn continues, and the continuation runs as soon as the stack is empty — before timers and I/O. That is why a chain of a million already-resolved promises can starve the event loop without any I/O being involved.

## How it works

A promise is a state machine plus a list of reactions. `then` registers a reaction and returns a **new** promise; `catch` and `finally` are sugar over `then`. The return value of a reaction settles the new promise, and if a reaction returns a thenable, the promise adopts that thenable's eventual state.

Once settled, a promise cannot change state. Returning a value from `.then` creates a new promise.

```mermaid title="Promise lifecycle"
stateDiagram-v2
  [*] --> Pending
  Pending --> Fulfilled: resolve(value)
  Pending --> Rejected: reject(error)
  Fulfilled --> [*]
  Rejected --> [*]
```

The scheduling rule is what most interview questions are really about: after each macrotask, Node drains the microtask queue completely, including microtasks queued by microtasks. Timer and I/O callbacks only run once the queue is empty.

```mermaid title="Microtask drain between phases"
sequenceDiagram
  participant T as Timer callback
  participant Q as Microtask queue
  participant IO as Io callback
  T->>Q: drain promise reactions and await continuations
  Q->>Q: newly queued microtasks run in the same drain
  Q->>IO: queue empty, next phase runs
  IO->>Q: drain again after the callback
```

Promise callbacks run in the microtask queue, before timers and I/O callbacks. That is why this prints `sync`, then `promise`, then `timer`:

```js title="ordering.js"
setTimeout(() => console.log("timer"), 0);
Promise.resolve().then(() => console.log("promise"));
console.log("sync");
```

A long promise chain delays the next event-loop phase. Do not create unbounded recursive microtasks.

One more mechanism worth knowing: an unhandled rejection is not detected at the moment of rejection. Node checks, before the microtask queue finishes draining for that turn, whether a rejected promise still has no handler. That is why `p.catch(...)` attached in a later `setTimeout` is too late — the process may already have decided the rejection was unhandled.

## async/await

```js title="async-await.js"
async function loadUser(id) {
  const response = await fetch(`/api/users/${id}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function main() {
  try {
    const user = await loadUser("42");
    console.log(user.name);
  } catch (error) {
    console.error("failed to load user", error);
  }
}
```

Common pitfalls:

- **Forgetting `await`** — the function returns a promise, and errors become unhandled rejections.
- **Sequential awaits** — awaiting independent operations one by one is slower than `Promise.all`.
- **`await` inside `forEach`** — it does not wait. Use `for...of` or `Promise.all(map(...))`.
- **Lost errors** — a rejected promise without a handler crashes the process in modern Node.

An `async` function is sugar for a function that returns a promise and awaits internally: the body runs synchronously until the first `await`, then the remainder becomes a reaction. Two consequences follow. A `try`/`catch` around an `async` call catches rejections only if you `await` or `return` the promise, and `return await promise` inside `try` is genuinely different from `return promise`, because the latter settles outside the `try`.

## Combinators

| Combinator | Resolves when | Rejects when |
| --- | --- | --- |
| `Promise.all` | All fulfill | Any rejects |
| `Promise.allSettled` | All settle | Never |
| `Promise.race` | First settles | First settles (if rejected) |
| `Promise.any` | First fulfills | All reject |

```js title="combinators.js"
const [user, orders, flags] = await Promise.all([
  loadUser(id),
  loadOrders(id),
  loadFlags(id),
]);

const results = await Promise.allSettled([charge(), sendEmail()]);
const failed = results.filter((result) => result.status === "rejected");
```

Use `all` when every result is required, `allSettled` when partial success is acceptable, `race` for timeouts, and `any` for redundant sources.

Two details the table cannot show. `Promise.all` rejects with the **first** rejection but does not cancel the other operations, which keep running and keep holding connections. `Promise.any` rejects with an `AggregateError` that carries every reason, so the error you log should iterate `error.errors` rather than print only the outer message.

## Production code

The dashboard needs partial results: a broken inventory service should not blank the revenue widget. That requirement decides the combinator, and the combinator decides whether one bad dependency turns into six.

```ts tab="Sequential" group="concurrency" groupTitle="Loading a dashboard from six services"
// Correct and readable, but the latencies add up: 6 x ~300ms.
const profile = await profileService.get(sellerId);
const counts = await ordersService.counts(sellerId);
const revenue = await revenueService.month(sellerId);
const tickets = await ticketsService.open(sellerId);
```

```ts tab="Parallel" group="concurrency"
// All six in flight at once: total latency is the slowest call.
const [profile, counts, revenue, tickets] = await Promise.all([
  profileService.get(sellerId),
  ordersService.counts(sellerId),
  revenueService.month(sellerId),
  ticketsService.open(sellerId),
]);
// One failing widget fails the whole request, which is why the
// dashboard uses the partial variant below instead.
```

```ts tab="Partial with budget" group="concurrency"
// Settle everything, keep what worked, and never exceed the budget.
const entries = await Promise.allSettled([
  profileService.get(sellerId),
  ordersService.counts(sellerId),
  revenueService.month(sellerId),
  ticketsService.open(sellerId),
]);

const widgets: Record<string, unknown> = {};
entries.forEach((entry, index) => {
  const name = ["profile", "counts", "revenue", "tickets"][index];
  widgets[name] = entry.status === "fulfilled" ? entry.value : { unavailable: true };
});

response.json({ sellerId, widgets });
```

The same operation written three ways is a fair interview question and a real maintenance decision: callback-style code hands control to the callee, a promise chain composes but nests, and `async`/`await` reads top to bottom.

```js tab="Callback" group="style" groupTitle="One operation, three styles"
function loadUser(id, callback) {
  db.users.findById(id, (error, row) => {
    if (error) return callback(error);
    if (!row) return callback(new Error("not_found"));
    callback(null, row);
  });
}
// Every caller must remember to handle both arguments, and there is no
// way to `return` the value or compose two calls without nesting.
```

```js tab="Promise" group="style"
function loadUser(id) {
  return db.users.find(id).then((row) => {
    if (!row) throw new Error("not_found");
    return row;
  });
}
// Composable with .then/.catch across a whole pipeline, but the error scope
// depends on where each handler is attached, which is easy to lose track of.
```

```js tab="async/await" group="style"
async function loadUser(id) {
  const row = await db.users.find(id);
  if (!row) throw new Error("not_found");
  return row;
}
// try/catch works, stack traces point at the await, and the caller can
// still treat the result as a promise.
```

Timeouts only help if the underlying work stops. A race against a timer resolves the caller early while the request keeps running, holding a socket and a database connection.

```ts tab="Race" group="cancellation" groupTitle="Timeout and cancellation"
// Returns control to the caller, but the operation keeps running.
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("TIMEOUT")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
```

```ts tab="Signal" group="cancellation"
// Node 18+: the signal aborts the request, which closes the socket.
const response = await fetch(url, { signal: AbortSignal.timeout(3_000) });

// Or share one deadline across several calls in the same operation.
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 3_000);
try {
  const [seller, payouts] = await Promise.all([
    fetch(`${base}/sellers/${id}`, { signal: controller.signal }),
    fetch(`${base}/payouts?seller=${id}`, { signal: controller.signal }),
  ]);
} finally {
  clearTimeout(timer);
}

// Not every client accepts a signal: node-postgres does not, so there the
// budget is a server-side statement_timeout plus a pool acquisition timeout.
```

Retries are where good intentions cause outages. The naive version retries everything immediately; the production version retries only what can succeed on a second try, spaces attempts out, and makes the retry safe for the downstream system.

```ts tab="Naive" group="retry" groupTitle="Retrying a transient failure"
export async function retry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt + Math.random() * 50));
    }
  }
  throw lastError;
}
// Retries every error, including validation failures, and every caller
// retries on the same schedule when a dependency degrades.
```

```ts tab="Production" group="retry"
import { setTimeout as sleep } from "node:timers/promises";

const RETRYABLE = new Set(["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "429", "503"]);

export async function retry<T>(
  operation: (attempt: number) => Promise<T>,
  options = { attempts: 3, baseMs: 100, maxMs: 2_000 },
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      const details = (error ?? {}) as { code?: string; status?: number };
      const retryable = RETRYABLE.has(String(details.code ?? details.status));
      if (!retryable || attempt === options.attempts) break;

      // Full jitter: spreads retries instead of synchronizing them.
      const ceiling = Math.min(options.maxMs, options.baseMs * 2 ** attempt);
      await sleep(Math.random() * ceiling);
    }
  }

  throw lastError;
}
// Call it with an idempotency key so a retried write cannot duplicate:
// retry((attempt) => capturePayment(order, { idempotencyKey: `${order.id}:${attempt}` }))
```

## Timeouts and cancellation

The two tabs above are the whole argument. `withTimeout` is the smallest correct race, and it is still only a caller-side fix: it rejects the wrapper, clears its timer, and leaves the original promise running. For `fetch`, prefer `AbortController` so the request is actually cancelled, not just ignored.

The distinction is worth stating precisely, because it drives capacity planning. A timed-out race leaves the work running: the database query still holds a connection from the pool, the upstream call still occupies a socket, and the handler that already returned cannot observe the result. Aborting closes the underlying resource, which is why the timeout budget on the caller should be slightly larger than the budget on the callee.

## Retries

The `retry` helper above is the one most codebases start with, and the production tab is what it grows into. Retry only transient failures and only idempotent operations. Use exponential backoff with jitter to avoid synchronized retry storms.

| Failure | Retry | Why |
| --- | --- | --- |
| Connection reset, DNS failure, gateway timeout | Yes, with backoff | Transient by nature |
| HTTP 429 or 503 with `Retry-After` | Yes, honoring the header | The server is telling you when |
| HTTP 400, 401, 422 | No | The request itself is wrong |
| HTTP 500 on a write without an idempotency key | No | The first attempt may have committed |
| Deadline exceeded on a user-facing request | No, or fail fast | The caller has already given up |

## Error handling guidelines

- Throw `Error` objects with context, not strings.
- Preserve the original error with `cause`.
- Handle errors at the boundary that can act on them.
- Log once, with a request id, and do not leak secrets.
- Convert library errors into domain errors before returning them.

Two additions that matter at process level:

- Register `process.on("unhandledRejection")` and `process.on("uncaughtException")` handlers that log the error and exit non-zero. A process that continues after an unhandled rejection has lost track of work it started; a supervised restart is safer than continuing.
- Wrap library errors with `new UpstreamError("payment_failed", { cause: error })` so the stack stays attached while the client sees a stable code.

> [!WARNING]
> `Promise.race` and `AbortSignal.timeout` change what the **caller** observes, not what the callee does. Without a signal, a "timed out" query still occupies a database connection and a "cancelled" upload still consumes bandwidth. Under load this converts a latency bug into pool exhaustion, which then fails requests that never had a timeout problem.

## Production notes

- Set a timeout on every outbound call and pass a signal down the call chain. A service with no outbound timeouts inherits the slowest dependency's worst day.
- Bound concurrency for fan-out over user data. `Promise.all` over 5,000 rows opens 5,000 connections; chunk the input or use a pool of workers.
- Never `await` inside `forEach`. It looks sequential and behaves like fire-and-forget.
- Keep `return await` inside `try` blocks when you need the catch to see the rejection; return the promise directly elsewhere.
- Give background work a durable home. A promise started in a request handler dies with the response and with the process.
- Attach an `unhandledRejection` handler at boot, log with the request id if one is available, and let the supervisor restart.
- Use `AbortSignal.timeout` for fixed budgets and an explicit `AbortController` when several operations share one deadline.
- In tests, always await or return every promise; a test that forgets to await passes while the assertion never runs.

## Bottlenecks

- **Sequential awaits.** The most common latency bug in a Node service. Six 300 ms calls in series is 1.8 s; the p99 dashboard that "needs more servers" is usually this.
- **Unbounded fan-out.** A `Promise.all` over a large array saturates connection pools, file descriptors, and the upstream's rate limit. The failure mode is not slow responses but connection timeouts.
- **Pool exhaustion.** Each in-flight promise may hold a database connection. Concurrency that exceeds the pool size queues in the driver, and request latency becomes a queue-depth problem.
- **Microtask starvation.** A recursive promise chain or a large `Promise.all` over already-resolved values can delay timers and I/O because the microtask drain runs to completion first.
- **Retry amplification.** Three retries at three layers multiply: 3 x 3 x 3 attempts against a struggling dependency. Retry at one layer, and only with a budget.
- **Timeouts without cancellation.** As above: work continues after the caller gave up, consuming capacity for results nobody reads.
- **Heavy work on the loop.** `JSON.parse` of a 20 MB payload, synchronous crypto, or a big sort inside a promise callback blocks every other pending continuation.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| `Promise.all` | Lowest latency when everything is required | One failure discards all successful work |
| `Promise.allSettled` | Partial results survive | Every partial state must be handled by the caller |
| `Promise.any` | First success wins across replicas | Losing calls keep running; `AggregateError` needs unwrapping |
| `Promise.race` timeout | Simple, no cancellation plumbing | Work continues in the background |
| Abort signals | Frees the real resource | Every layer must accept and forward the signal |
| Retries with backoff | Hides transient blips | Adds latency and load; needs idempotency |
| Durable queue for side effects | Survives process death | More infrastructure and eventual consistency |
| `async`/`await` everywhere | Readable, debuggable stacks | Hides concurrency; sequential by default |

## Common mistakes

- Using `await` in `forEach` and assuming it waits.
- Starting independent requests sequentially.
- Ignoring promise rejections.
- Retrying non-idempotent writes.
- Using `Promise.race` for timeouts without cancelling the underlying work.
- Forgetting `return` before a promise inside `try`, so the `catch` never sees the rejection.
- Creating a promise inside a `new Promise` executor and forgetting to settle it on the error path, which hangs forever.
- Mixing `await` and `.then` in one chain and losing track of which rejection is handled.
- Retrying at three layers at once, tripling load on a dependency that is already failing.
- Reporting only the outer `AggregateError` message from `Promise.any`.
- Treating `finally` as a place to return a value; its return value is ignored unless it throws.

## Metrics to watch

- Outbound call latency and error rate per dependency, with timeouts and aborts counted separately.
- In-flight promise or request count per process, which shows fan-out that is larger than the pool.
- Connection pool saturation: waiting clients, acquired connections, and acquisition time.
- p50 versus p95 versus p99 of user-facing endpoints; a wide gap often means sequential awaits on a slow path.
- Unhandled rejection count, which should be zero and should page when it is not.
- Retry attempt count and retry success ratio per dependency.
- Event loop lag and timer drift, which reveal microtask starvation and blocking callbacks.
- Queue depth and age for any work that was moved off the request path.

## Key takeaways

- Promises settle once; `async` functions always return a promise.
- Microtasks run before timers and I/O.
- Choose the combinator from the failure semantics you want.
- Cancel, bound, and back off asynchronous work.
- A timeout that does not cancel is a lie about capacity.
- Retry only transient failures, only idempotent operations, and only at one layer.

## Next

Return to the [guided lesson hub](/topics) or continue with [Node.js runtime architecture](/topics/what-is-node-js-and-how-does-it-work-internally).
