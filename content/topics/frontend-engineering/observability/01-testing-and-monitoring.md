---
title: Frontend testing, observability, and release safety
summary: Unit, component, and E2E tests, Playwright, visual regression, contract tests, CI gates and performance budgets, error tracking with source maps, RUM for LCP and INP, analytics, canaries, and rollbacks.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, testing, playwright, observability, sentry, rum, ci, canary, web-vitals, react, nextjs]
objectives:
  - Choose the right test level for the behavior under test
  - Build a CI gate that catches regressions before release
  - Instrument errors, performance, and product analytics safely
  - Read LCP, INP, and CLS from real users and attribute a regression to a release
  - Release with a canary, a guardrail metric, and a rollback plan
---

## Overview

Frontend quality has two halves: **prevention** (tests and CI) and **detection** (error tracking, real-user monitoring, analytics). A team with only unit tests ships broken flows; a team with only monitoring learns about breakage from users.

The production scenario in this lesson is the storefront at `shop.example.com`: 140,000 sessions a day, four releases a day, nine teams merging into one app. The event that changed how the team worked was a checkout release that passed every gate. Unit tests were green, the E2E suite was green, the bundle was 2 KB smaller than the previous build. What the release also did was move the payment iframe behind an intersection observer, so on a mid-range Android phone the iframe mounted 700 ms later than before. LCP did not move. INP on "Pay" went from 180 ms to 620 ms for that device class, and checkout conversion dropped 3.1% over four days before anyone connected the two.

Nobody was watching the right signal. The error rate was flat, the test suite had no opinion about interaction latency, and the performance dashboard showed lab numbers from a CI runner with 16 GB of RAM. The fix was not more tests: it was a per-route performance budget enforced in CI, RUM segmented by device class, and a canary that compared INP between the new build and the baseline before going to 100%.

## What testing and observability do — and what they do not do

| They do | Why it matters |
| --- | --- |
| Prove a behavior still works after a change | Refactors stop being acts of faith |
| Fail a pull request before a user sees the bug | The cheapest place to catch a regression |
| Measure the experience of real devices and networks | A CI runner is not a mid-range Android phone |
| Attribute an error or a regression to a release and a route | "It got slower" becomes "this PR, this route, this device class" |
| Bound the blast radius of a release | A canary at 5% is a test with real traffic |
| Tell you what users actually do | Product decisions stop being guesses |

| They do not do by themselves | Use instead |
| --- | --- |
| Prove the app is correct | Types, code review, and server-side validation |
| Catch a visual regression | Visual snapshots on shared components, reviewed deliberately |
| Catch an accessibility regression | axe in component tests plus a keyboard path in E2E |
| Measure anything on a page that never loads | Uptime checks and server-side error rates |
| Explain why a metric moved | Release markers, route-level segmentation, and tracing |
| Replace a rollback plan | Versioned artifacts, feature flags, and a tested rollback |
| Guarantee data quality in analytics | A schema, a naming convention, and an owner per event |
| Make a flaky suite trustworthy | Quarantine, root-cause, and a flake budget |
| Work without consent and privacy review | A consent model, scrubbing, and data minimization |

> [!INFO]
> Test suites fail non-linearly. A test that passes 99.5% of the time sounds reliable; two hundred of them give a fully green run only about 37% of the time (`0.995^200`). That single calculation is why a large E2E suite becomes "just retry it", and why retries hide real bugs instead of fixing flakiness.

## How it works

Three mechanisms sit under this lesson, and they fail in different ways.

**The test pyramid is an economic argument.** A unit test runs in milliseconds and pinpoints a function; a component test renders a tree in a simulated DOM and costs tens of milliseconds; an E2E test boots a browser, a server, and a database, and costs seconds. The pyramid is not about prestige, it is about how many of each you can afford to run on every commit. Push a behavior down to the lowest level that can still catch the bug it protects.

**Error tracking is a grouping problem.** A browser sends an exception with a stack, a release, a URL, and a few breadcrumbs. The vendor hashes the normalized stack into a fingerprint, so ten thousand users hitting the same bug become one issue with a count — which is only true if the source maps are uploaded, because an unminified stack hashes differently on every build.

**RUM is a sampling and aggregation problem.** The browser reports observed performance entries — `largest-contentful-paint`, `event` timing, `layout-shift` — through `PerformanceObserver`. A small library turns those into LCP, INP, and CLS, and the page beacons them out with the route, the device class, the connection type, and the release. The backend aggregates to p75, which is the threshold the Core Web Vitals assessment uses: an average hides exactly the slow tail you are trying to fix.

```mermaid title="Test pyramid and release gate"
flowchart TD
  Unit[Unit tests] --> Component[Component tests]
  Component --> E2E[E2E tests]
  E2E --> CI[CI gate]
  CI --> Canary[Canary release]
  Canary --> Monitor[Errors, RUM, analytics]
  Monitor -->|regression| Rollback[Rollback]
```

```mermaid title="Real user metric from browser to alert"
flowchart LR
  Perf[PerformanceObserver entries] --> Vitals[web-vitals callbacks]
  Vitals --> Beacon[Send on page hide]
  Beacon --> Collector[Metric collector]
  Collector --> Store[(Time series store)]
  Store --> Dash[Route and device dashboards]
  Store --> Alert[Canary guardrail alerts]
  Release[Release marker] --> Store
```

The release marker is what makes the last two boxes useful. Without it, a dashboard shows a slow week; with it, the dashboard shows the exact deploy that changed the shape of the curve.

## Test levels

| Level | Scope | Tool | Speed |
| --- | --- | --- | --- |
| Unit | Pure functions, hooks | Vitest/Jest | Fastest |
| Component | Rendering and interaction | Testing Library | Fast |
| E2E | Real browser + backend | Playwright | Slow |
| Visual | Pixel diffs | Playwright snapshots | Medium |
| Contract | API shape | Schema or Pact | Medium |

Test behavior, not implementation. A test that asserts class names or internal state breaks on refactors without catching user-facing bugs.

| The bug | The cheapest level that catches it |
| --- | --- |
| A price formatted with the wrong currency | Unit |
| A disabled button that still submits | Component |
| An error message that is never announced | Component, with an accessibility assertion |
| A checkout that breaks because the API renamed a field | Contract |
| A login that redirects to the wrong route | E2E |
| A dialog that loses focus on close | E2E with keyboard assertions |
| A design-system button that changed padding | Visual |
| A route that got 300 KB heavier | The bundle budget, which is a gate rather than a test |
| Interaction latency that only appears on a slow phone | RUM, because no test machine reproduces it |

```ts tab="Unit" group="tests" groupTitle="The same checkout behavior at three levels"
import { describe, expect, it } from "vitest";
import { computeTotals, formatMoney } from "./totals";

describe("computeTotals", () => {
  it("applies the discount before tax", () => {
    const totals = computeTotals({ subtotalMinor: 12900, discountMinor: 2900, taxRate: 0.2 });
    expect(totals.taxMinor).toBe(2000);
    expect(totals.totalMinor).toBe(12000);
  });

  it("formats in the locale currency", () => {
    expect(formatMoney(12000, "de-DE", "EUR")).toMatch(/120,00/);
  });
});
```

```tsx tab="Component" group="tests"
// Testing Library asserts what a user perceives: a role, a name, an enabled state.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { CheckoutButton } from "./checkout-button";

test("does not submit while the cart is empty", async () => {
  const onSubmit = vi.fn();
  render(<CheckoutButton itemCount={0} onSubmit={onSubmit} />);

  const button = screen.getByRole("button", { name: "Checkout" });
  expect(button).toBeDisabled();

  await userEvent.click(button);
  expect(onSubmit).not.toHaveBeenCalled();
});
```

```ts tab="E2E" group="tests"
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

## Performance budgets in the gate

A budget is a number with a route attached, checked on every pull request. Lab numbers catch structural regressions; field numbers catch reality. Keep both, and never let a lab budget be the only thing between a regression and production.

| Metric | Budget | Where it is checked | What it catches |
| --- | --- | --- | --- |
| Initial JS per route | 170 KB gzip | Bundle report | A dependency added to a shared chunk |
| LCP p75 mobile | 2.5 s | Lighthouse CI, then RUM | A hero image or font regression |
| INP p75 | 200 ms | RUM | Long tasks from a new widget |
| CLS p75 | 0.1 | Lighthouse CI, then RUM | A late-loading banner or font swap |
| TTFB p75 | 800 ms | RUM | A slow server render or a cache miss |
| Critical-flow E2E duration | 90 s | CI | A suite that will be skipped next quarter |

```json title="Lighthouse CI assertions for the checkout route"
{
  "ci": {
    "collect": { "url": ["http://localhost:3000/cart", "http://localhost:3000/checkout"], "numberOfRuns": 3 },
    "assert": {
      "assertions": {
        "categories:performance": ["error", { "minScore": 0.85 }],
        "largest-contentful-paint": ["error", { "maxNumericValue": 2500 }],
        "cumulative-layout-shift": ["error", { "maxNumericValue": 0.1 }],
        "total-blocking-time": ["warn", { "maxNumericValue": 200 }],
        "resource-summary:script:size": ["error", { "maxNumericValue": 174080 }]
      }
    }
  }
}
```

Take the median of several runs, not the first one: a single Lighthouse run on shared CI hardware swings by hundreds of milliseconds, and a budget that flaps gets disabled by the third person who is blocked by it.

## CI gates

- Type-check and lint on every pull request.
- Run unit and component tests with coverage thresholds on changed areas.
- Run E2E against a preview deployment for critical flows.
- Run visual regression on shared design-system components.
- Block on bundle-size budgets and accessibility audits.
- Validate API contracts so frontend and backend fail together.

Order the gates by cost. Lint and types finish in under a minute and should fail first; unit and component tests next; then the build and budget check; then E2E against the preview deployment. Parallelize the independent ones, and cache the package install and the build output so the median pull request waits on the slowest gate, not the sum of all of them.

Coverage thresholds belong on changed lines, not on the repository. A global 80% threshold rewards tests written for getters and punishes a refactor that deletes dead code.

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

The two settings that decide whether this is useful are `release` and source maps. Tag every event with the commit SHA so an issue is attributable to a build, and upload maps in CI with the same release name — then delete them from the public artifact if you do not want the source readable in DevTools. Breadcrumbs are the other half: the last three user actions before an exception are usually the reproduction steps.

```tsx tab="React" group="errors" groupTitle="Where an error boundary reports in React and Next.js"
import { Component, type ErrorInfo, type ReactNode } from "react";
import * as Sentry from "@sentry/browser";

export class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // The component stack is what turns a minified error into a location.
    Sentry.captureException(error, { extra: { componentStack: info.componentStack } });
  }

  render() {
    if (this.state.failed) return <p>Something went wrong. Reload to continue.</p>;
    return this.props.children;
  }
}
```

```tsx tab="Next.js" group="errors"
"use client";

// app/checkout/error.tsx — the route-level boundary. It must be a Client
// Component, and it receives the error plus a reset function from the router.
import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

export default function CheckoutError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <section role="alert">
      <h2>Checkout hit an error</h2>
      <p>Your cart is safe. Try again, or contact support with reference {error.digest}.</p>
      <button type="button" onClick={reset}>
        Try again
      </button>
    </section>
  );
}
```

## Real-user monitoring and analytics

RUM measures LCP, INP, CLS, and route timings from actual users. Product analytics answers "what did users do"; session replay helps reproduce issues but must respect privacy. A/B testing needs a stable assignment key, a single metric, and a guardrail metric.

Instrument events with a schema and a naming convention. A dashboard nobody trusts is worse than no dashboard.

Four rules make RUM numbers trustworthy. Report on **page hide** and on visibility change, because a beacon sent on unload is often lost. Keep the **route** and the **release** on every metric, or you cannot attribute a change. Segment by **device class and connection type**, because a mobile p75 and a desktop p75 are different products. And record **INP attribution** where the library supports it — the element and the script that caused the long task — instead of guessing from a chart.

```tsx tab="React" group="rum" groupTitle="Reporting Core Web Vitals in React and Next.js"
import { useEffect } from "react";
import { onCLS, onINP, onLCP } from "web-vitals";

function report(metric: { name: string; value: number; id: string }) {
  const body = JSON.stringify({
    name: metric.name,
    value: metric.value,
    route: window.location.pathname,
    release: process.env.NEXT_PUBLIC_RELEASE,
    deviceMemory: (navigator as { deviceMemory?: number }).deviceMemory,
    // keepalive lets the request survive the page going away
  });

  navigator.sendBeacon("/api/rum", new Blob([body], { type: "application/json" }));
}

export function WebVitalsReporter() {
  useEffect(() => {
    // Registered once per app shell; each callback fires on user interaction
    // and on page hide, which is when the numbers are final.
    onLCP(report);
    onINP(report);
    onCLS(report);
  }, []);

  return null;
}
```

```tsx tab="Next.js" group="rum"
"use client";

// app/web-vitals.tsx — mounted once in the root layout. The Next.js hook
// supplies the same metrics and fires them on navigation as well.
import { useReportWebVitals } from "next/web-vitals";

export function WebVitals() {
  useReportWebVitals((metric) => {
    const body = JSON.stringify({
      name: metric.name,
      value: metric.value,
      route: window.location.pathname,
      release: process.env.NEXT_PUBLIC_RELEASE,
    });

    navigator.sendBeacon("/api/rum", new Blob([body], { type: "application/json" }));
  });

  return null;
}
```

Analytics is a separate pipeline with a different failure mode: a renamed event silently breaks a funnel that a team has been reading for a year. Version the event schema, validate it in CI, and alert when an event's daily volume drops to zero.

> [!WARNING]
> RUM numbers are biased by everyone who never reports. Ad blockers drop beacon requests to common analytics hosts, consent banners suppress collection for a share of traffic, older browsers emit no INP at all, and a single-page app that never fires a pagehide event loses the last metric of the session. Treat field data as a **trend to compare against itself** — canary versus baseline, this week versus last — not as an absolute count of your users, and always check the sample rate next to the number.

## Release safety

- Deploy behind a feature flag or canary percentage.
- Compare error rate, latency, and conversion between canary and baseline.
- Keep source maps and a one-click rollback.
- Automate rollback on a metric threshold when possible.
- Announce risky changes and watch the dashboards during the window.

A canary is only as good as its guardrails. Pick one primary metric and at least two guardrails, compare them against the same time-of-day baseline from the previous week, and require a minimum sample before concluding anything — 5% of traffic for ten minutes is not enough to detect a 0.3% error-rate increase.

| Guardrail | Watch for | Automatic action |
| --- | --- | --- |
| JavaScript error rate | A new error signature or a 2x spike | Roll back |
| Error-free session rate | A drop of more than one point | Roll back |
| INP p75 on the changed route | Worse than baseline by 20% | Hold and investigate |
| LCP p75 on the changed route | Worse than baseline by 10% | Hold and investigate |
| API 5xx rate | Upstream failure caused by the new client | Roll back |
| Conversion or add-to-cart rate | A drop beyond the day-of-week band | Page a human |

## Production notes

- **Release markers everywhere.** Errors, RUM, and analytics all carry the same release identifier, so a chart can be read as a timeline of deploys.
- **Source maps in CI, not on the web server.** Upload with the release tag, verify the upload succeeded, and fail the build if it did not.
- **Scrubbing before sending.** Strip authorization headers, cookies, email addresses, and form values in `beforeSend`; a crash report is not a reason to ship personal data to a vendor.
- **Sampling by traffic, not by user.** A uniform rate keeps aggregates unbiased; sampling by user makes session replays complete but distorts the error counts.
- **Consent and privacy.** RUM and replay need a consent model, data minimization, and a retention policy. Session replay should mask inputs by default, not by configuration.
- **Preview environments that resemble production.** E2E against a per-branch preview with seeded data; a shared staging database makes tests order-dependent and flaky.
- **Quarantine flaky tests fast.** Move a flaky test out of the blocking gate within a day, file it with a trace, and keep a flake budget — a suite that is retried by default has already stopped being a gate.
- **One alert per symptom.** Alert on error-free session rate and on a canary guardrail breach; do not page on every count increase, or the channel becomes noise.

## Bottlenecks

- **CI wall clock.** The E2E suite is the long pole; a browser per test with no parallelism turns a ten-minute gate into an hour.
- **Flake rate.** At 1% flakiness per test, a hundred E2E tests need a retry mechanism, and retries dilute the gate's meaning.
- **Preview environment cost.** A deployment per pull request with a database per branch is real money; share the database and isolate the schema.
- **Error-event volume.** A single bad release can exhaust the monthly event quota in an hour and blind you for the rest of the month.
- **Source-map upload time.** Large maps for a big bundle add minutes to each release; upload only the changed maps.
- **RUM beacon volume.** A metric per interaction per user is a lot of rows; sample, batch, and keep only what you alert on.
- **Visual diff noise.** Antialiasing and animated content produce failures that are not regressions; mask dynamic regions or the suite gets ignored.
- **Alert fatigue.** One noisy rule teaches the team to mute the channel, and then the real incident gets muted too.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Many E2E tests | Realistic coverage | Slow and flaky |
| Visual regression | Catches UI drift | Snapshot maintenance |
| Session replay | Reproduces issues | Privacy risk and payload size |
| High trace sampling | Better performance data | Cost and overhead |
| Canary releases | Limits blast radius | More deployment complexity |
| Lab performance budgets | Deterministic and fast | Not the real device or network |
| Field RUM | Truth about real users | Delay, sampling noise, consent work |
| Retries in CI | Fewer blocked pull requests | Hidden flakiness |
| Strict gates | Regressions stop at the PR | Velocity cost and maintenance |
| Broad error capture | Nothing is missed | Quota burn and noisy issues |

## Common mistakes

- Testing implementation details instead of user behavior.
- Running E2E against a shared staging database.
- Shipping source maps only to the error vendor and not keeping them.
- Capturing form values or tokens in analytics.
- Releasing to 100% without watching error and latency metrics.
- Relying on Lighthouse scores from a CI runner as if they were field data.
- Alerting on the average instead of p75 and the tail, so the slow cohort stays invisible.
- Sending metrics on unload without a beacon, then wondering why 30% of samples are missing.
- Adding `retries: 3` to make the pipeline green instead of quarantining the flaky test.
- Tracking a critical flow with no E2E test and no synthetic check, so the first signal is a support ticket.
- Emitting events with no schema, so a rename breaks a quarter of dashboards silently.
- Instrumenting without a release identifier, which makes every regression unattributable.

## Metrics to watch

- p75 LCP, INP, and CLS per route and per device class, from field data, against the budget table.
- Error-free session rate, which is the single number that best summarizes frontend health.
- JavaScript errors per thousand sessions, split by release and by error signature.
- New error signatures introduced by the current release, which should trend to zero within a day.
- Test flake rate and quarantine count; a gate with more than 1% flakes is advisory, not blocking.
- CI duration at p50 and p95, plus the share of pipelines that fail on a non-blocking step.
- Source-map upload success rate, because a failed upload silently destroys grouping.
- Canary versus baseline deltas for the primary metric and each guardrail.
- Mean time to detect and mean time to roll back for frontend incidents.
- Critical-flow coverage: the percentage of money paths with an E2E test, a budget, and RUM in place.

## Key takeaways

- Use the lowest test level that can catch the bug.
- Critical user flows deserve E2E; shared components deserve visual tests.
- Error tracking, RUM, and analytics are complementary.
- Release with a canary, a rollback path, and someone watching.
- Lab budgets catch structure; field RUM catches reality, and the two disagree for good reasons.
- A release identifier on every event is what turns a dashboard into an investigation.
- Flakiness and alert noise are quality problems in the measurement system itself.

## Next

You have covered the frontend track. Continue with [System design fundamentals](/topics/scaling-caching-and-consistency) or return to the [guided lesson hub](/topics).
