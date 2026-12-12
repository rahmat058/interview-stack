---
title: Rendering strategies and the browser pipeline
summary: CSR, SSR, SSG, ISR, streaming, hydration, React Server Components, and the critical rendering path that decides when pixels appear — with per-route budgets, hydration cost, SEO and accessibility implications, and the metrics that separate a slow origin from a slow browser.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, rendering, ssr, ssg, isr, hydration, rsc, browser, nextjs, performance, seo]
objectives:
  - Choose a rendering strategy from product, SEO, and data-freshness constraints
  - Explain hydration, islands, streaming, and server components with their real costs
  - Trace the critical rendering path from HTML bytes to first paint
  - Set per-route budgets and recognize reflow, repaint, and layout-thrashing costs
  - Reason about what each mode does to crawlers, assistive technology, and hosting cost
---

## Overview

Rendering decides where HTML is produced and when JavaScript takes over. The four common modes are client-side rendering (CSR), server-side rendering (SSR), static generation (SSG), and incremental static regeneration (ISR). Streaming SSR, partial hydration, islands, edge rendering, and React Server Components are refinements of those modes — not new modes with new trade-offs.

The production scenario in this lesson is the product catalog of a marketplace at `shop.example.com`. The catalog holds 4.1 million SKUs, the product page is the highest-traffic route at roughly 90,000 page views per hour, 58% of sessions arrive from organic search, and 62% of that traffic is mobile on 4G. The page has a personalized header (cart count, locale, recently viewed), a mostly static product body, and reviews that come from a separate service that p75 answers in 900 ms.

The team runs three different renders of the same design:

- the marketing landing page is **SSG** behind a CDN and changes on deploy;
- the product page is **streaming SSR** with the reviews block in a `Suspense` boundary, so the title and price paint without waiting for the slow service;
- the seller dashboard is **CSR** behind login, where SEO is irrelevant and the shell is cached once.

The goal is a p75 LCP of 2.5 s on mobile, a p75 TTFB under 500 ms at the edge, and no interactive element rendered before it can respond. The rendering mode is what makes those numbers reachable; the browser pipeline is what makes them fail.

## What rendering strategies do — and what they do not do

The mode you pick changes **where bytes are produced and when JavaScript becomes able to handle input**. It changes very little about the cost of the data behind the page.

| A rendering strategy does | Why it matters |
| --- | --- |
| Decide whether HTML exists before JavaScript runs | Crawlers, first paint, and slow devices all depend on it |
| Move data fetching to the server or edge | Removes client waterfalls and hidden API latency |
| Set what a CDN can cache | SSG/ISR HTML can be cached at the edge; SSR HTML usually cannot without care |
| Control how much JavaScript ships to the client | RSC and islands cut the hydration payload |
| Allow progressively delivered HTML | Streaming lets the browser parse and paint before the last query resolves |
| Fix when content is generated | Build time, request time, or a background revalidation window |
| Determine the failure mode of a page | Static pages cannot fail at request time; SSR pages fail with the data source |

| A rendering strategy does not do by itself | Use instead |
| --- | --- |
| Make a slow database fast | Query tuning, indexes, and caching (see the Redis and PostgreSQL lessons) |
| Guarantee a page is interactive | Budget the client bundle and hydrate deliberately |
| Improve INP | Break long tasks and split code; SSR does not reduce per-interaction work |
| Replace image, font, and CSS optimization | Responsive images, font subsetting, critical CSS |
| Give per-user content at static speed | Client fetch, edge personalization, or short-TTL SSR |
| Keep content fresh | Revalidation policy, on-demand invalidation, or a fresh data source |
| Fix layout shift | Reserved space, explicit dimensions, and stable fonts |
| Make an inaccessible page accessible | Semantic markup, focus management, and labels |

> [!INFO]
> "SSR" and "fast" are unrelated claims. A server-rendered page can still take 3 s to become interactive if it ships a 400 KB client bundle, and a CSR page can feel instant after the first load because its route chunks are already cached. Judge a mode by which metric it moves — TTFB, LCP, INP, or TBT — not by its name.

## How it works

A server render produces an HTML string (or a stream) that already contains the markup for the page. The browser parses it with the preload scanner running ahead of the parser, discovers the CSS and the script tags, and paints as soon as it has enough of the render tree. Then the JavaScript bundle for the page downloads, parses, executes, and **hydrates**: React walks the tree, attaches listeners, and reconstructs the fiber state that the server used to produce the markup.

The gap between "pixels are on screen" and "clicks do anything" is the hydration window. It is the single most misunderstood part of SSR: the page looks finished while it is not.

```mermaid title="Choosing a rendering strategy per route"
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

The same decision tree, applied per route, is what the catalog team actually ships. A request for `/products/:id` lands on the CDN first: if a cached HTML entry exists (ISR or a short SSR cache) it is served from the edge; otherwise the render happens on a Node runtime that fetches the product, streams the shell, and resolves the reviews boundary separately.

```mermaid title="Streaming SSR and the hydration window"
sequenceDiagram
  participant B as Browser
  participant E as CDN edge
  participant S as Render server
  participant R as Reviews service
  B->>E: GET product page
  E->>S: Cache miss forwards request
  S->>S: Fetch product and render shell
  S-->>B: HTML shell plus inline RSC payload
  B->>B: Parse HTML build CSSOM paint title and price
  S->>R: Fetch reviews
  B->>B: Download and parse client bundle
  R-->>S: Reviews payload
  S-->>B: Streamed reviews HTML plus boundary data
  B->>B: Hydrate client boundaries and attach handlers
  Note over B: Interactive after hydration not after paint
```

Two payloads travel to the browser. The HTML is what paints. The serialized component payload — the RSC stream in React's implementation — is what lets the client finish rendering client components without re-running server code. Server components never ship their source to the browser, which is why moving a heavy markdown renderer or date library into a server component removes it from the bundle entirely.

## Per-route budgets

Budgets are the only way this decision stays honest after six months of feature work. Each route gets a mode and a numeric target, and the targets are enforced in CI.

| Route | Mode | TTFB p75 | LCP p75 | Client JS p75 | Why |
| --- | --- | --- | --- | --- | --- |
| `/` landing | SSG + CDN | 100 ms | 1.8 s | 90 KB | Marketing copy, no per-user data, indexed heavily |
| `/products/:id` | Streaming SSR + CDN shell | 400 ms | 2.5 s | 170 KB | SEO critical, personalized header, slow reviews service |
| `/search` | SSR + client pagination | 500 ms | 2.5 s | 210 KB | Query-dependent, must be indexable |
| `/blog/:slug` | ISR 60 s | 150 ms | 2.0 s | 60 KB | Changes rarely, tolerates a minute of staleness |
| `/seller/*` | CSR | 200 ms (shell) | 2.5 s | 260 KB | Authenticated, no SEO, long-lived session |

| Mode | HTML produced | Best for | First-order cost |
| --- | --- | --- | --- |
| CSR | In the browser | Highly interactive dashboards | Slow first paint, poor SEO |
| SSR | Per request on the server | Personalized, fresh pages | Server latency and cost |
| SSG | At build time | Marketing pages, docs | Rebuild to change content |
| ISR | At build plus background revalidation | Catalogs, blogs | Slightly stale content |
| Streaming SSR | Progressively on the server | Large pages with slow data | More complex error handling |
| Edge rendering | Near the user | Global low-latency personalization | Runtime limits at the edge |

## Implementation

The same product page, three ways. The React tab is what most CSR apps ship; the Next.js tab keeps the server in charge of the data and streams the slow region; the client-boundary tab shows the only part that must be a client component.

```tsx tab="React SPA" group="product-page" groupTitle="The same product page in three rendering modes"
import { useEffect, useState } from "react";

export function ProductPage({ id }: { id: string }) {
  const [product, setProduct] = useState<Product | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    // Nothing is painted until this resolves: the HTML shipped an empty shell.
    fetch(`/api/products/${id}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(setProduct)
      .catch((reason) => {
        if (reason.name !== "AbortError") setError(reason);
      });

    return () => controller.abort();
  }, [id]);

  if (error) return <p role="alert">Could not load this product.</p>;
  if (!product) return <p>Loading product…</p>;

  return (
    <main>
      <h1>{product.name}</h1>
      <p>{product.priceLabel}</p>
      <Reviews productId={product.id} />
    </main>
  );
}

function Reviews({ productId }: { productId: string }) {
  const [reviews, setReviews] = useState<Review[] | null>(null);

  // A second request starts only after the first one finishes.
  useEffect(() => {
    fetch(`/api/products/${productId}/reviews`)
      .then((response) => response.json())
      .then(setReviews);
  }, [productId]);

  if (!reviews) return <p>Loading reviews…</p>;
  return <ul>{reviews.map((review) => <li key={review.id}>{review.body}</li>)}</ul>;
}
```

```tsx tab="Next.js server" group="product-page"
import { Suspense } from "react";
import { notFound } from "next/navigation";

async function Product({ id }: { id: string }) {
  const product = await getProduct(id);
  if (!product) notFound();
  return <h1>{product.name}</h1>;
}

async function Reviews({ productId }: { productId: string }) {
  // This component never ships to the browser; only its HTML does.
  const reviews = await getReviews(productId);
  return <ul>{reviews.map((review) => <li key={review.id}>{review.body}</li>)}</ul>;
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

```tsx tab="Next.js client boundary" group="product-page"
"use client";

import { useState } from "react";

// Only the interactive island is a client component. It receives serialized
// props from the server render, so no fetch happens on mount.
export function AddToCart({ productId, inStock }: { productId: string; inStock: boolean }) {
  const [pending, setPending] = useState(false);

  async function add() {
    setPending(true);
    try {
      const response = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId }),
      });
      if (!response.ok) throw new Error(await response.text());
    } finally {
      setPending(false);
    }
  }

  return (
    <button type="button" onClick={add} disabled={pending || !inStock} aria-busy={pending}>
      {inStock ? (pending ? "Adding…" : "Add to cart") : "Out of stock"}
    </button>
  );
}
```

The difference in the tabs is not syntax, it is where the waterfall lives. In the React tab the browser learns about the product only after the JS bundle has parsed, then learns about reviews after that. In the Next.js tab the server starts both requests, and the streamed shell paints while the reviews query is still running.

### Static generation and revalidation

```tsx tab="SSG" group="static-page" groupTitle="Static generation, timed revalidation, and on-demand revalidation"
export async function generateStaticParams() {
  const posts = await listPublishedPosts();
  return posts.map((post) => ({ slug: post.slug }));
}

// Unknown slugs return 404 instead of rendering on demand.
export const dynamicParams = false;

export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  return <article>{post.html}</article>;
}
```

```tsx tab="ISR" group="static-page"
// Regenerate at most once per minute, in the background, after a request
// arrives stale. The first visitor after expiry still gets the cached copy.
export const revalidate = 60;

export async function generateStaticParams() {
  return [{ slug: "rendering-strategies" }];
}

export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  return <article>{post.html}</article>;
}
```

```tsx tab="On demand" group="static-page"
"use server";

import { revalidatePath, revalidateTag } from "next/cache";

// Called from the CMS webhook after an editor publishes.
export async function publishPost(slug: string) {
  await markPublished(slug);

  revalidatePath(`/blog/${slug}`);   // one page
  revalidateTag("blog-index");       // every fetch tagged with this
}
```

Use SSG when content is known at build time. Use ISR when it changes but can tolerate a short stale window — and prefer on-demand revalidation when a publish event exists, because a 60-second window on 4 million products means the cache hit rate is decided by traffic distribution, not by your `revalidate` value. Use SSR when the response depends on the request (auth, cookies, location). Use CSR only for pages that do not need SEO and are acceptable as an app shell.

> [!WARNING]
> Reading `cookies()`, `headers()`, or `searchParams` on a route removes it from the static path. In the catalog above, adding a locale read from cookies to the product page silently turned 4 million static pages into per-request renders and pushed origin CPU to 100% during the next sale. Check the build output for which routes are marked static, dynamic, or revalidated after any change to the data layer.

## Hydration, islands, and server components

Hydration is the browser attaching event handlers and state to server-rendered HTML. Until hydration finishes, the page looks interactive but is not. Large bundles delay that moment, which is why **partial hydration** and **islands architecture** hydrate only interactive regions.

React's version of this is selective hydration driven by `Suspense` boundaries: the runtime hydrates the boundaries the user interacts with first and can defer the rest. A page can therefore be interactive in the header before the reviews island is hydrated.

React Server Components (RSC) go further: components render on the server and send a serialized payload, never shipping their code to the browser. Client components remain for interactivity. The practical rule is "server by default, client only where state or browser APIs are needed."

Hydration cost is roughly proportional to the number of client component instances, not to the byte size alone. A 40-row table with a client component per cell hydrates 40 times; the same table rendered entirely on the server and wrapped in one client component hydrates once.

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

```js tab="Naive" group="layout-thrash" groupTitle="Reading and writing layout in the same loop"
// Bad: every read forces a fresh layout after the previous write.
for (const item of items) {
  item.style.width = `${item.offsetWidth + 10}px`;
}
```

```js tab="Batched" group="layout-thrash"
// Better: batch reads, then batch writes.
const widths = items.map((item) => item.offsetWidth);
items.forEach((item, index) => {
  item.style.width = `${widths[index] + 10}px`;
});
```

Rendering mode does not change the pipeline: a server-rendered page still runs layout and paint, and a CSR page still pays for CSSOM construction. What SSR changes is *when* the HTML arrives, and therefore how much of the pipeline can start before JavaScript is downloaded.

## Pre-rendering, lazy rendering, and SEO

Pre-rendering produces HTML before a user requests it. Lazy rendering defers non-critical regions until they are visible or idle. Both reduce initial work, but lazy content is not in the initial HTML; if SEO needs it, render it on the server and lazy-load only enhancements.

## Production notes

- **Cache HTML deliberately.** Static and ISR output can carry `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` at the CDN. Personalized SSR output must be `private, no-store` or keyed on the session cookie; caching it without a `Vary` split serves one user's cart badge to another.
- **Stream into a real error boundary.** When a `Suspense` child throws after the shell has been flushed, the status code has already been sent. Render an inline error region for that boundary instead of relying on a 500 page.
- **Guard the origin with a timeout.** A reviews service at p75 900 ms means p99 can be several seconds. Give every server-side fetch an `AbortSignal.timeout()` so one slow dependency does not pin every render slot.
- **Warm the cache after deploy.** A CDN full of cold ISR entries turns the first minutes after a release into a traffic spike on the origin. Prefetch the top routes at the end of the deploy.
- **Watch the bundle as a rendering decision.** Moving a charting library into a client component is a rendering decision with an INP consequence; moving it into a server component removes it from the critical path entirely.
- **Keep hydration deterministic.** `Date.now()`, `Math.random()`, and locale formatting during render produce markup the client cannot reproduce, and React throws the tree away. Format on the server and pass the string down.

### SEO and accessibility implications

- Crawlers index the HTML they receive. Googlebot executes JavaScript, but rendering is queued and can be delayed, and other crawlers (social preview bots, many SEO tools, and most LLM crawlers) do not execute it at all. Product titles, prices, canonical URLs, and structured data must be in the server HTML.
- Streaming is crawler-safe: the crawler reads the completed response, which contains every boundary's markup. It is not safe for *status* semantics — a boundary that fails after the first flush can leave a 200 with partial content.
- `notFound()` on a static route requires the page to be generated; a 404 that only exists after hydration is a soft 404 to a crawler.
- Server-rendered controls that are not yet hydrated are focusable and clickable but inert. Users of assistive technology can tab into a button that does nothing. Announce pending regions with `aria-busy`, keep spinners in `aria-live="polite"` regions, and avoid moving focus during a streamed update.
- Layout shift hurts more than Core Web Vitals: a banner injected above a form moves the caret and the tap target. Reserve space for anything that loads late.

## Bottlenecks

- **Origin render time.** SSR moves latency from the browser to your servers; a 600 ms render at 400 rps needs the same capacity as any other 600 ms service.
- **Hydration on low-end devices.** A 200 KB bundle is not 200 KB of CPU on a Moto G; parse and execute can be 4-6x the desktop number.
- **Client data waterfalls.** Nested `useEffect` fetches serialize requests that the server could have issued in parallel.
- **Cache stampede on ISR expiry.** A popular route that expires under high traffic can trigger many simultaneous regenerations unless the platform deduplicates them.
- **Streaming back-pressure.** A slow client holds a connection and a render slot; the edge buffers help only if the response is cacheable.
- **Third-party tags in the critical path.** A synchronous analytics or chat script delays both paint and hydration regardless of the render mode.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| CSR | Simple hosting, rich interactivity | Slow first paint, weak SEO |
| SSR | Fresh and personalized HTML | Server latency and cost |
| SSG | Fastest possible response | Rebuild for changes |
| ISR | Static speed with freshness | Stale window; regeneration spikes |
| Streaming | Progressive first paint | Errors after the flush cannot change the status |
| RSC | Less client JavaScript | New mental model and framework support |
| Islands | Hydration proportional to interactivity | Composition rules at island boundaries |
| Edge rendering | Low TTFB worldwide | Smaller runtime, regional data-access latency |
| Long CDN TTL on HTML | Excellent LCP | Users see stale prices and stale stock |

## Common mistakes

- Calling every page "SSR" when the framework actually statically generates it.
- Shipping a large client bundle to a page that only needs content.
- Assuming hydration is instant because the HTML is visible.
- Reading and writing layout properties in the same loop.
- Using CSR for pages that need search-engine indexing.
- Reading cookies or headers in a route that was supposed to be static, then wondering where the cache hit rate went.
- Caching personalized HTML at the CDN without splitting the cache key.
- Formatting dates and currencies differently on the server and the client, then blaming hydration for the mismatch error.
- Lazy-loading the hero image or the LCP text block.
- Treating a `Suspense` fallback as an error state, so a slow dependency looks like a broken page.

## Metrics to watch

- **TTFB p50/p75/p95 split by cache status** — edge hit versus origin render tells you whether to tune the cache or the query.
- **LCP p75 by route, device class, and country** — a single global LCP number hides the mobile tail.
- **INP p75** and the count of long tasks over 200 ms on the product page.
- **CLS p75** — should stay under 0.1; a spike usually follows a font or banner change.
- **JS bytes per route, compressed**, and the number of client component instances in the tree.
- **Hydration duration** measured from `navigationStart` to the first input that was handled without a delay.
- **CDN HTML hit ratio** and ISR regeneration count per minute.
- **Origin render time p75** and the share of renders that hit the slow-dependency timeout.

## Key takeaways

- Pick the rendering mode from SEO, personalization, and data freshness requirements — then write the number down per route.
- Hydration cost is a JavaScript cost; reduce client components to reduce it.
- Streaming moves the slow dependency off the critical path but gives up the ability to change the status code after the first flush.
- The critical rendering path is DOM + CSSOM → layout → paint → composite, in every rendering mode.
- Anything a crawler must index has to be in the server HTML, not behind a hydrated fetch.
- Measure with real user metrics, not only build output.

## Next

Continue with [Core Web Vitals and the performance budget](/topics/core-web-vitals) to measure and improve what rendering produces.
