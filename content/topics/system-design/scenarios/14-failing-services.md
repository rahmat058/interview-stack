---
title: Failing services
summary: Detect a failing dependency, stop calling it, and fail fast with a fallback instead of cascading the outage.
difficulty: intermediate
topic: failing-services
catalogTracks: [backend-system-design]
tags: [scenario, circuit-breaker, resilience, fallback, dependencies]
objectives:
  - Recognize cascading failure from a slow or failing dependency
  - Implement a circuit breaker with closed, open, and half-open states
  - Add timeouts and fallbacks
  - Tune thresholds without hiding normal transient errors
---

## Overview

When a dependency slows down, retries and blocked threads turn one failure into an outage. A circuit breaker stops calling a known-failing dependency, fails fast, and probes recovery.

## Symptom

Error rates rise across unrelated endpoints. Threads or connections are stuck waiting on one service. CPU may be low because the system is waiting, not computing. Restarting helps briefly.

## Diagnose first

```mermaid title="Circuit breaker states"
stateDiagram-v2
  [*] --> Closed
  Closed --> Open: failure threshold exceeded
  Open --> HalfOpen: cooldown elapsed
  HalfOpen --> Closed: probe succeeds
  HalfOpen --> Open: probe fails
```

## Fix

```ts title="resilience/circuit-breaker.ts"
type State = "closed" | "open" | "half-open";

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

Wrap every external dependency with a timeout, a breaker, and a fallback where the product allows it. A fallback can be cached data, a default value, or a friendly error.

## Tuning

- Count only dependency failures, not validation errors.
- Use a rolling window rather than a lifetime counter.
- Set a cooldown long enough for the dependency to recover.
- In half-open, allow one probe request, not the full traffic.
- Emit metrics for state changes and rejected calls.

## Prevention

- Add per-dependency timeouts.
- Isolate resource pools with bulkheads.
- Cache read paths that can tolerate staleness.
- Test dependency failure with fault injection.
- Alert on breaker-open events.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Circuit breaker | Prevents cascading failure | False opens without tuning |
| Fallback | Keeps UX working | Stale or partial data |
| Low threshold | Fast protection | Trips on normal blips |
| Long cooldown | Avoids hammering | Slower recovery |
| No breaker | Simpler | One dependency can take you down |

## Key takeaways

- Stop calling a dependency that is failing.
- Fail fast instead of holding resources.
- Use cached or degraded fallbacks where possible.
- Emit metrics for breaker state and rejected requests.

## Next

Read [Single point of failure](/topics/single-point-of-failure) for infrastructure-level resilience.
