---
title: Production issues
summary: How a 23 percent checkout error rate stayed invisible for 26 minutes — structured logs, RED and USE metrics, distributed tracing with context propagation, exemplars, and SLO burn alerts that page on user pain instead of a nightly batch job.
difficulty: advanced
topic: production-issues
catalogTracks: [backend-system-design]
tags: [scenario, observability, logging, metrics, tracing, alerting, slo, opentelemetry]
objectives:
  - Instrument logs, metrics, and traces with a shared correlation id
  - Propagate trace context across HTTP calls, queues, and workers
  - Choose the right metric family for the symptom
  - Build dashboards and alerts that answer real questions
  - Control cardinality, sampling, and retention cost without losing diagnosis
---

## Overview

The scenario is the checkout path on `shop.example.com` on 12 May 2026. Traffic was normal — 1,400 requests per second at peak, about 900 of them to `POST /api/checkout`. At 18:42 UTC a release (`api@2026-05-12.4`) rolled out. Within four minutes, checkout error rate went from 0.4 percent to 23 percent. The site looked up, the dashboard looked green, and the only page that fired was `CPU > 85%` on a search node that was running its nightly reindex.

The on-call engineer spent 26 minutes finding the problem, and the path is instructive. The logs were plain text lines like `fraud check failed`, with no request id and no route, so they could not be joined to a request. The service dashboard showed a single aggregate 5xx ratio that had moved from 0.2 percent to 1.8 percent — visibly bad, but with no route label, it did not say checkout was at 23 percent while browse was at 0.1 percent. The traces were sampled at 100 percent but retained for one day, and the checkout span had no child span for the fraud-check call because a custom HTTP wrapper had bypassed the instrumentation. Nobody could see that a config change had reduced the vendor client's connection pool to 2 while leaving its timeout at 30 seconds, so each checkout waited in a queue of its own making.

Every ingredient of a fast diagnosis existed somewhere in the stack. None of them were joined. Observability is not the presence of logs, metrics, and traces; it is the ability to go from a user-visible symptom to the specific request, dependency, and version in a few minutes without shipping new code.

## Symptom

| Observation | What it tells you |
| --- | --- |
| An incident is found by a customer, not an alert | Alerting covers resources, not user-visible symptoms |
| Dashboard shows a mild aggregate increase while one route is broken | Metrics have no route or status labels |
| Logs cannot be tied to a request or a trace | No correlation id, or it is not in the log line |
| Trace stops at the service boundary | Context is not propagated to the dependency or the queue |
| The team cannot say which version is deployed per instance | No version label in logs, metrics, or spans |
| Alert fires for a batch job during a checkout outage | Alerts are not ranked by user impact |
| Post-incident review cannot reconstruct the timeline | Retention is too short, or events are not queryable |

The signature of an instrumentation gap is a cheap question that takes an expensive answer. "Which endpoint, which version, which dependency, which users, started when?" should take one query each. If any of them requires a deploy, the gap is the incident.

## Diagnose

Start with what the system can already answer, and treat each unanswerable question as a defect.

```mermaid title="Telemetry pipeline and the query loop"
flowchart LR
  Edge[Nginx access log] --> Collector
  API[API and workers] --> SDK[OpenTelemetry SDK]
  SDK --> Collector[OTel Collector]
  Collector --> Logs[(Log store)]
  Collector --> Metrics[(Metrics TSDB)]
  Collector --> Traces[(Trace store)]
  Metrics --> Alerts[SLO burn alerts]
  Metrics --> Exemplars[Exemplars]
  Exemplars --> Traces
  Alerts --> Runbook[Runbook and dashboard]
  Traces --> Runbook
  Logs --> Runbook
```

```mermaid title="The checkout trace that was missing"
sequenceDiagram
  participant C as Client
  participant E as Nginx
  participant A as Checkout API
  participant F as Fraud vendor
  C->>E: POST /api/checkout with traceparent
  E->>A: proxy with request id
  A->>A: pool acquire wait 2.8 s
  A->>F: POST /risk-check at 30 s timeout
  F-->>A: 200 after 40 ms when it gets a slot
  A-->>E: 504 vendor call exceeded deadline
  E-->>C: 502 with x-request-id
  Note over A,F: no child span, so the wait was invisible
```

The diagnostic sequence that should have taken two minutes:

1. **Scope by route.** Error rate by route and status, not aggregate. `checkout` at 23 percent and `browse` at 0.1 percent localises the failure immediately.
2. **Scope by version.** Split the same metric by `version`. The error rate started exactly at the rollout of `2026-05-12.4`.
3. **Follow one failing request.** Take a trace id from a 502 response header, open the trace, and read the span durations. A 2.8-second gap before the vendor span is the answer.
4. **Confirm with logs.** The same trace id should appear in the application log with the dependency name, error class, and attempt count.

If any step requires quoting a request id from a customer screenshot, that step is uninstrumented.

## What observability does — and what it does not do

| Observability does | Why it matters in an incident |
| --- | --- |
| Joins logs, metrics, and traces with one id | Turns three disjoint stores into one investigation |
| Measures rates, errors, and durations per route | Localises a failure to a fraction of traffic |
| Measures resources with utilization, saturation, errors | Explains why a healthy service became unhealthy |
| Records the request path across services and queues | Shows where the time went, not just that it went |
| Links metrics to example traces | One click from "checkout p99 is 5 s" to a slow request |
| Powers SLOs and error budgets | Converts user pain into a release decision |
| Preserves a timeline for the post-incident review | Makes the next incident cheaper |

| Observability does not do by itself | Use instead |
| --- | --- |
| Explain a cause without a hypothesis and a query | A runbook, and an engineer who knows the system |
| Detect business incorrectness, such as a wrong price | Assertions, reconciliation jobs, and synthetic transactions |
| Debug code paths that were never instrumented | A deploy that adds spans, which is the cost of a gap |
| Replace tests, code review, or load testing | Those, plus production verification |
| Capture every event forever | Sampling, aggregation, and retention tiers |
| Prove causality from correlation | Controlled comparison: by version, by region, by customer |
| Fix a missing timeout or an unbounded queue | Code and configuration |
| Stay affordable without cardinality discipline | Label budgets and aggregation at the collector |

> [!INFO]
> Labels are the cost driver. A metric with `route`, `status`, `version`, `region`, and `customer_id` has a cardinality that multiplies: 200 routes × 10 statuses × 40 versions × 4 regions × 50,000 customers is 16 billion series, which will take down your metrics backend before it explains anything. Keep high-cardinality dimensions in traces and logs, and keep metrics to bounded label sets.

## How it works

A trace is a tree of spans sharing a trace id. Each span has an id, a parent id, a start time, a duration, and attributes. Context propagation is what makes the tree exist across process boundaries: the W3C `traceparent` header carries the trace id, the parent span id, and sampling flags, and instrumentation reads it from the incoming request and injects it into outgoing HTTP calls, database calls, and queue messages. Without propagation you get a collection of unrelated one-span traces.

Metrics come in three shapes. Counters only increase and become rates. Gauges go up and down, such as pool size or queue depth. Histograms record a distribution in buckets, which is the only correct way to compute a p99 across many instances: averaging per-instance percentiles produces a number that is not the percentile of anything. RED (rate, errors, duration) describes request-driven services; USE (utilization, saturation, errors) describes resources. Both are needed because a service can be slow with no saturated resource, and a resource can be saturated with no user impact yet.

Logs are the detail layer: high cardinality, high volume, expensive to query at scale. Structured JSON with a stable schema is what makes them queryable; the trace id is what makes them joinable. Emitting one line per request with `traceId`, `route`, `status`, `durationMs`, and `version` covers most incident questions, and debug-level lines can be sampled or dropped.

Alerting sits on top. Resource alerts are cheap and noisy; SLO burn-rate alerts are slower to detect a single blip but far more accurate about user pain. A multi-window burn-rate rule — a fast window for pages, a slow window for tickets — is the difference between paging on the checkout outage and paging on a reindex.

## Fix

The fix has two halves: instrument every boundary so a failing request can be followed, and alert on the symptom users experience instead of on a resource that happened to spike.

```ts title="observability/logger.ts" tab="Express" group="obs-logger" groupTitle="Request instrumentation in both frameworks"
import pino from "pino";
import { context, trace } from "@opentelemetry/api";
import type { NextFunction, Request, Response } from "express";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: {
    service: "api",
    region: process.env.REGION,
    version: process.env.VERSION,
  },
});

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  // Prefer the id propagated from the edge or the caller; generate one otherwise.
  const traceId = req.header("x-trace-id") ?? crypto.randomUUID();
  req.traceId = traceId;
  res.setHeader("x-trace-id", traceId);

  // Bind the id to the request-scoped logger so every line joins the trace.
  const log = logger.child({ traceId });
  const started = performance.now();

  res.on("finish", () => {
    log.info({
      traceId,
      // The route template, not the raw path: /api/orders/:id, never /api/orders/42.
      route: req.route?.path ?? req.path,
      method: req.method,
      status: res.statusCode,
      durationMs: Math.round(performance.now() - started),
      userId: req.user?.id,
      version: process.env.VERSION,
    });
  });

  // Attach the attributes the span needs so metrics and traces agree.
  const span = trace.getSpan(context.active());
  span?.setAttribute("app.route", req.route?.path ?? req.path);
  span?.setAttribute("app.version", process.env.VERSION ?? "unknown");

  next();
}
```

```ts title="observability/logging.interceptor.ts" tab="NestJS" group="obs-logger"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { context, trace } from "@opentelemetry/api";
import { Observable, tap } from "rxjs";
import { logger } from "./logger";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(execContext: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = execContext.switchToHttp().getRequest();
    const traceId: string =
      request.headers["x-trace-id"] ?? crypto.randomUUID();
    request.traceId = traceId;

    const started = performance.now();
    const span = trace.getSpan(context.active());
    span?.setAttribute("app.route", execContext.getHandler().name);

    return next.handle().pipe(
      tap(() => {
        logger.info({
          traceId,
          route: request.route?.path ?? request.path,
          method: request.method,
          status: 200,
          durationMs: Math.round(performance.now() - started),
          version: process.env.VERSION,
        });
      })
    );
  }
}
```

```ts title="clients/fraud.ts" tab="HTTP call" group="obs-context" groupTitle="Propagating context across boundaries"
import { context, propagation, SpanKind, trace } from "@opentelemetry/api";

const tracer = trace.getTracer("checkout");

export async function checkRisk(orderId: string, payload: unknown) {
  // One span per dependency call, with the queueing time visible separately.
  return tracer.startActiveSpan(
    "fraud.check",
    { kind: SpanKind.CLIENT },
    async (span) => {
      span.setAttribute("peer.service", "fraud-vendor");
      span.setAttribute("http.request.method", "POST");

      const headers: Record<string, string> = { "content-type": "application/json" };
      // Injects the W3C traceparent header so the vendor side can continue the trace.
      propagation.inject(context.active(), headers);

      try {
        const response = await fetch(`${VENDOR_URL}/risk`, {
          method: "POST",
          headers,
          body: JSON.stringify({ orderId, payload }),
          signal: AbortSignal.timeout(2_000),
        });
        span.setAttribute("http.response.status_code", response.status);
        return await response.json();
      } catch (error) {
        span.recordException(error as Error);
        span.setStatus({ code: 2, message: (error as Error).message });
        throw error;
      } finally {
        span.end();
      }
    }
  );
}
```

```ts title="workers/email.worker.ts" tab="Queue job" group="obs-context"
import { context, propagation, trace } from "@opentelemetry/api";
import { Queue, Worker } from "bullmq";

// Serialise the trace context into the job so the worker's span has a parent.
const queue = new Queue("emails", { connection: redis });

const carrier: Record<string, string> = {};
propagation.inject(context.active(), carrier);
await queue.add("welcome", { userId: "42", traceContext: carrier });

new Worker(
  "emails",
  async (job) => {
    const parent = propagation.extract(context.active(), job.data.traceContext ?? {});
    return context.with(parent, () =>
      trace.getTracer("worker").startActiveSpan("email.send", async (span) => {
        span.setAttribute("job.id", job.id ?? "unknown");
        await sendWelcomeEmail(job.data.userId);
        span.end();
      })
    );
  },
  { connection: redis }
);
```

```yaml title="alerts/naive.yml" tab="Naive" group="obs-alert" groupTitle="Alerting on resources versus user pain"
groups:
  - name: host
    rules:
      - alert: HighCpu
        expr: node_cpu_utilization > 0.85
        for: 10m
        # Pages during a nightly reindex and stays silent during a checkout outage.
        labels: { severity: page }
```

```yaml title="alerts/slo.yml" tab="SLO burn" group="obs-alert"
groups:
  - name: checkout-slo
    rules:
      # 99.9 percent availability target means a 0.1 percent error budget.
      # Burning 14.4x that budget over 5 minutes is a fast, user-visible problem.
      - alert: CheckoutErrorBudgetFastBurn
        expr: |
          (
            sum(rate(http_server_request_duration_seconds_count{route="/api/checkout",status=~"5.."}[5m]))
            /
            sum(rate(http_server_request_duration_seconds_count{route="/api/checkout"}[5m]))
          ) > (14.4 * 0.001)
        for: 2m
        labels: { severity: page, team: checkout }
        annotations:
          summary: "Checkout is burning error budget 14x too fast"
          runbook: "https://runbooks.example.com/checkout-errors"
          dashboard: "https://dash.example.com/d/checkout?var-version=$version"

      # Latency is part of the same SLO: p99 over 2 s at 99 percent of requests.
      - alert: CheckoutLatencyBurn
        expr: |
          histogram_quantile(
            0.99,
            sum by (le) (rate(http_server_request_duration_seconds_bucket{route="/api/checkout"}[5m]))
          ) > 2
        for: 5m
        labels: { severity: ticket, team: checkout }
```

Route labels come from the route *template*, never the raw path. `route="/api/orders/:id"` is bounded; `route="/api/orders/9f3..."` is unbounded cardinality and will eventually break the metrics backend. Metric names in the examples use the OpenTelemetry HTTP server duration histogram after exporter sanitisation; confirm the exact names your pipeline emits before copying the expressions.

## Alerts that matter

- Alert on SLO burn rate, not on every CPU spike. Page on the fast burn, ticket on the slow burn.
- Page on user-facing symptoms; open tickets for capacity trends.
- Include a runbook link, a dashboard with the relevant variable preselected, and the trace query in the alert body.
- Label every alert with the owning team, so routing does not need a human decision at 03:00.
- Deduplicate related alerts: one incident should produce one page, not nine.
- Review alerts after every incident, and delete the ones nobody acted on.

> [!WARNING]
> Alert fatigue is a reliability risk, not an annoyance. A team that receives thirty pages a week starts acknowledging without reading, and the real page gets the same treatment. Every noisy alert spends the attention that the next incident needs. Treat "we ignored it because it always fires" as a post-incident action item, not as a personality trait.

## Dashboards

| Dashboard | Questions it answers |
| --- | --- |
| Service health | Request rate, error rate, latency by route and version |
| Dependencies | External latency, error rate, breaker state, timeout counts |
| Database | Connections, pool wait, slow queries, replication lag |
| Saturation | CPU, memory, queue depth, disk, file descriptors |
| Release | Version, canary, error regression, deploy markers |
| SLO | Error budget remaining, burn rate, top contributors to bad events |

Deploy markers belong on every dashboard. An incident timeline that starts with "the graph changed at 18:42" needs "a deploy finished at 18:41" next to it, and that annotation is the cheapest observability feature you can build.

## Cost and retention

- Sample traces and keep high-resolution metrics for a short window: raw for days, aggregates for a year.
- Aggregate logs into metrics for long-term trends; keep full-text logs for the window you actually investigate in.
- Set retention by data type: traces days, logs weeks, metrics months with rollups.
- Scrub personal data before storage — logs and traces are a second copy of your database with weaker access control.
- Keep the audit trail separate from the debug log; nobody wants the debug log retained for seven years.
- Review cost per service quarterly; telemetry usually grows faster than traffic.

## Production notes

- **Instrument in the same pull request as the feature.** A new dependency with no span and no metric is a gap that shows up during the incident that needs it.
- **Run an OpenTelemetry Collector between applications and backends.** Batching, sampling, attribute scrubbing, and fan-out to more than one backend all belong there, not in the process.
- **Log once per request, not once per line, unless there is a reason.** A single structured line with route, status, duration, version, and trace id answers most questions at a fraction of the volume.
- **Never log secrets or full payloads.** Redact at the logger, not in the query, and treat headers as sensitive by default.
- **Bound label sets at the instrumentation layer.** Enforce an allowlist of labels in code review; a single `user_id` label can multiply a metric by millions of series.
- **Keep pino's output non-blocking.** Log to stdout and let the platform collect it; synchronous file writes in the request path add latency under load.
- **Test the pipeline in staging.** Send a failing request in staging and confirm it appears in logs, metrics, and traces with the same id before you trust it in production.
- **Record the triage ritual.** One page that says "error rate by route, then by version, then open a trace, then check the dependency dashboard" turns 26 minutes into 6.

## Bottlenecks

- **Collector throughput.** A single collector becomes a bottleneck or a single point of failure for all telemetry; run more than one and batch aggressively.
- **Cardinality.** High-cardinality labels blow up memory and query time in the metrics store; this is the most common self-inflicted observability outage.
- **Trace volume.** 100 percent head sampling at high request rates is expensive; tail sampling keeps the interesting traces for less money.
- **Log volume in the hot path.** Per-line synchronous logging, or debug logs left on in a hot loop, costs latency and money at the same time.
- **Scrape and retention resolution.** One-second resolution retained for a year is a capacity plan, not a configuration.
- **Query time on wide time ranges.** Dashboards that scan ninety days of raw series time out exactly when someone needs them.
- **Exemplar support.** Without exemplars, the jump from a metric spike to a trace is manual, which is the step that took 26 minutes.
- **Trace context loss across queues and workers.** An uninstrumented consumer breaks the tree, and the gap is invisible from the outside.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Full tracing | Deep diagnosis, no guessing | Storage, network, and SDK overhead |
| Head sampling | Predictable cost, simple | Rare slow traces are the ones dropped |
| Tail sampling | Keeps errors and outliers | Collector memory and a stateful pipeline |
| Many alerts | Fast detection of anything | Alert fatigue and ignored pages |
| SLO-based alerts | User-focused, fewer pages | Requires SLOs, budgets, and agreement |
| Structured logs only | Cheap, greppable, joinable | No distribution or aggregation |
| Long retention | Historical analysis and audits | Cost growing faster than traffic |
| Rich labels | Slice by anything | Cardinality risk and backend instability |
| Single backend | One place to look | Vendor coupling and one blast radius |

## Common mistakes

- Paging on CPU instead of on user-visible error budget burn.
- Aggregating error rate across all routes, which hides a broken endpoint behind healthy traffic.
- Logging the raw URL path into a metric label, then wondering why the series count explodes.
- Putting a customer id, order id, or trace id in a metric label.
- Starting a span but forgetting to propagate `traceparent` to the dependency or the queue.
- Sampling out the errors: uniform head sampling keeps the wrong 1 percent.
- Averaging p99 values from per-instance series and calling the result a percentile.
- Instrumenting the API but not the worker, so every asynchronous failure is invisible.
- Keeping a single day of traces and needing two days during a weekly incident review.
- Logging secrets or full request bodies, creating a second copy of sensitive data.
- Writing dashboards with no deploy markers, then guessing which change caused the regression.
- Adding telemetry without a runbook link, so the alert says "checkout errors" and stops there.

## Metrics to watch

- **RED per route and version:** request rate, error rate, and duration p50/p95/p99.
- **USE per resource:** utilization, saturation (queue depth, pool wait), and errors for CPU, memory, disk, and connections.
- **SLO burn rate:** fast window for paging, slow window for tickets, plus remaining error budget.
- **Dependency health:** latency and error rate per external call, timeout count, and breaker state.
- **Detection and recovery:** MTTD and MTTR per incident, trended over months.
- **Alert quality:** pages per week, percentage acknowledged without action, and percentage with a runbook.
- **Telemetry cost per service:** bytes ingested, series count, and storage by signal type.
- **Pipeline health:** collector queue depth, dropped spans, dropped logs, and export failures.
- **Trace coverage:** percentage of requests with a complete span tree, and services missing instrumentation.
- **Cardinality:** top label sets by series count, reviewed like any other capacity number.

## Prevention

- Add observability in the same pull request as the feature, and review it as part of the change.
- Propagate trace context through HTTP clients, message queues, and background workers, and assert it in a test.
- Define SLOs per user journey, not per service, and derive alerts from them.
- Put a runbook link and a preselected dashboard in every alert.
- Review incident timelines and fill instrumentation gaps as action items with owners.
- Test dashboards and alerts in staging, including a deliberately induced failure.
- Keep a cardinality and retention budget per team, reviewed quarterly with the cost.

## Key takeaways

- Join logs, metrics, and traces with one correlation id; separate stores are not observability.
- Instrument requests with structured logs, route-labelled histograms, and trace context that survives queues.
- Localise before you explain: error rate by route, then by version, then open a trace.
- Alert on user-facing SLO burn, not raw resource spikes; every noisy alert spends attention the next incident needs.
- Keep labels bounded; high cardinality is the most common self-inflicted telemetry outage.
- Sample what is expensive, never what is interesting, and never sample out the errors.
- Review observability after every incident, because the gap you found is the gap you still have.

## Next

You have covered all forty system design entries. Return to the [system design solutions](/system-design) or the guided lesson hub [/topics](/topics) for the next track.
