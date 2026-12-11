---
title: Production issues
summary: Structured logs, RED and USE metrics, and distributed tracing with correlation ids so incidents are diagnosable instead of mysterious.
difficulty: advanced
topic: production-issues
catalogTracks: [backend-system-design]
tags: [scenario, observability, logging, metrics, tracing, alerting]
objectives:
  - Instrument logs, metrics, and traces with a shared correlation id
  - Choose the right metric family for the symptom
  - Build dashboards and alerts that answer real questions
  - Reduce noise and cost without losing diagnosis
---

## Overview

Production issues are hard to fix when the system is a black box. Observability is the ability to ask new questions without shipping new code. The three pillars are logs, metrics, and traces, joined by a correlation id.

## Symptom

An incident starts and the team cannot answer basic questions: which endpoint, which version, which dependency, which users. Logs are unstructured, metrics are missing, and traces stop at the service boundary.

## Diagnose first

```mermaid title="Observability pipeline"
flowchart LR
  App[Application] --> Logs[Structured logs]
  App --> Metrics[Metrics]
  App --> Traces[Traces]
  Logs --> Store[(Log store)]
  Metrics --> TSDB[(Time-series DB)]
  Traces --> TraceStore[(Trace store)]
  Store --> Dash[Dashboards and alerts]
  TSDB --> Dash
  TraceStore --> Dash
```

## Instrumentation

```ts title="observability/logger.ts"
import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "api", region: process.env.REGION, version: process.env.VERSION },
});

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const traceId = req.header("x-trace-id") ?? crypto.randomUUID();
  req.traceId = traceId;
  res.setHeader("x-trace-id", traceId);
  const started = performance.now();

  res.on("finish", () => {
    logger.info({
      traceId,
      method: req.method,
      route: req.route?.path ?? req.path,
      status: res.statusCode,
      durationMs: Math.round(performance.now() - started),
      userId: req.user?.id,
    });
  });
  next();
}
```

- **Logs** — structured JSON with level, timestamp, service, trace id, route, and status. Never log secrets or full payloads.
- **Metrics** — counters, gauges, and histograms. Use RED for request services (rate, errors, duration) and USE for resources (utilization, saturation, errors).
- **Traces** — spans across services and dependencies, propagated with a trace context header.

## Alerts that matter

- Alert on SLO burn rate, not on every CPU spike.
- Page on user-facing symptoms; open tickets for capacity trends.
- Include a runbook link and the trace query in the alert.
- Deduplicate related alerts.
- Review alerts after every incident and remove noisy ones.

## Dashboards

| Dashboard | Questions it answers |
| --- | --- |
| Service health | Request rate, error rate, latency by route |
| Dependencies | External latency, error rate, breaker state |
| Database | Connections, slow queries, replication lag |
| Saturation | CPU, memory, queue depth, disk |
| Release | Version, canary, error regression |

## Cost and retention

- Sample traces and keep high-resolution metrics for a short window.
- Aggregate logs into metrics for long-term trends.
- Set retention by data type.
- Scrub personal data before storage.

## Prevention

- Add observability in the same pull request as the feature.
- Propagate trace context through queues and HTTP clients.
- Test dashboards and alerts in staging.
- Review incident timelines and fill instrumentation gaps.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Full tracing | Deep diagnosis | Storage and overhead |
| Sampling | Lower cost | Missing rare traces |
| Many alerts | Fast detection | Alert fatigue |
| SLO-based alerts | User-focused | Requires SLO work |
| Long retention | Historical analysis | Cost |

## Key takeaways

- Join logs, metrics, and traces with a correlation id.
- Instrument requests with structured logs and histograms.
- Alert on user-facing SLOs, not raw resource spikes.
- Review observability after every incident.

## Next

You have covered all forty system design entries. Return to the [system design solutions](/system-design) or the [guided lesson hub](/topics).
