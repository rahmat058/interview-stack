---
title: Temporary failures
summary: Retry only transient errors with exponential backoff and jitter, cap attempts, and make the operation idempotent.
difficulty: intermediate
topic: temporary-failures
catalogTracks: [backend-system-design]
tags: [scenario, retries, backoff, jitter, idempotency, resilience]
objectives:
  - Distinguish transient from permanent failures
  - Apply exponential backoff with jitter
  - Bound retries and avoid retry storms
  - Make retried operations idempotent
---

## Overview

Networks drop packets, providers rate-limit, and databases fail over. Retries turn transient failures into eventual success, but naive retries create synchronized storms and duplicate side effects.

## Symptom

Intermittent `5xx`, timeouts, or `429` responses. Error rates spike, then recover. Retry traffic multiplies the load, and duplicate writes appear.

## Diagnose first

```mermaid title="Retry decision"
flowchart TD
  Error[Request failed] --> Transient{Transient}
  Transient -->|timeout or 5xx or 429| Retry[Retry with backoff]
  Transient -->|4xx validation| Fail[Return error]
  Retry --> Budget{Attempts left}
  Budget -->|yes| Jitter[Add jitter and retry]
  Budget -->|no| DLQ[Fail and alert]
  Jitter --> Idempotent{Operation idempotent}
  Idempotent -->|no| Fix[Add idempotency key first]
```

## Fix

```ts title="resilience/retry.ts"
export async function retry<T>(
  operation: () => Promise<T>,
  options: { attempts?: number; baseMs?: number; maxMs?: number; isRetryable: (error: unknown) => boolean }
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
      const jitter = Math.random() * backoff;
      await new Promise((resolve) => setTimeout(resolve, backoff + jitter));
    }
  }

  throw lastError;
}
```

Retry only timeouts, connection resets, `502`, `503`, `504`, and `429`. Do not retry `400`, `401`, `403`, `404`, or validation failures. Respect `Retry-After`.

## Idempotency

A retry must not create a second payment, order, or email. Send an idempotency key and require the receiver to deduplicate. For internal writes, use a unique constraint on the operation key.

```ts title="resilience/idempotent-write.ts"
await db.query(
  `INSERT INTO operations (key, status) VALUES ($1, 'started')
   ON CONFLICT (key) DO NOTHING RETURNING key`,
  [operationKey]
);
```

If the insert returns no row, the operation already started; read its status instead of repeating the side effect.

## Prevention

- Use a retry budget so retries cannot exceed a fraction of normal traffic.
- Add circuit breakers to stop retrying a dependency that is fully down.
- Log attempt counts and final failures.
- Alert on retry rate, not only on error rate.
- Test with fault injection.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| More retries | Higher success under flakiness | More load and latency |
| Longer backoff | Smoother recovery | Slower user feedback |
| No jitter | Predictable | Synchronized retry storms |
| Retry budget | Protects dependencies | Some requests fail fast |
| Circuit breaker | Stops doomed calls | State and tuning |

## Key takeaways

- Retry only transient failures.
- Use exponential backoff with jitter.
- Bound attempts and respect retry budgets.
- Never retry unless the operation is idempotent.

## Next

Read [Duplicate requests](/topics/duplicate-requests) for the idempotency details.
