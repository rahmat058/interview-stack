---
title: Core Web Vitals and the performance budget
summary: LCP, INP, CLS, and TTFB, plus code splitting, image and font loading, virtualization, web workers, budgets, and real-user monitoring.
difficulty: intermediate
topic: core-web-vitals
catalogTracks: [frontend-engineering]
tags: [frontend, performance, core-web-vitals, lcp, inp, cls, bundle, rum]
objectives:
  - Define LCP, INP, CLS, and TTFB and what each measures
  - Apply the highest-leverage fixes for each metric
  - Set and enforce a performance budget in CI
  - Distinguish lab measurements from real-user monitoring
---

## Overview

Core Web Vitals are user-experience metrics:

- **LCP (Largest Contentful Paint)** — when the largest visible element renders. Target ≤ 2.5 s.
- **INP (Interaction to Next Paint)** — the latency of interactions. Target ≤ 200 ms.
- **CLS (Cumulative Layout Shift)** — unexpected layout movement. Target ≤ 0.1.
- **TTFB (Time to First Byte)** — server and network latency before HTML arrives.

A performance budget turns these into build-time constraints: maximum JavaScript, image weight, font files, and metric regressions.

## Where the time goes

```mermaid title="Frontend performance budget"
flowchart LR
  Network[Network and TTFB] --> HTML[HTML and CSS]
  HTML --> JS[JavaScript parse and execute]
  JS --> Hydration[Hydration]
  Hydration --> Paint[Paint and interactions]
  Images[Images and fonts] --> Paint
```

## LCP

LCP is usually an image, a video poster, or a large text block. Fixes, in order of impact:

1. Serve the hero image from a CDN with the right format and dimensions.
2. Preload the LCP image and avoid lazy-loading it.
3. Remove render-blocking CSS and JavaScript from the critical path.
4. Reduce server response time (TTFB) with caching and streaming.

```html title="hero-preload.html"
<link rel="preload" as="image" href="/hero.avif" fetchpriority="high" />
<img src="/hero.avif" alt="Product dashboard" width="1200" height="630" />
```

Explicit `width` and `height` also protect CLS.

## INP

INP measures the delay before the browser can respond to a click or keypress. Long tasks block the main thread. Fixes:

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

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Code splitting | Smaller initial bundle | More requests and waterfall risk |
| Lazy loading | Faster first paint | Content missing from initial HTML |
| Web workers | Offloads CPU work | Serialization and lifecycle complexity |
| Image preloading | Better LCP | Competes for bandwidth |
| Strict budgets | Prevents regressions | Slows feature delivery |

## Common mistakes

- Optimizing Lighthouse scores while ignoring field data.
- Lazy-loading the LCP image.
- Using `font-display: block` and causing invisible text.
- Rendering thousands of DOM rows without virtualization.
- Adding a large analytics or chat widget to the critical path.

## Key takeaways

- Measure LCP, INP, CLS, and TTFB in the field, then fix the largest contributor.
- Images, fonts, and JavaScript are the usual LCP and INP costs.
- Reserve layout space to protect CLS.
- A budget enforced in CI is the only durable performance strategy.

## Next

Read [Client state, server state, and choosing a store](/topics/client-and-server-state) to keep data fetching from becoming a performance problem.
