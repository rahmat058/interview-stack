---
title: Core Web Vitals and the performance budget
summary: LCP, INP, CLS, and TTFB — how each is measured in the field, the highest-leverage fixes for each, per-route budgets, React versus Next.js loading patterns, accessibility and SEO consequences, and RUM that catches regressions lab tools miss.
difficulty: intermediate
topic: core-web-vitals
catalogTracks: [frontend-engineering]
tags: [frontend, performance, core-web-vitals, lcp, inp, cls, bundle, rum, nextjs, accessibility]
objectives:
  - Define LCP, INP, CLS, and TTFB, and explain exactly what each measures and ignores
  - Apply the highest-leverage fixes for each metric instead of guessing at symptoms
  - Set and enforce a per-route performance budget in CI
  - Distinguish lab measurements from real-user monitoring and know when each lies
  - Connect performance work to accessibility and search ranking outcomes
---

## Overview

Core Web Vitals are user-experience metrics:

- **LCP (Largest Contentful Paint)** — when the largest visible element renders. Target ≤ 2.5 s.
- **INP (Interaction to Next Paint)** — the latency of interactions. Target ≤ 200 ms.
- **CLS (Cumulative Layout Shift)** — unexpected layout movement. Target ≤ 0.1.
- **TTFB (Time to First Byte)** — server and network latency before HTML arrives.

The production scenario in this lesson is the checkout flow of a marketplace at `shop.example.com`. The order review page loads a hero summary, a saved-cards list, a delivery-date widget fetched from a carrier API, and a payment SDK. Field data over a 28-day window showed p75 LCP of 3.9 s on mobile, INP of 340 ms on the payment button, and CLS of 0.21 when the delivery widget injected a "free delivery" banner above the totals.

None of those numbers came from a Lighthouse run. Lighthouse on a fast laptop reported 1.6 s LCP and a green score, because the LCP element was cached and the third-party payment SDK had not been served. The incident that mattered was real users on mid-range Android devices on 4G, and only field data saw it.

The fix sequence was unglamorous: preload the LCP image and drop the lazy attribute, self-host the font subset with `font-display: swap`, defer the payment SDK until the button is in view, reserve a fixed-height slot for the delivery banner, and split one 900 ms analytics task off the main thread. That moved p75 LCP to 2.2 s, INP to 150 ms, and CLS to 0.02.

## What Core Web Vitals measure — and what they do not measure

| A vital measures | Concrete signal |
| --- | --- |
| LCP | When the largest above-the-fold content element finished painting |
| INP | The delay from user input to the next painted frame, for the worst interaction |
| CLS | Unexpected visual movement, weighted by distance and impact area |
| TTFB | Time until the first HTML byte arrives, measured from navigation start |
| FCP, TBT | Supporting diagnostics: first paint, and main-thread blocking in the lab |

| A vital does not measure | Use instead |
| --- | --- |
| Whether the page is usable | Real task completion, error rates, and session recordings |
| Accessibility | Automated audits plus assistive-technology testing |
| Smoothness of animations | Long-animation-frame traces and dropped-frame counts |
| Server cost | Origin CPU, p99 render time, and cache hit ratio |
| Interaction latency after the page is idle for minutes | `long-animation-frame` observers and per-interaction traces |
| Correctness of content | Content tests and visual regression |
| Memory pressure on low-end devices | JS heap sampling and `performance.memory` in Chrome |

> [!INFO]
> INP replaced FID as the responsiveness metric in March 2024. FID only measured the input delay before the handler started, so a 300 ms handler still scored well. INP measures input delay plus processing plus presentation delay, which is why it exposes slow React renders and expensive layout work that FID ignored.

## How it works

Each vital is a browser measurement with a precise definition, and the definitions explain both the thresholds and the fixes.

- **LCP** is the last `largest-contentful-paint` candidate before the first user input. Candidates are images, `<image>` inside SVG, video posters, and block-level text nodes. If the user interacts, LCP stops updating.
- **INP** collects every `event` timing entry, takes the interactions with the longest durations, and reports approximately the 98th percentile — one very slow interaction per page view, not an average.
- **CLS** sums layout-shift scores, but each shift must be "unexpected": shifts within 500 ms of a user input are excluded. Shifts are grouped into session windows — a window ends after a 1 s gap or 5 s of cumulative duration — and the largest window is reported.
- **TTFB** is navigation timing's `responseStart`, which includes DNS, connection, TLS, and server think time.

```mermaid title="Where each vital is measured in one page life"
flowchart LR
  Nav[Navigation start] --> TTFB[TTFB first HTML byte]
  TTFB --> FCP[First contentful paint]
  FCP --> LCP[LCP largest element painted]
  LCP --> Hyd[Bundle parse and hydration]
  Hyd --> INP[INP worst interaction]
  TTFB --> CLS[CLS shifts without input]
  Hyd --> CLS
  INP --> Report[Report to RUM endpoint]
  CLS --> Report
  LCP --> Report
```

Thresholds, from the current published guidance:

| Vital | Good | Needs improvement | Poor | Percentile used |
| --- | --- | --- | --- | --- |
| LCP | ≤ 2.5 s | 2.5-4.0 s | > 4.0 s | p75 |
| INP | ≤ 200 ms | 200-500 ms | > 500 ms | p75 |
| CLS | ≤ 0.1 | 0.1-0.25 | > 0.25 | p75 |
| TTFB | ≤ 800 ms | 800-1800 ms | > 1800 ms | p75 |

Field data is aggregated at p75 because that captures the experience of roughly three quarters of visits; a mean hides the slow tail that actually churns users. Chrome's CrUX dataset gives a 28-day rolling p75 per origin and per URL group, but it only covers sufficiently popular pages and cannot be segmented by experiment or by feature flag.

## LCP

LCP is usually an image, a video poster, or a large text block. The breakdown matters more than the total: TTFB, resource load delay, resource load duration, and element render delay. Fixes, in order of impact:

1. Serve the hero image from a CDN with the right format and dimensions.
2. Preload the LCP image and avoid lazy-loading it.
3. Remove render-blocking CSS and JavaScript from the critical path.
4. Reduce server response time (TTFB) with caching and streaming.

```html tab="Preload hint" group="lcp-image" groupTitle="Loading the LCP image correctly in three stacks"
<link rel="preload" as="image" href="/hero.avif" fetchpriority="high" />
<img src="/hero.avif" alt="Product dashboard" width="1200" height="630" />
```

```tsx tab="React" group="lcp-image"
export function Hero({ src, srcSet }: { src: string; srcSet: string }) {
  return (
    <img
      // Never lazy-load the LCP candidate: it delays discovery by a round trip.
      src={src}
      srcSet={srcSet}
      sizes="(min-width: 1200px) 1200px, 100vw"
      width={1200}
      height={630}
      fetchPriority="high"
      decoding="async"
      alt="Warehouse dashboard showing today's orders"
    />
  );
}
```

```tsx tab="Next.js" group="lcp-image"
import Image from "next/image";

export function Hero() {
  return (
    <Image
      // `priority` disables lazy loading and injects the preload for this image.
      src="/hero.avif"
      alt="Warehouse dashboard showing today's orders"
      width={1200}
      height={630}
      sizes="(min-width: 1200px) 1200px, 100vw"
      priority
    />
  );
}
```

Explicit `width` and `height` also protect CLS. `fetchpriority="high"` is a hint, not a guarantee: it competes with every other high-priority request on the page, so remove the third-party scripts that would otherwise win.

> [!WARNING]
> `loading="lazy"` on an above-the-fold image is the most common self-inflicted LCP regression. It defers discovery until layout has run, which typically adds 300-800 ms on mobile. Audit for `loading="lazy"` above 600 px, and check that a carousel has not made the first slide lazy because it is "not active yet".

## INP

INP measures the delay before the browser can respond to a click or keypress. Long tasks block the main thread. The interaction is three parts — input delay, processing time, and presentation delay — and the fix depends on which part dominates:

- Input delay grows when a long task is already running. Break up long tasks and yield.
- Processing time grows with handler work: state updates, synchronous layout reads, big array transforms.
- Presentation delay grows when the render is large: thousands of DOM nodes, expensive CSS, or a huge list re-render.

```mermaid title="The three parts of one slow interaction"
flowchart LR
  Input[User clicks] --> Delay[Input delay waiting for the main thread]
  Delay --> Handler[Handler processing]
  Handler --> Render[Render and presentation delay]
  Render --> Frame[Next painted frame]
  Delay --> INP[INP total for the interaction]
  Handler --> INP
  Render --> INP
```

Fixes:

- Break long tasks with `scheduler.yield()` or `setTimeout(0)`.
- Debounce and throttle high-frequency handlers.
- Move expensive computation to a web worker.
- Avoid synchronously reading layout in event handlers.
- Virtualize long lists so rendering stays bounded.

```ts title="search/debounce.ts"
export function debounce<T extends (...args: never[]) => void>(fn: T, delay = 250) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}
```

```ts tab="Yield to the main thread" group="inp-work" groupTitle="Keeping interaction work off the critical path"
// scheduler.yield lets the browser paint and handle input before continuing.
// Fall back to a macrotask where the API is unavailable.
async function yieldToMain() {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export async function applyFilters(rows: Row[], filters: Filter[]) {
  const matched: Row[] = [];

  for (const row of rows) {
    if (matches(row, filters)) matched.push(row);
    // Yield every 50 rows: no single task exceeds ~10 ms on a mid-range phone.
    if (matched.length % 50 === 0) await yieldToMain();
  }

  return matched;
}
```

```ts tab="Move work to a worker" group="inp-work"
// main.ts — the main thread only receives the finished result.
const worker = new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" });

export function parseCsv(file: File): Promise<Row[]> {
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<Row[]>) => resolve(event.data);
    worker.onerror = (event) => reject(event.error);
    worker.postMessage(file);
  });
}

// parse.worker.ts — parsing 40 MB never touches the main thread.
self.onmessage = async (event: MessageEvent<File>) => {
  const text = await event.data.text();
  self.postMessage(parseRows(text));
};
```

```ts tab="Virtualize the list" group="inp-work"
import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

export function OrderTable({ rows }: { rows: Row[] }) {
  const parentRef = useRef<HTMLDivElement>(null);

  // 10,000 rows, ~20 mounted. Rendering stays constant as data grows.
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 44,
    overscan: 8,
  });

  return (
    <div ref={parentRef} style={{ height: 600, overflow: "auto" }}>
      <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={rows[item.index].id}
            style={{ position: "absolute", top: 0, transform: `translateY(${item.start}px)` }}
          >
            {rows[item.index].label}
          </div>
        ))}
      </div>
    </div>
  );
}
```

Debouncing improves *how often* a handler runs; it does nothing for a handler that takes 200 ms when it does run. Measure the handler, not the call count.

## CLS

CLS is caused by images without dimensions, late-loading fonts, injected banners, and animations that move layout. Reserve space:

```css title="styles/media.css"
.hero-media {
  aspect-ratio: 16 / 9;
  width: 100%;
}

@font-face {
  font-family: "Inter";
  src: url("/fonts/inter.woff2") format("woff2");
  font-display: swap;
  size-adjust: 100%;
}
```

```css tab="Unsized slot" group="cls-space" groupTitle="Reserving space for content that arrives late"
/* Bad: the banner's height is discovered only when its text arrives. */
.promo-banner {
  /* no reserved height */
}
```

```css tab="Reserved slot" group="cls-space"
/* Good: the slot exists before the content does, so nothing moves. */
.promo-slot {
  min-height: 56px;
  contain: layout;
}

.promo-banner {
  min-height: 56px;
  display: flex;
  align-items: center;
}
```

```tsx tab="Next.js font" group="cls-space"
import localFont from "next/font/local";

// size-adjust and the fallback metrics keep the swap from shifting text.
const inter = localFont({
  src: "./fonts/inter.woff2",
  display: "swap",
  fallback: ["system-ui", "sans-serif"],
  adjustFontFallback: "Arial",
});

export function Layout({ children }: { children: React.ReactNode }) {
  return <div className={inter.className}>{children}</div>;
}
```

Three rules cover most CLS: every image needs intrinsic dimensions or an aspect ratio, every late region needs reserved space, and every web font needs a metric-compatible fallback. Animations that only change `transform` or `opacity` do not shift layout; animations that change `top`, `height`, or `margin` do.

## JavaScript reduction

- **Code splitting** — load route or feature bundles on demand.
- **Tree shaking** — remove unused exports; avoid CommonJS in browser bundles.
- **Lazy loading** — defer below-the-fold components and heavy widgets.
- **Prefetch/preload** — fetch likely-next routes and critical assets.
- **Compression** — Brotli or gzip at the CDN.
- **Bundle analysis** — inspect the graph and remove duplicates.

```tsx title="app/routes.tsx"
const HeavyChart = lazy(() => import("./heavy-chart"));

export function AnalyticsPanel() {
  return (
    <Suspense fallback={<ChartSkeleton />}>
      <HeavyChart />
    </Suspense>
  );
}
```

```tsx tab="React" group="third-party" groupTitle="Keeping third-party scripts off the critical path"
import { lazy, Suspense, useEffect, useState } from "react";

const ChatWidget = lazy(() => import("./chat-widget"));

export function SupportLauncher() {
  const [ready, setReady] = useState(false);

  // Load the widget only after the main thread is quiet.
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 2000);
    return () => window.clearTimeout(id);
  }, []);

  if (!ready) return <button type="button">Chat</button>;

  return (
    <Suspense fallback={<button type="button">Chat</button>}>
      <ChatWidget />
    </Suspense>
  );
}
```

```tsx tab="Next.js" group="third-party"
import Script from "next/script";

export function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* afterInteractive: loads after hydration. Use lazyOnload for analytics
            that must not compete with interaction work at all. */}
        <Script src="https://cdn.example.com/chat.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
```

## Images, fonts, and lists

- Use AVIF/WebP, responsive `srcset`, and explicit dimensions.
- Preload only the font weights actually used; subset where possible.
- Use `content-visibility: auto` for long off-screen sections.
- Virtualize lists with a windowing library when rows exceed a few hundred.
- Move parsing, compression, or crypto to a web worker.

## Budgets and monitoring

```json title="budgets.json"
{
  "javascript": "180kb",
  "css": "40kb",
  "images": "400kb",
  "lcpSeconds": 2.5,
  "inpMilliseconds": 200,
  "cls": 0.1
}
```

Enforce budgets in CI with a Lighthouse run or a bundle-size check. Lab tools catch regressions; **real user monitoring (RUM)** tells you what actual users experience across devices and networks.

```yaml tab="Lab gate" group="budget" groupTitle="Enforcing the budget in CI and reporting from the field"
# lighthouserc.yml — a synthetic gate on the two routes that carry revenue.
ci:
  collect:
    numberOfRuns: 3
    url:
      - https://staging.shop.example.com/
      - https://staging.shop.example.com/checkout/review
  assert:
    assertions:
      "categories:performance": ["error", { minScore: 0.9 }]
      "largest-contentful-paint": ["error", { maxNumericValue: 2500 }]
      "total-blocking-time": ["error", { maxNumericValue: 200 }]
      "cumulative-layout-shift": ["error", { maxNumericValue: 0.1 }]
```

```json tab="Bundle gate" group="budget"
{
  "bundlesize": [
    { "path": "dist/assets/index-*.js", "maxSize": "180 kB", "compression": "brotli" },
    { "path": "dist/assets/index-*.css", "maxSize": "40 kB", "compression": "brotli" }
  ]
}
```

```ts tab="Field RUM" group="budget"
import { onCLS, onINP, onLCP, onTTFB, type Metric } from "web-vitals";

function send(metric: Metric) {
  const body = JSON.stringify({
    name: metric.name,
    value: metric.value,
    rating: metric.rating,
    id: metric.id,
    // Route, not URL: /products/123 and /products/456 share a budget.
    route: location.pathname.replace(/\/[0-9a-f-]{8,}/g, "/:id"),
    deviceMemory: (navigator as { deviceMemory?: number }).deviceMemory,
    connection: (navigator as { connection?: { effectiveType?: string } }).connection?.effectiveType,
  });

  // sendBeacon survives page unload, so the last metric of a session is not lost.
  navigator.sendBeacon("/rum/vitals", new Blob([body], { type: "application/json" }));
}

onLCP(send);
onINP(send);
onCLS(send);
onTTFB(send);
```

Report on `visibilitychange` to `hidden` as well as on metric callbacks, or you lose LCP and CLS for users who navigate away quickly — which is exactly the population that had a bad experience. Sample at 10-20% on high-traffic routes, keep 100% for the checkout funnel, and always store the route pattern, not the raw URL.

## Production notes

- **Alert on p75 per route and per device class**, not on the site-wide average. A regression on one template at 3% of traffic disappears in the aggregate.
- **Compare field data before and after each release** using a release marker in the RUM payload; a 2-week rolling window is the minimum to distinguish noise from signal.
- **Third parties are the usual regression.** Pin script versions, load them after interaction, and record their bytes in the budget.
- **A/B tests change performance.** Both variants run in the same page; gate the experiment SDK behind an interaction if it costs more than 20 ms of main-thread time.
- **Cache headers decide LCP as much as code does.** A hero image with a 1-year immutable URL and a CDN hit paints faster than any tuning of the same image.
- **Treat `Long Animation Frames` as the debugging entry point for INP**; the attribution tells you whether the frame came from your handler, a third party, or a render.

### Accessibility and SEO implications

- Long tasks block everything on the main thread, including screen reader announcements and keyboard handling. A 400 ms INP is a 400 ms delay before a screen reader user hears the state change.
- Layout shift moves focus visually and can move the tap target under a finger. CLS is an accessibility defect, not only a ranking signal.
- Images need meaningful `alt` text; `alt=""` is correct for decorative images and wrong for the LCP product shot. An LCP image without `alt` is an SEO and a11y loss at the same time.
- Page experience signals include Core Web Vitals, and mobile-first indexing means Google evaluates the mobile render — the render with the worst LCP.
- `prefers-reduced-motion` should disable non-essential animation; it also removes a class of main-thread work.

## Bottlenecks

- **Main-thread long tasks.** Anything over 50 ms delays input; a single 900 ms analytics or hydration task can set INP for the whole page.
- **Image bytes and format.** An unoptimized 1.8 MB hero JPEG is a 2 s LCP on 4G no matter how the code is written.
- **Fonts.** Render-blocking font CSS and late `woff2` files delay text paint and shift layout on swap.
- **Server TTFB.** A 1.2 s TTFB leaves 1.3 s for everything else before the LCP budget is gone.
- **Hydration.** Large client bundles delay every interaction that arrives in the first second.
- **DOM size.** Thousands of nodes make style recalculation and layout quadratic in practice.
- **Third-party tags.** Chat, analytics, A/B, and consent scripts compete for the same bandwidth and CPU.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Code splitting | Smaller initial bundle | More requests and waterfall risk |
| Lazy loading | Faster first paint | Content missing from initial HTML |
| Web workers | Offloads CPU work | Serialization and lifecycle complexity |
| Image preloading | Better LCP | Competes for bandwidth |
| Strict budgets | Prevents regressions | Slows feature delivery |
| RUM at 100% | Full funnel visibility | Cost and privacy review |
| Virtualization | Bounded render cost | Search-in-page and print break |
| `font-display: swap` | Text paints immediately | Flash of unstyled text |
| `font-display: optional` | Zero layout shift | First visit may miss the custom font |

## Common mistakes

- Optimizing Lighthouse scores while ignoring field data.
- Lazy-loading the LCP image.
- Using `font-display: block` and causing invisible text.
- Rendering thousands of DOM rows without virtualization.
- Adding a large analytics or chat widget to the critical path.
- Reporting INP from a single interaction, or averaging interactions instead of using the p75 of page visits.
- Measuring LCP after the user has already clicked something, when the metric has stopped updating.
- Budgeting bytes but not main-thread time, then shipping 150 KB of JS that takes 800 ms to execute.
- Running Lighthouse once on a fast connection and treating the score as a regression test.

## Metrics to watch

- **LCP p75, split by element type** (image, text, video) — the fix differs per type.
- **INP p75 with the worst interaction target** — the button that owns the metric.
- **CLS p75 with the largest shift source** — usually a font swap, an ad slot, or an image.
- **TTFB p75 by cache status** at the CDN and origin.
- **TBT and total long-task time** in the lab, as the proxy for INP.
- **JS bytes per route, compressed**, and the count of third-party origins on the critical path.
- **Field-versus-lab delta** — a widening gap means your lab environment no longer represents users.
- **Regression alerts on deploy markers** within 48 hours of each release.

## Key takeaways

- Measure LCP, INP, CLS, and TTFB in the field, then fix the largest contributor.
- Images, fonts, and JavaScript are the usual LCP and INP costs.
- Reserve layout space to protect CLS.
- INP is input delay plus processing plus presentation; fix the dominant part, not the symptom.
- A budget enforced in CI is the only durable performance strategy; RUM is the only honest score.
- Performance defects are accessibility defects with a ranking consequence.

## Next

Read [Client state, server state, and choosing a store](/topics/client-and-server-state) to keep data fetching from becoming a performance problem.
