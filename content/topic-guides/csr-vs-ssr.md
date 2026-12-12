---
topic: csr-vs-ssr
title: CSR vs SSR
summary: Where the HTML is produced, what the user sees first, and how to choose between a client-rendered app and server rendering per route.
solutions:
  - question: "What is CSR vs SSR, in one or two sentences?"
    answer: "CSR ships a small HTML shell and builds the page in the browser with JavaScript; SSR builds the HTML on the server for each request so the browser can paint content before the bundle runs."
  - question: "Why does CSR vs SSR exist? What problem does it solve?"
    answer: "A blank shell hurts first paint, SEO, and slow devices. Server rendering sends usable HTML immediately, while client rendering keeps navigation and interactivity cheap after the first load. Most products need both, per route."
  - question: "How does CSR vs SSR work internally?"
    answer: "In CSR the browser downloads HTML, CSS, and JavaScript, executes the bundle, fetches data, and then renders. In SSR the server fetches data, renders the component tree to HTML, streams it, and the browser hydrates it by attaching event handlers to the existing DOM."
  - question: "When would you use CSR vs SSR, and when would you avoid it?"
    answer: "Use SSR or static generation for public, SEO-sensitive, first-load-critical pages such as marketing, catalog, and article pages. Use CSR for authenticated dashboards and highly interactive screens behind a login, where first paint and SEO matter less."
  - question: "What trade-offs does CSR vs SSR introduce in production?"
    answer: "SSR moves work to the server, so you pay per request in CPU and need caching. It also creates hydration cost and server/client mismatch bugs. CSR keeps the server cheap but delays first content and depends on the bundle, so slow devices and networks suffer."
  - question: "What are common mistakes or misconceptions about CSR vs SSR?"
    answer: "Assuming SSR makes an app fast without counting hydration, treating CSR as automatically bad for SEO, reading browser APIs during server render, and shipping the whole page as a client component because one widget is interactive."
  - question: "Describe a production scenario involving CSR vs SSR and how you would handle it."
    answer: "A product page ranked well but had a 4-second LCP on mobile because the catalog was rendered client-side. Moving the list and prices to a server component with static revalidation cut LCP under two seconds, while the cart drawer stayed a client island."
codeTabs:
  title: The same product list, rendered in each model
  tabs:
    - label: React SPA (CSR)
      language: tsx
      code: |
        // The browser downloads this, then fetches and renders.
        import { useEffect, useState } from "react";

        type Product = { id: string; name: string; price: number };

        export default function Products() {
          const [products, setProducts] = useState<Product[] | null>(null);
          const [error, setError] = useState<string | null>(null);

          useEffect(() => {
            fetch("/api/products")
              .then((response) => {
                if (!response.ok) throw new Error("Request failed");
                return response.json();
              })
              .then(setProducts)
              .catch(() => setError("Could not load products"));
          }, []);

          if (error) return <p>{error}</p>;
          if (!products) return <p>Loading products…</p>;

          return (
            <ul>
              {products.map((product) => (
                <li key={product.id}>
                  {product.name} — ${product.price}
                </li>
              ))}
            </ul>
          );
        }
    - label: Next.js (SSR)
      language: tsx
      code: |
        // app/products/page.tsx — a server component by default.
        type Product = { id: string; name: string; price: number };

        async function getProducts(): Promise<Product[]> {
          const response = await fetch("https://api.example.com/products", {
            next: { revalidate: 60 },
          });
          if (!response.ok) throw new Error("Failed to load products");
          return response.json();
        }

        export default async function ProductsPage() {
          const products = await getProducts();

          return (
            <ul>
              {products.map((product) => (
                <li key={product.id}>
                  {product.name} — ${product.price}
                </li>
              ))}
            </ul>
          );
        }
---

## The decision in one line

The question is not "CSR or SSR for the app". It is "which routes need HTML before JavaScript runs, and which routes are fine as an interactive shell". Choose per route, then keep the interactive parts as small client islands.

## What each model actually does

| Stage | CSR | SSR |
| --- | --- | --- |
| First response | Small HTML shell plus a script tag | Full HTML for the route |
| Data fetch | In the browser, after the bundle executes | On the server, before the response |
| First contentful paint | After JS parse, execute, and fetch | As soon as HTML streams |
| Interactivity | Immediately after render | After hydration attaches handlers |
| Server cost | Static files and API calls | Render CPU per request or per revalidation |
| SEO | Depends on crawler JS execution | HTML is present in the response |

SSR is not automatically faster for the user. The page can paint and still be unresponsive until hydration finishes, and a heavy component tree makes hydration the real bottleneck. Measure both first paint and interaction readiness.

## Rendering pipeline

```mermaid title="Where each model spends time"
flowchart LR
  subgraph CSR
    A[HTML shell] --> B[Download JS]
    B --> C[Execute bundle]
    C --> D[Fetch data]
    D --> E[Render and handle input]
  end
  subgraph SSR
    F[Request] --> G[Fetch data on server]
    G --> H[Render HTML]
    H --> I[Stream to browser]
    I --> J[Hydrate handlers]
  end
```

## Hybrid is the normal answer

Modern frameworks let you mix models in one app. A marketing page is statically generated, a product page is server-rendered with revalidation, and the cart drawer or comment box is a client component. The goal is to keep the server-rendered shell large and the client bundle small, so users see content early and interact soon after.

## When to choose which

- **SSR or static generation:** public pages, catalog and article pages, SEO-critical content, slow devices, and anything where first paint drives conversion.
- **CSR:** authenticated dashboards, editors, and screens where the data is user-specific and the first paint is less important than rich interaction.
- **Streaming SSR:** long pages where you want the shell and above-the-fold content immediately and slower sections to arrive later.
- **Static with revalidation:** content that changes on a schedule rather than per request.

## Trade-offs and bottlenecks

- SSR adds server CPU per request; cache or revalidate aggressively.
- Hydration is CPU work in the browser; large client trees erase the first-paint gain.
- Server and client can disagree on time, locale, or random values, causing hydration mismatches.
- CSR keeps infrastructure cheap but makes performance depend on bundle size, network, and device.
- Auth and personalization complicate caching: a cached SSR response must not leak one user's data to another.

## Common mistakes

- Reading `window`, `localStorage`, or `Date.now()` during server render without guarding it.
- Marking an entire page as a client component because one button is interactive.
- Fetching the same data on the server and again in the browser.
- Assuming SSR fixes Core Web Vitals without measuring hydration and LCP.
- Caching personalized SSR output in a shared cache.

## Production notes

- Measure LCP, INP, and TTFB separately for server-rendered and client-rendered routes.
- Keep client components at the leaves; pass serializable data down from the server.
- Set explicit cache and revalidation policies per route.
- Add error and loading boundaries around server data fetching.
- Test on a throttled mid-range phone, not just a developer laptop.

## Interview framing

Define both models, then describe the timeline: server render, stream, hydrate, fetch, interact. Name one route where each wins, the hydration cost of SSR, and the SEO and first-paint cost of CSR. Close with a hybrid example and the metric you would use to decide.
