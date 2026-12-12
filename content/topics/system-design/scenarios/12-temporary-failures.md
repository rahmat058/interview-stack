---
title: Temporary failures
summary: Retry only transient errors with exponential backoff and jitter, respect Retry-After, cap attempts and retry budgets, propagate deadlines, and make the operation idempotent before the first retry is sent.
difficulty: intermediate
topic: temporary-failures
catalogTracks: [backend-system-design]
tags: [scenario, retries, backoff, jitter, idempotency, resilience, rate-limiting, payment]
objectives:
  - Separate transient failures from permanent ones using status codes and error types
  - Apply exponential backoff with full jitter and a per-attempt deadline
  - Bound retries with an attempt cap and a retry budget so a dependency is not amplified
  - Make retried writes idempotent in PostgreSQL, MongoDB, and outbound API calls
  - Recognize a retry storm and read the metrics that predict one
---

## Overview

Cobalt Billing — an invoicing service at `billing.example.com` — charges customer cards through a payment provider, `api.northpay.example`. Baseline traffic is 850 charges per minute, and the 18:00 invoice run pushes it to 3,200 per minute spread across 40 Express pods, each holding up to 20 in-flight requests to Northpay.

At 11:42 UTC Northpay began returning `429` with `Retry-After: 1` while they rerouted traffic in their own region. Our client had a three-attempt retry loop with no delay and no jitter, so all 40 pods failed and re-sent within the same few milliseconds. Northpay saw 3,200 rps become 9,400 rps, escalated the `429` to a blanket `503`, and a 70-second degradation turned into nine minutes of failed checkout above our p99 SLO.

When Northpay recovered, a second problem surfaced: 1,240 charges had been captured twice. Our HTTP client timed out at 5 seconds, the retry loop re-sent `POST /v1/charges`, and the first attempt had already committed on their side — the response was simply lost on the way back. The retry storm was a capacity bug. The duplicate captures were a correctness bug, and they cost more in refunds and support tickets than the outage did.

Both had the same root cause: retries were treated as a transport detail instead of a design decision.

## What retries do — and what they do not do

A retry converts a transient failure into eventual success by spending a little more time and a little more load. It only works when the failure is transient, the operation is safe to repeat, and the extra load is smaller than the dependency can absorb.

| A correct retry policy gives you | Why it matters |
| --- | --- |
| Recovery from packet loss, connection resets, and brief `5xx` | Most failures in a distributed system are short |
| Recovery from a failover with no operator action | A primary promotion takes seconds; a retry bridges it |
| Bounded tail latency instead of a hard failure | One slow replica does not fail the user's request |
| Respect for a dependency's rate limits | `Retry-After` turns a conflict into cooperation |
| A single visible failure after N attempts | Alerting has a real signal instead of noise |
| Pressure relief when combined with jitter and budgets | Recovery happens without a thundering herd |

| It does not do by itself | Use instead |
| --- | --- |
| Make a non-idempotent write safe | An idempotency key or a unique business constraint |
| Fix a permanent error | Correct the request: `400`, `401`, `403`, `404`, `422` |
| Recover from a dependency that is fully down | A circuit breaker, a fallback, or load shedding |
| Protect the dependency from your own retries | A retry budget, capped concurrency, and jitter |
| Extend a user's deadline | Deadline propagation; a retry cannot exceed the remaining budget |
| Preserve ordering | A single attempt in order, or a partitioned queue |
| Replace timeouts | A per-attempt timeout shorter than the caller's deadline |
| Replace a durable queue | A queue for work that must survive the process |
| Recover data that was already lost | Reconciliation against the provider's ledger |
| Remove the need to observe retry volume | Metrics on attempts, outcomes, and dependency saturation |

> [!INFO]
> Retries multiply load. A service with a 1% failure rate, three attempts, and no jitter sends 3% extra traffic in a single burst — invisible. The same policy under a 60% failure rate sends 150% extra traffic, all synchronized, exactly when the dependency can least afford it. The math is the reason jitter and a budget matter more than the attempt count.

## Symptom

- Intermittent `5xx`, timeouts, and `429` that recover on their own, then spike harder the moment an error rate crosses a threshold.
- Error rates that look worse in your own metrics than in the dependency's, because your retries are counted as new requests.
- Duplicate side effects: two charges, two orders, two emails, all within a few hundred milliseconds of each other.
- Latency that grows in steps — 5 s, 10 s, 15 s — as attempts multiply against a dependency that is not answering.
- The dependency's dashboard shows a traffic spike that begins *after* its own incident started, which is your retry amplification.
- A recovery window that is much longer than the dependency's own outage, because your clients keep the load on.

## Diagnose first

| Evidence | What it decides |
| --- | --- |
| Failure rate by status code and error type | Which failures are transient at all |
| Ratio of retried requests to original requests | Whether you are amplifying load |
| Attempt count distribution per logical operation | Whether retries are close to the cap and hide a real failure |
| `Retry-After` header presence in logs | Whether the dependency is telling you how to back off |
| Duplicate business keys created around a failure window | Whether the retry is unsafe |
| Client timeout versus server p99 | Whether the timeout is cutting off successes that then get retried |
| Dependency p99 and CPU during your retry spike | Whether your retries caused the escalation |

```mermaid title="Retry decision"
flowchart TD
  Error[Request failed] --> Transient{Transient}
  Transient -->|timeout or 5xx or 429| Budget{Retry budget left}
  Transient -->|400 or 401 or 403 or 404| Fail[Return error]
  Budget -->|no| DLQ[Fail and alert]
  Budget -->|yes| Idempotent{Operation idempotent}
  Idempotent -->|no| Fix[Add idempotency key first]
  Idempotent -->|yes| Jitter[Backoff with full jitter]
  Jitter --> Attempt{Attempts left}
  Attempt -->|yes| Retry[Retry]
  Attempt -->|no| DLQ
```

The order in that diagram is deliberate: budget and idempotency are checked *before* the retry is scheduled, not after it fails.

## How it works

Three independent mechanisms decide whether a retry helps or hurts.

**Classification.** Retry only errors that can plausibly succeed on the next attempt: connection resets, `ECONNRESET` and `ETIMEDOUT`, DNS failures, `502`, `503`, `504`, and `429`. Never retry `400`, `401`, `403`, `404`, `409` (unless the conflict is a lock), or `422`. A dependency that returns `500` for a malformed payload makes this ambiguous — treat `500` as retryable only for idempotent operations, and treat a repeated `500` with an identical body as permanent.

**Backoff.** Exponential backoff with a cap spaces attempts out: `min(cap, base * 2^(attempt - 1))`. Without jitter, every client that failed at the same instant retries at the same instant. With *full jitter*, the delay becomes `random(0, backoff)`, which spreads the herd across the whole window and is the cheapest protection available. Equal jitter — `backoff/2 + random(0, backoff/2)` — keeps a minimum delay at the cost of less spread.

**A budget and a deadline.** A retry budget caps retries as a fraction of successful traffic, for example 10%, so retries can never dominate the dependency's load. A deadline caps the total time across all attempts: if the caller's remaining budget is 800 ms and an attempt times out at 300 ms, the retry must be bounded by 500 ms, not by a fresh timeout. Without deadline propagation, three attempts of a 5 s timeout is a 15 s request that the client abandoned at 6 s.

```mermaid title="Retry storm during a 70 second degradation"
sequenceDiagram
  participant P as 40 API pods
  participant N as Northpay
  participant D as Duplicate detector
  P->>N: 3200 charge requests per minute
  N--xP: 429 with Retry-After 1
  P->>N: immediate retry from every pod
  Note over N: inbound 9400 per minute
  N--xP: 503 blanket
  P->>N: third attempt after 3000 ms timeout
  N-->>P: 201 created
  Note over D: first attempt had already committed
  D-->>D: 1240 duplicate captures
```

> [!WARNING]
> A timeout is not a failure signal, it is an unknown outcome. When the request may have been processed, the retry needs an idempotency key that the dependency honors; otherwise the second attempt performs the side effect again. "The connection reset" and "the charge did not happen" are different claims, and only the provider can tell you which is true.

## Fix: classification, backoff, deadline, and idempotency

The tabs below are the exact changes that ended the incident: a naive loop, a classifier with a deadline, a budget-aware wrapper, and the idempotent write that makes all of it safe.

```ts tab="Naive" group="backoff" groupTitle="Retry policies for an outbound payment call"
// The loop that tripled Northpay's inbound traffic.
export async function chargeCustomer(charge: Charge) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await northpay.post("/v1/charges", charge);
    } catch (error) {
      // No delay, no jitter, no classification, no key.
      // Every pod retries in the same millisecond, and the 400s retry too.
      continue;
    }
  }
  throw new Error("charge failed");
}
```

```ts tab="Backoff and jitter" group="backoff"
export async function retry<T>(
  operation: () => Promise<T>,
  options: {
    attempts?: number;
    baseMs?: number;
    maxMs?: number;
    isRetryable: (error: unknown) => boolean;
  }
): Promise<T> {
  const attempts = options.attempts ?? 4;
  const baseMs = options.baseMs ?? 100;
  const maxMs = options.maxMs ?? 5_000;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts || !options.isRetryable(error)) break;

      const backoff = Math.min(maxMs, baseMs * 2 ** (attempt - 1));
      // Full jitter: spread every client across the whole window instead of
      // letting them all wake at the same instant.
      const jitter = Math.random() * backoff;
      await new Promise((resolve) => setTimeout(resolve, backoff + jitter));
    }
  }

  throw lastError;
}
```

```ts tab="Classification" group="backoff"
interface HttpFailure extends Error {
  status?: number;
  code?: string;
}

// Transient by nature: the same request can succeed later.
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const RETRYABLE_CODE = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
]);

export function isRetryable(error: unknown): boolean {
  const failure = error as HttpFailure;

  if (failure.code && RETRYABLE_CODE.has(failure.code)) return true;
  if (!failure.status) return false;

  // 500 is the ambiguous one: retry it only for idempotent operations, and
  // never more than once, because a deterministic 500 repeats forever.
  return RETRYABLE_STATUS.has(failure.status);
}

export function retryAfterMs(headers: Headers): number | null {
  const raw = headers.get("retry-after");
  if (!raw) return null;

  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.min(seconds * 1_000, 30_000);

  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}
```

```ts tab="Deadline and budget" group="backoff"
const budget = { remaining: 0.1 };

// A retry budget of 10%: retries may not exceed a tenth of successful traffic.
export function consumeBudget(succeeded: boolean): boolean {
  budget.remaining = Math.min(
    0.1,
    budget.remaining + (succeeded ? 0.1 : -0.1)
  );
  return budget.remaining > 0;
}

export async function chargeWithDeadline(charge: Charge, deadlineMs = 4_000) {
  const startedAt = Date.now();
  const key = charge.idempotencyKey;

  return retry(
    () =>
      northpay.post("/v1/charges", charge, {
        // The provider deduplicates on this header; a retry replays the first
        // response instead of capturing a second time.
        headers: { "Idempotency-Key": key },
        // Each attempt gets what is left of the caller's budget, minus a slice
        // so the retry itself still has time to run.
        timeout: Math.max(200, Math.floor((deadlineMs - (Date.now() - startedAt)) * 0.6)),
      }),
    { attempts: 3, baseMs: 200, maxMs: 2_000, isRetryable }
  );
}
```

The write side needs the same discipline, because a retry of an internal operation has the same duplicate risk:

```ts tab="PostgreSQL" group="idempotent-write" groupTitle="Making the retried write idempotent"
await db.query(
  `INSERT INTO operations (key, status) VALUES ($1, 'started')
   ON CONFLICT (key) DO NOTHING RETURNING key`,
  [operationKey]
);
```

```ts tab="MongoDB" group="idempotent-write"
// Unique index on operations.key makes the second insert a duplicate key error,
// which the retry path treats as "already started".
await operations.createIndex({ key: 1 }, { unique: true });

const result = await operations.findOneAndUpdate(
  { key: operationKey },
  { $setOnInsert: { key: operationKey, status: "started", createdAt: new Date() } },
  { upsert: true, returnDocument: "after" }
);

// result.status tells you whether this attempt owns the work or replays it.
if (result.status !== "started") return readOutcome(result);
```

```ts tab="Express client" group="idempotent-write"
app.post("/api/invoices/:id/charge", async (request, response) => {
  const invoice = await invoices.get(request.params.id);

  // Derive the key from the business action, not from the attempt. A retry of
  // the same action must reuse the same key or it is a new charge.
  const idempotencyKey =
    request.header("Idempotency-Key") ?? `invoice:${invoice.id}:charge:v1`;

  const result = await chargeWithDeadline({
    amountMinor: invoice.amountMinor,
    currency: invoice.currency,
    customerRef: invoice.customerRef,
    idempotencyKey,
  });

  return response.status(201).json(result);
});
```

If the `operations` insert returns no row, the operation already started; read its status instead of repeating the side effect. That rule holds for the provider call as well: if the key exists, replay the stored result.

## Retry budget and circuit breaker

A budget and a breaker answer different questions. The budget asks "may I retry at all right now?" and the breaker asks "should I call this dependency at all right now?"

- **Budget.** Keep a rolling ratio of retries to successes per dependency, per pod, and reset it on success. At 10%, a healthy service barely notices; during an incident, retries stop adding load after the first wave.
- **Breaker.** After a threshold of consecutive dependency failures, stop calling and fail fast with a fallback. Half-open state lets one probe through. Details are in [Failing services](/topics/failing-services).
- **Bulkhead.** Cap concurrent connections per dependency so a slow one cannot consume every socket in the process.
- **Queue-level retries.** Prefer retrying in the queue where attempts, backoff, and a dead-letter path already exist, instead of an in-process loop that has no memory across a crash.

> [!WARNING]
> Retrying at several layers stacks multiplicatively. A browser that retries twice, an Nginx `proxy_next_upstream_tries 2`, a client library with three attempts, and a queue with five attempts is up to 60 physical attempts for one user action. Pick one layer as the retry owner — usually the queue or the outermost client — and disable or strictly limit the others.

## Prevention

- **One retry owner per call path.** Choose the outermost client or the queue; disable retries everywhere else in the chain.
- **One classifier.** A shared `isRetryable` module so a new integration cannot invent its own rules.
- **A budget on by default.** Retries are opt-in against a budget, not free.
- **An idempotency key on every outbound write.** The key is part of the client contract, not an optional header.
- **Fault injection in CI.** Run a test suite against a dependency stub that returns `429` with `Retry-After`, then `503`, then success, and assert one logical effect.
- **A retry-ratio alert.** Page on retries above 20% of successful traffic for a dependency, before the dependency pages you.
- **Review new dependencies for idempotency support.** If a provider has no key mechanism, its writes cannot be retried safely and the design must say so.

## Production notes

- **Deadline ladder.** Set the caller's deadline first, then derive the per-attempt timeout, then the dependency's own timeout, each strictly smaller. A 4 s API budget with a 5 s provider timeout guarantees abandoned work.
- **Propagate the deadline.** Pass a remaining-budget header or a context deadline downstream; without it, a retry at the edge restarts the clock while every hop believes it has full time.
- **Jitter everywhere, including retries of retries.** Add jitter to reconnect delays, cache refresh, and cron schedule alignment for the same reason.
- **Respect `Retry-After` and exceed it slightly.** Add 10-20% on top so clients do not arrive in a synchronized wave at the exact boundary the server set.
- **Retry logging.** One structured log per attempt with the logical operation id, attempt number, delay, and classification. Without the attempt number, a retry storm looks like a traffic spike with no explanation.
- **Do not retry inside a transaction.** A retry inside an open transaction holds locks for the whole backoff window; let the transaction roll back and retry the unit of work.
- **Hedge only for reads.** Sending a duplicate read after a p95 delay is safe and cuts tail latency; doing it for a write creates the duplicate the idempotency key was supposed to prevent.

## Bottlenecks

- **Synchronized retries.** No jitter means every client retries at the same instant, producing a square-wave load profile that is worse than the original failure.
- **Attempt multiplication.** Four layers of retries multiply; the dependency sees exponential traffic exactly when it is weakest.
- **Held sockets.** A retry loop with a long timeout keeps the connection, the memory, and the pool slot for the full duration.
- **Backoff without a cap.** `base * 2^n` without a ceiling means the fifth attempt waits minutes and the request outlives the caller.
- **Idempotency-store growth.** Keys accumulate; without a TTL and an index, deduplication becomes a slow table scan on the write path.
- **Retry queue depth.** A queue that retries aggressively converts a dependency outage into a backlog that takes longer to drain than the outage lasted.
- **Connection pool churn.** Retries against a dead endpoint reopen sockets continuously, which shows up as `EADDRNOTAVAIL` and ephemeral port exhaustion.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| More retries | Higher success under flakiness | More load and latency |
| Longer backoff | Smoother recovery | Slower user feedback |
| No jitter | Predictable timing | Synchronized retry storms |
| Full jitter | Best herd protection | Highly variable latency |
| Retry budget | Protects dependencies | Some requests fail fast |
| Circuit breaker | Stops doomed calls | State and tuning |
| In-process retry | Simple, immediate | Lost on crash; no shared state |
| Queue retry | Durable, observable, capped | Delayed recovery |
| Idempotency key | Safe retries | Storage and a key contract with the provider |
| Deadline propagation | No abandoned work | Every hop must support it |
| Hedged reads | Low tail latency | Extra load on every slow read |

## Common mistakes

- Retrying every exception, including validation errors that will fail identically forever.
- Retrying a `POST` without an idempotency key and calling the duplicate "rare".
- Using a fixed 100 ms delay with no jitter, then wondering why the dependency sees flat-topped spikes.
- Counting retries as separate requests in the error-rate metric, which hides the real failure rate.
- Setting a per-attempt timeout equal to the caller's full budget, so the retry never gets to run.
- Retrying inside a database transaction and holding row locks through the backoff.
- Letting four layers each retry so one action becomes dozens of calls.
- Ignoring `Retry-After` and retrying immediately into the same rate limiter.
- Treating a timeout as proof the operation did not happen.
- Generating a new idempotency key for each attempt, which defeats deduplication entirely.
- Never expiring idempotency keys, so the dedupe table grows without bound.
- Retrying from the queue without a dead-letter path, so a poison job loops forever.

## Metrics to watch

- Retry rate per dependency, and the ratio of attempts to logical operations.
- Attempt-count histogram per operation — a rising p95 attempt count predicts an outage.
- Error rate split by classification: retryable versus permanent.
- `429` rate and `Retry-After` compliance, measured as the gap between the header and the next attempt.
- Dependency p99 and error rate during your retry peaks, to detect self-inflicted amplification.
- Retry budget consumption per pod and per dependency.
- Duplicate business keys created per hour: charges, orders, emails.
- Requests that exceed the caller's deadline, plus the time from first attempt to final outcome.
- Circuit breaker state transitions and rejected calls.

## Key takeaways

- Retry only transient failures; a permanent error will fail identically on every attempt.
- Exponential backoff with full jitter is the default; the jitter is what prevents the storm.
- Cap attempts, cap total time with a deadline, and cap aggregate retries with a budget.
- A timeout means the outcome is unknown, so the operation must be idempotent before you retry it.
- Derive the idempotency key from the business action, not from the attempt.
- Pick one layer to own retries; stacked retries multiply into an outage.
- Respect `Retry-After`, and alert on retry rate rather than on error rate alone.

## Next

Read [Duplicate requests](/topics/duplicate-requests) for the idempotency key contract in depth, then [Failing services](/topics/failing-services) for the breaker that stops retrying a dependency that is already down.
