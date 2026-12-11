---
title: Rendering strategies and the browser pipeline
summary: CSR, SSR, SSG, ISR, streaming, hydration, React Server Components, and the critical rendering path that decides when pixels appear.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, rendering, ssr, ssg, isr, hydration, rsc, browser]
objectives:
  - Choose a rendering strategy from product and data constraints
  - Explain hydration, islands, and server components
  - Trace the critical rendering path from HTML to paint
  - Recognize reflow, repaint, and layout-thrashing costs
---

## Overview

Rendering decides where HTML is produced and when JavaScript takes over. The four common modes are client-side rendering (CSR), server-side rendering (SSR), static generation (SSG), and incremental static regeneration (ISR). Streaming SSR, partial hydration, islands, React Server Components, and edge rendering are refinements of those modes.

The interview answer should connect the mode to a product constraint: SEO, time-to-first-content, personalization, data freshness, and hosting cost.

## Rendering modes

| Mode | HTML produced | Best for | Cost |
| --- | --- | --- | --- |
| CSR | In the browser | Highly interactive dashboards | Slow first paint, poor SEO |
| SSR | Per request on the server | Personalized, fresh pages | Server latency and cost |
| SSG | At build time | Marketing pages, docs | Rebuild to change content |
| ISR | At build plus background revalidation | Catalogs, blogs | Slightly stale content |
| Streaming SSR | Progressively on the server | Large pages with slow data | More complex error handling |
| Edge rendering | Near the user | Global low-latency personalization | Runtime limits at the edge |

```mermaid title="Choosing a rendering strategy"
flowchart TD
  Start[Page request] --> SEO{Needs SEO}
  SEO -->|no| CSR[Client-side rendering]
  SEO -->|yes| Personal{Per-user data}
  Personal -->|no| Static{Content changes often}
  Static -->|no| SSG[Static generation]
  Static -->|yes| ISR[Incremental static regeneration]
  Personal -->|yes| Stream{Slow data sources}
  Stream -->|no| SSR[Server-side rendering]
  Stream -->|yes| Streaming[Streaming SSR with Suspense]
```

## Hydration and server components

Hydration is the browser attaching event handlers and state to server-rendered HTML. Until hydration finishes, the page looks interactive but is not. Large bundles delay that moment, which is why **partial hydration** and **islands architecture** hydrate only interactive regions.

React Server Components (RSC) go further: components render on the server and send a serialized payload, never shipping their code to the browser. Client components remain for interactivity. The practical rule is "server by default, client only where state or browser APIs are needed."

```tsx title="app/products/[id]/page.tsx"
import { Suspense } from "react";
import { Reviews } from "./reviews";

async function Product({ id }: { id: string }) {
  const product = await getProduct(id);
  return <h1>{product.name}</h1>;
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main>
      <Suspense fallback={<p>Loading product…</p>}>
        <Product id={id} />
      </Suspense>
      <Suspense fallback={<p>Loading reviews…</p>}>
        <Reviews productId={id} />
      </Suspense>
    </main>
  );
}
```

## Static generation and revalidation

```tsx title="app/blog/[slug]/page.tsx"
export const revalidate = 60; // ISR: regenerate at most once per minute

export async function generateStaticParams() {
  return [{ slug: "rendering-strategies" }];
}

export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  return <article>{post.html}</article>;
}
```

Use SSG when content is known at build time. Use ISR when it changes but can tolerate a short stale window. Use SSR when the response depends on the request (auth, cookies, location). Use CSR only for pages that do not need SEO and are acceptable as an app shell.

## The critical rendering path

```mermaid title="From HTML to pixels"
flowchart LR
  HTML[HTML] --> DOM[DOM tree]
  CSS[CSS] --> CSSOM[CSSOM]
  DOM --> Render[Render tree]
  CSSOM --> Render
  Render --> Layout[Layout]
  Layout --> Paint[Paint]
  Paint --> Composite[Composite]
```

- **Reflow (layout)** recalculates geometry. Changing width, font, or DOM structure triggers it.
- **Repaint** redraws pixels without geometry changes. Changing color triggers it.
- **Layout thrashing** happens when code alternates reads and writes of layout properties in a loop.
- **Virtual DOM** is an in-memory tree used to compute the minimal DOM updates.
- **Reconciliation** is the diffing algorithm that decides which components update.

```js title="browser/avoid-layout-thrashing.js"
// Bad: every read forces a fresh layout after the previous write.
for (const item of items) {
  item.style.width = `${item.offsetWidth + 10}px`;
}

// Better: batch reads, then batch writes.
const widths = items.map((item) => item.offsetWidth);
items.forEach((item, index) => {
  item.style.width = `${widths[index] + 10}px`;
});
```

## Pre-rendering, lazy rendering, and SEO

Pre-rendering produces HTML before a user requests it. Lazy rendering defers non-critical regions until they are visible or idle. Both reduce initial work, but lazy content is not in the initial HTML; if SEO needs it, render it on the server and lazy-load only enhancements.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| CSR | Simple hosting, rich interactivity | Slow first paint, weak SEO |
| SSR | Fresh and personalized HTML | Server latency |
| SSG | Fastest possible response | Rebuild for changes |
| ISR | Static speed with freshness | Stale window |
| Streaming | Progressive first paint | More complex failure handling |
| RSC | Less client JavaScript | New mental model and framework support |

## Common mistakes

- Calling every page "SSR" when the framework actually statically generates it.
- Shipping a large client bundle to a page that only needs content.
- Assuming hydration is instant because the HTML is visible.
- Reading and writing layout properties in the same loop.
- Using CSR for pages that need search-engine indexing.

## Key takeaways

- Pick the rendering mode from SEO, personalization, and data freshness requirements.
- Hydration cost is a JavaScript cost; reduce client components to reduce it.
- The critical rendering path is DOM + CSSOM → layout → paint → composite.
- Measure with real user metrics, not only build output.

## Next

Continue with [Core Web Vitals and the performance budget](/topics/core-web-vitals) to measure and improve what rendering produces.
