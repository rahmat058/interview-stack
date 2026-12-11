---
title: Frontend testing, observability, and release safety
summary: Unit, component, and E2E tests, Playwright, visual regression, contract tests, CI gates, error tracking, RUM, analytics, canaries, and rollbacks.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, testing, playwright, observability, sentry, rum, ci, canary]
objectives:
  - Choose the right test level for the behavior under test
  - Build a CI gate that catches regressions before release
  - Instrument errors, performance, and product analytics safely
  - Release with canaries and a rollback plan
---

## Overview

Frontend quality has two halves: **prevention** (tests and CI) and **detection** (error tracking, real-user monitoring, analytics). A team with only unit tests ships broken flows; a team with only monitoring learns about breakage from users.

## Test levels

```mermaid title="Test pyramid and release gate"
flowchart TD
  Unit[Unit tests] --> Component[Component tests]
  Component --> E2E[E2E tests]
  E2E --> CI[CI gate]
  CI --> Canary[Canary release]
  Canary --> Monitor[Errors, RUM, analytics]
  Monitor -->|regression| Rollback[Rollback]
```

| Level | Scope | Tool | Speed |
| --- | --- | --- | --- |
| Unit | Pure functions, hooks | Vitest/Jest | Fastest |
| Component | Rendering and interaction | Testing Library | Fast |
| E2E | Real browser + backend | Playwright | Slow |
| Visual | Pixel diffs | Playwright snapshots | Medium |
| Contract | API shape | Schema or Pact | Medium |

Test behavior, not implementation. A test that asserts class names or internal state breaks on refactors without catching user-facing bugs.

```ts title="e2e/checkout.spec.ts"
import { expect, test } from "@playwright/test";

test("completes checkout", async ({ page }) => {
  await page.goto("/cart");
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByRole("heading", { name: "Order confirmed" })).toBeVisible();
});
```

Playwright locators by role and label double as accessibility checks. Use trace-on-failure and a small, stable E2E suite for critical flows.

## CI gates

- Type-check and lint on every pull request.
- Run unit and component tests with coverage thresholds on changed areas.
- Run E2E against a preview deployment for critical flows.
- Run visual regression on shared design-system components.
- Block on bundle-size budgets and accessibility audits.
- Validate API contracts so frontend and backend fail together.

## Error tracking and logging

```ts title="monitoring/sentry.ts"
import * as Sentry from "@sentry/browser";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  tracesSampleRate: 0.1,
  beforeSend(event) {
    if (event.request?.headers) delete event.request.headers.authorization;
    return event;
  },
});
```

- Capture unhandled errors and rejected promises.
- Attach release and source maps so stack traces are readable.
- Scrub secrets and personal data before sending.
- Group errors and alert on new or spiking signatures.
- Log meaningful user actions, not every click.

## Real-user monitoring and analytics

RUM measures LCP, INP, CLS, and route timings from actual users. Product analytics answers "what did users do"; session replay helps reproduce issues but must respect privacy. A/B testing needs a stable assignment key, a single metric, and a guardrail metric.

Instrument events with a schema and a naming convention. A dashboard nobody trusts is worse than no dashboard.

## Release safety

- Deploy behind a feature flag or canary percentage.
- Compare error rate, latency, and conversion between canary and baseline.
- Keep source maps and a one-click rollback.
- Automate rollback on a metric threshold when possible.
- Announce risky changes and watch the dashboards during the window.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Many E2E tests | Realistic coverage | Slow and flaky |
| Visual regression | Catches UI drift | Snapshot maintenance |
| Session replay | Reproduces issues | Privacy risk and payload size |
| High trace sampling | Better performance data | Cost and overhead |
| Canary releases | Limits blast radius | More deployment complexity |

## Common mistakes

- Testing implementation details instead of user behavior.
- Running E2E against a shared staging database.
- Shipping source maps only to the error vendor and not keeping them.
- Capturing form values or tokens in analytics.
- Releasing to 100% without watching error and latency metrics.

## Key takeaways

- Use the lowest test level that can catch the bug.
- Critical user flows deserve E2E; shared components deserve visual tests.
- Error tracking, RUM, and analytics are complementary.
- Release with a canary, a rollback path, and someone watching.

## Next

You have covered the frontend track. Continue with [System design fundamentals](/topics/scaling-caching-and-consistency) or return to the [guided lesson hub](/topics).
