---
title: Frontend networking, caching, and real-time transport
summary: REST versus GraphQL, HTTP freshness and validation, ETags, CDN request collapsing, cursor and offset pagination, polling, SSE and WebSockets, retries, deduping, cancellation, BFF, CORS, and the cache keys that decide whether any of it works.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, networking, http, websockets, sse, caching, cors, pagination, etag, nextjs]
objectives:
  - Choose between REST, GraphQL, polling, WebSockets, and SSE from traffic shape
  - Use Cache-Control, ETag, Vary, and stale-while-revalidate without leaking private data
  - Implement retries, deduping, and cancellation that survive real networks
  - Design cursor pagination and infinite scroll that stay correct and accessible
  - Read cache hit ratio, TTFB, and retry rate to find the real bottleneck
---

## Overview

Frontend networking is about shaping requests so the browser and CDN can do as much work as possible, while keeping the UI responsive when the network is slow or unreliable.

The production scenario in this lesson is the account area of a marketplace at `shop.example.com`. Order history holds 1.4 million orders, the most active 2% of accounts have over 400 orders, and 31% of sessions are on 3G-class connections. Catalogue pages are anonymized and cached at the CDN; order pages are per-user and must never be.

Three incidents shaped the current design:

- A shared CDN cache served one customer's saved address to another for 40 minutes, because the response carried `Cache-Control: public, max-age=300` and no `Vary` on the session cookie. The fix was `private, no-store` plus a CDN rule that strips cacheability from any response with `Set-Cookie`.
- A "retry on network error" wrapper replayed a `POST /orders` and created a duplicate order. The fix was an idempotency key and retrying only idempotent requests.
- Infinite scroll hid 300 orders behind a scroll position, so keyboard and screen reader users could not reach them, and the offset pagination skipped rows while new orders arrived.

The key decisions are the transport (REST, GraphQL, WebSocket, SSE), the caching layer (HTTP, service worker, query cache), and the failure strategy (retry, timeout, fallback).

## What HTTP caching and transport choices do — and what they do not do

| HTTP caching does | Why it matters |
| --- | --- |
| Skip the network entirely while a response is fresh | A CDN hit can answer in 20 ms instead of 180 ms |
| Revalidate cheaply with `ETag` and return `304` | Saves bandwidth and server render time when data is unchanged |
| Serve stale content while refreshing | Users see content immediately after expiry |
| Absorb traffic spikes at the edge | Origin sees a fraction of the requests |
| Collapse concurrent identical misses | One origin request per key per window |
| Fall back to stale content on origin errors | `stale-if-error` turns an outage into a stale page |
| Let the browser keep the response across navigations | Back-button and repeat-visit speed |

| HTTP caching does not do | Use instead |
| --- | --- |
| Invalidate on a data change | Short TTLs, versioned URLs, `ETag`, or a CDN purge |
| Personalize a cached response | Client fetch, edge personalization, or per-user cache keys |
| Protect private data | `private`, `no-store`, and a `Vary` policy you have tested |
| Make a slow origin fast for the first user | Prewarming, streaming, or a faster query |
| Replace a client query cache | TanStack Query or a framework loader for keyed, deduped reads |
| Guarantee a request is delivered | Offline queue plus idempotency keys |
| Fix a chatty API | A BFF, aggregation, or GraphQL field selection |
| Make retries safe | Idempotent handlers and idempotency keys |

> [!WARNING]
> Caches above you are shared and mostly invisible: the browser, the service worker, an office proxy, the CDN's outer tier, and the CDN's inner tier. Any of them may ignore `Vary` if configured to, and a single mis-scoped `public` response on an authenticated route is a data breach, not a performance bug. Treat every cached response as if it will be shown to someone else.

## How it works

A cached response has a **freshness lifetime** (`max-age`, or `s-maxage` for shared caches). Inside it, the cache answers without contacting the origin. When it expires, the cache performs a **conditional request**: it sends the stored `ETag` as `If-None-Match` (or `Last-Modified` as `If-Modified-Since`) and the origin answers `304 Not Modified` with no body, which resets the freshness clock. Without a validator, an expired entry can only be fully re-fetched.

```http title="Cacheable response"
HTTP/1.1 200 OK
Cache-Control: public, max-age=60, stale-while-revalidate=300
ETag: "v42"

GET /api/products
If-None-Match: "v42"

HTTP/1.1 304 Not Modified
```

- `max-age` lets the browser reuse a response without asking.
- `stale-while-revalidate` serves stale data while refreshing in the background.
- An `ETag` lets the server answer `304` when nothing changed.
- Use `no-store` for sensitive data; use `private` for per-user responses.

```mermaid title="Cache revalidation flow"
flowchart LR
  Browser[Browser] -->|cached and fresh| Use[Use cache]
  Browser -->|stale| Reval[Revalidate with ETag]
  Reval -->|304| Use
  Reval -->|200| Replace[Replace cache entry]
  Replace --> Use
```

The header set that matters in practice:

| Directive | Meaning | Typical value here |
| --- | --- | --- |
| `max-age` | Freshness lifetime in the browser | 60 s for catalogue JSON |
| `s-maxage` | Freshness lifetime in shared caches | 300 s for CDN HTML |
| `private` | Browser may cache, CDN may not | Per-user order pages |
| `no-store` | Nothing may store it | Payment and address pages |
| `no-cache` | May store, must revalidate before use | HTML that changes per deploy |
| `must-revalidate` | No stale use once expired | Inventory counts |
| `stale-while-revalidate` | Serve stale up to N seconds while refreshing | Catalogue lists |
| `stale-if-error` | Serve stale up to N seconds on 5xx | Marketing pages |
| `Vary` | Extends the cache key | `Accept-Encoding`, `Accept-Language` |
| `ETag` / `Last-Modified` | Validators for conditional requests | Derived from row version |

`no-cache` is the most misread directive: it does **not** mean "do not cache", it means "revalidate before reuse". `no-store` is the one that means "do not cache".

```mermaid title="Stale-while-revalidate at the CDN"
sequenceDiagram
  participant B as Browser
  participant C as CDN edge
  participant O as Origin
  B->>C: GET catalogue page
  C->>C: Entry is stale but inside SWR window
  C-->>B: Immediate stale response
  C->>O: Background revalidation
  O-->>C: Fresh response replaces entry
  B->>C: GET catalogue page again
  C-->>B: Fresh response from edge
```

Request collapsing is the other half of the same mechanism. When 400 requests hit a cold key in the same second, a well-behaved CDN sends **one** request to the origin and answers all 400 from that response. When the CDN does not collapse, the origin sees a stampede — which is exactly what happened to the search endpoint during a flash sale, at 12,000 requests per minute against a route that takes 400 ms to render.

## Caching on the client and in the framework

```tsx tab="React + TanStack Query" group="cache-client" groupTitle="Who owns the cache on each stack"
import { keepPreviousData, useQuery } from "@tanstack/react-query";

export function useProducts(page: number) {
  return useQuery({
    queryKey: ["products", page],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/products?page=${page}`, {
        signal,
        // Let the browser HTTP cache participate instead of bypassing it.
        cache: "default",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json() as Promise<{ items: Product[]; nextCursor: string | null }>;
    },
    // Fresh for 30 s, then a background refetch: the UI never blocks.
    staleTime: 30_000,
    // Keep the previous page visible while the next page loads.
    placeholderData: keepPreviousData,
  });
}
```

```tsx tab="Next.js server fetch" group="cache-client"
// App Router: fetch is not cached by default in Next.js 15 and later.
// Opt in explicitly per request, and tag it for invalidation.
export async function getProducts() {
  const response = await fetch("https://api.shop.example.com/products", {
    next: { revalidate: 60, tags: ["products"] },
  });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<Product[]>;
}

export default async function Page() {
  const products = await getProducts();
  return <ProductGrid items={products} />;
}
```

```tsx tab="Next.js route handler" group="cache-client"
import { NextResponse } from "next/server";

// When the framework route is the edge, the response headers are your API.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const cursor = searchParams.get("cursor") ?? undefined;

  const page = await listOrders(cursor);

  return NextResponse.json(page, {
    headers: {
      // Anonymous catalogue data only. Per-user data is never public.
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      ETag: `"${page.version}"`,
    },
  });
}
```

Three layers now exist on purpose: the browser HTTP cache (assets and cacheable API responses), the framework cache (server-side fetch with tags and TTLs), and the client query cache (keyed reads with staleness). Each needs its own invalidation story — a `revalidateTag` does not invalidate the browser's copy, and `invalidateQueries` does not touch the CDN.

## REST versus GraphQL

| Concern | REST | GraphQL |
| --- | --- | --- |
| Shape | Fixed endpoints | Client-selected fields |
| Caching | Natural HTTP caching | Harder; usually POST |
| Over-fetching | Common | Avoidable |
| Under-fetching | Multiple requests | One query |
| Tooling | Simple | Schema and codegen |
| Best fit | Resource-oriented APIs | Aggregated, varied client needs |

GraphQL is not automatically faster. It shifts work to the server and makes caching harder. If a REST endpoint already matches the screen, keep it.

> [!INFO]
> GraphQL over HTTP `POST` is effectively uncacheable at the CDN unless you use persisted queries with `GET`. That single detail often erases GraphQL's payload savings on a read-heavy catalogue, because every query reaches the origin.

## Pagination and infinite scroll

- **Offset pagination** is simple but drifts when rows change.
- **Cursor pagination** is stable for feeds and large datasets.
- **Infinite scroll** needs an intersection observer, a known end state, and a fallback for keyboard users.
- Deduplicate by id when pages overlap.

| Approach | Query cost | Stability | Best for |
| --- | --- | --- | --- |
| `LIMIT/OFFSET` | Grows with offset; the database reads and discards rows | Rows shift when data changes | Small, administrative lists |
| Keyset (cursor) | Constant for an indexed `(sort, id)` | Stable across inserts | Feeds, order history, catalogues |
| Page number + total count | Extra `COUNT(*)` per request | Same drift as offset | Search results with a page control |

```ts title="api/products.ts"
export async function fetchPage(cursor?: string, signal?: AbortSignal) {
  const url = new URL("/api/products", window.location.origin);
  if (cursor) url.searchParams.set("cursor", cursor);
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<{ items: Product[]; nextCursor: string | null }>;
}
```

```sql tab="Offset" group="pagination" groupTitle="Offset and cursor pagination for the order list"
-- Simple, but page 20 of a 400-order account reads and discards 7,600 rows,
-- and a new order inserted mid-scroll repeats a row on the next page.
SELECT id, placed_at, total_minor
FROM orders
WHERE account_id = $1
ORDER BY placed_at DESC, id DESC
LIMIT 20 OFFSET $2;
```

```sql tab="Cursor" group="pagination"
-- Keyset pagination: the cursor is the last row's sort key, encoded in the
-- client. Constant cost at any depth, and stable while rows are inserted.
SELECT id, placed_at, total_minor
FROM orders
WHERE account_id = $1
  AND (placed_at, id) < ($2, $3)
ORDER BY placed_at DESC, id DESC
LIMIT 20;
```

```tsx tab="Client accumulation" group="pagination"
import { useInfiniteQuery } from "@tanstack/react-query";

export function useOrderFeed(accountId: string) {
  return useInfiniteQuery({
    queryKey: ["orders", accountId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => fetchPage(pageParam, signal),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    // A page can overlap the previous one when rows are inserted; drop dupes.
    select: (data) => {
      const seen = new Set<string>();
      return data.pages
        .flatMap((page) => page.items)
        .filter((item) => (seen.has(item.id) ? false : seen.add(item.id)));
    },
  });
}
```

The cursor must encode the full sort key. Ordering by `placed_at` alone is not stable — two orders placed in the same millisecond can swap between pages — so the cursor carries `(placed_at, id)` and the index must match that tuple.

For accessibility and crawlers, an infinite feed still needs real links. Render a "Next page" `<a href="?cursor=...">` that the intersection observer clicks for pointer users; keyboard users can activate it directly, and a crawler can follow it.

## Real-time transport

| Transport | Direction | Best for |
| --- | --- | --- |
| Polling | Client → server repeatedly | Low-frequency updates |
| Long polling | Server holds request | Legacy compatibility |
| SSE | Server → client | Dashboards, notifications |
| WebSocket | Bidirectional | Chat, collaboration, games |

```ts title="realtime/notifications.ts"
const source = new EventSource("/api/notifications/stream");
source.addEventListener("notification", (event) => {
  const payload = JSON.parse(event.data);
  prependNotification(payload);
});
source.onerror = () => {
  // EventSource reconnects automatically; expose a degraded state.
  setConnectionState("reconnecting");
};
```

```ts tab="SSE server" group="transport" groupTitle="Server push in both directions"
// The server half of the EventSource above. The comments matter more than the
// code: no compression, no buffering, and a heartbeat to survive proxies.
export async function GET(request: Request) {
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

      send("ready", { ok: true });

      // A comment line every 15 s keeps idle connections from being closed.
      const heartbeat = setInterval(() => controller.enqueue(encoder.encode(": ping\n\n")), 15_000);

      request.signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      // Disable proxy buffering so events arrive as they are produced.
      "X-Accel-Buffering": "no",
    },
  });
}
```

```ts tab="WebSocket" group="transport"
// Bidirectional: needs heartbeat, reconnect with backoff, and a resubscribe
// step, because the connection outlives any single view.
let attempt = 0;

function connect(): WebSocket {
  const socket = new WebSocket("wss://shop.example.com/ws");

  socket.onopen = () => {
    setConnectionState("open");
    socket.send(JSON.stringify({ type: "subscribe", channel: "orders" }));
  };

  socket.onclose = () => {
    setConnectionState("closed");
    // Jitter prevents every client reconnecting in the same millisecond.
    const delay = Math.min(30_000, 500 * 2 ** attempt++) + Math.random() * 250;
    setTimeout(connect, delay);
  };

  return socket;
}
```

SSE is the cheaper choice for one-way streams: it is plain HTTP, survives a proxy, and reconnects by itself. WebSocket earns its complexity only when the client also pushes at high frequency.

## Retries, deduping, and cancellation

- Retry only idempotent requests and transient failures (`429`, `5xx`, timeouts).
- Use exponential backoff with jitter.
- Deduplicate identical in-flight requests.
- Cancel stale requests when the user navigates or the query changes.

```ts title="api/use-search.ts"
export function useSearch(term: string) {
  return useQuery({
    queryKey: ["search", term],
    queryFn: ({ signal }) => fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal }).then((r) => r.json()),
    enabled: term.length > 1,
    staleTime: 10_000,
    retry: (count, error) => count < 2 && isRetryable(error),
  });
}
```

TanStack Query cancels the previous query with the `signal` when the key changes, which prevents out-of-order results.

```ts tab="Idempotent write" group="resilience" groupTitle="Making retries safe"
// The client owns the key so a retry of the same intent is recognised as the
// same request. The server stores it and returns the original result.
const idempotencyKey = crypto.randomUUID();

async function placeOrder(cart: Cart) {
  const response = await fetch("/api/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ items: cart.items }),
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("Retry-After") ?? 5);
    await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
    return placeOrder(cart); // same key, so no duplicate order
  }

  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<Order>;
}
```

```ts tab="Retry policy" group="resilience"
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init: RequestInit = {},
  attempts = 3
): Promise<Response> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(input, {
        ...init,
        signal: AbortSignal.timeout(8_000),
      });

      if (!RETRYABLE.has(response.status) || attempt === attempts - 1) return response;

      // Respect Retry-After when the server sends one; otherwise back off.
      const retryAfter = Number(response.headers.get("Retry-After"));
      const backoff = Number.isFinite(retryAfter)
        ? retryAfter * 1000
        : Math.min(2 ** attempt * 300, 5_000);

      await new Promise((resolve) => setTimeout(resolve, backoff + Math.random() * 200));
    } catch (error) {
      // A timeout or network failure is retryable; an abort by the caller is not.
      if (attempt === attempts - 1 || (error as Error).name === "AbortError") throw error;
    }
  }

  throw new Error("unreachable");
}
```

Retries must be bounded *globally*, not per component. Three layers of retries — the query, the fetch wrapper, and the CDN — multiply into 27 attempts against a service that is already failing.

## BFF, CORS, and rate limits

- A **Backend for Frontend** aggregates and reshapes data for one client, keeping browser requests simple.
- **CORS** is a server policy; the browser enforces it. Preflight `OPTIONS` requests appear when methods or headers are non-simple.
- Handle `429` with a visible retry state and respect `Retry-After`.
- Use timeouts so a hung request does not block the UI forever.
- Publish an API contract or schema so the frontend and backend fail together in CI, not in production.

## Offline queue

When a mutation fails because the network is down, queue it locally and replay when connectivity returns. Make the operation idempotent with a client-generated key, and show a pending state so the user knows the write is not confirmed.

## Production notes

- **Cache keys are policy.** `Vary: Cookie` on a CDN is usually a cache bypass in disguise; prefer `private` for authenticated responses and keep `Vary` to `Accept-Encoding` and `Accept-Language`.
- **Strip cacheability from `Set-Cookie` responses** with a CDN rule. A login response that inherits `public` from a default rule is how session tokens land in a shared cache.
- **Send the version in the `ETag`, not the timestamp alone.** A row-version `ETag` makes `304`s accurate even when writes stop; `Last-Modified` has one-second granularity and lies under rapid edits.
- **Warm the cache before the traffic arrives.** After a deploy, request the top 200 catalogue URLs so the first real users are not the ones paying for the render.
- **Watch the `Age` header.** `Age: 3000` on a 300-second `s-maxage` means your origin is not being consulted when you think it is.
- **HTTP/2 or HTTP/3 for the asset host** removes connection setup per request and lets small requests share a connection; it does not reduce payload bytes.
- **Cookies are uploaded on every request.** A 4 KB cookie jar on every API call is a per-request tax on mobile uploads.

### SEO and accessibility implications

- Crawlers follow links, not scroll events. Server-render the first page and expose pagination as real `<a href>` links if the deeper pages matter for indexing.
- Canonical URLs on paginated lists should point to the page itself, not always to page 1, or the deeper pages drop out of the index.
- A live-updating region needs `aria-live="polite"` and a stable DOM order; a notification that only appears visually is invisible to screen readers.
- A reconnect banner should not steal focus, but it must be announced — pair it with a polite live region.
- `429` and offline states need visible, keyboard-reachable retry controls; a spinner that never resolves is the most common accessibility failure of a retry strategy.

## Bottlenecks

- **Cache hit ratio.** Below roughly 80% on an anonymous route, the CDN is decoration; the origin sees most traffic.
- **Origin render time on cache miss.** The p99 miss is what users feel during a spike.
- **Chatty request graphs.** Five sequential requests at 200 ms each is a 1 s waterfall no matter how fast each one is.
- **Large payloads.** A 900 KB JSON page on 3G costs more than the render that produced it.
- **Unbounded in-flight requests.** A search box without cancellation keeps every keystroke's request alive.
- **Connection limits.** HTTP/1.1 caps at six connections per origin; a page with 80 requests queues behind them.
- **Retry amplification.** Client retries plus CDN retries against a degraded origin turn a brownout into an outage.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| REST | Simple caching and tooling | Multiple round trips |
| GraphQL | Flexible payloads | Harder caching and server complexity |
| SSE | Simple server push | One-way only |
| WebSocket | Low-latency bidirectional | Connection management |
| Aggressive retries | Improves flaky networks | Can amplify outages |
| Offline queue | Better UX on poor networks | Conflict resolution |
| Long CDN TTL | Excellent hit ratio and TTFB | Stale content until purge |
| Short TTL | Freshness | More origin traffic |
| Cursor pagination | Stable and constant cost | Opaque URLs, no page numbers |
| Infinite scroll | Natural browsing | Accessibility and SEO fallbacks required |

## Common mistakes

- Retrying non-idempotent writes without an idempotency key.
- Ignoring `AbortSignal` and rendering stale search results.
- Using GraphQL for a single simple resource.
- Forgetting `Vary` or `Cache-Control: private` on personalized responses.
- Treating CORS as a frontend bug instead of a server policy.
- Confusing `no-cache` with `no-store`, then wondering why the browser keeps a response.
- Caching HTML with `public` while the HTML contains a CSRF token.
- Paginating with `OFFSET` on a table that receives inserts, then showing duplicate rows.
- Building infinite scroll with no link, no end state, and no keyboard path.
- Adding retries at three layers at once.

## Metrics to watch

- **CDN cache hit ratio by route and by status code** — separate `200` hits from `304` revalidations.
- **`Age` distribution** at the edge, which reveals how long responses actually live.
- **TTFB p50/p95 split by cache status** (hit, revalidated, miss).
- **Bytes transferred per session** and JSON payload size p95 per endpoint.
- **Request count per page view**, plus duplicate in-flight requests per key.
- **Retry rate and 429 rate**, and the share of requests that eventually succeeded after a retry.
- **Pagination depth reached**, and the share of users who hit the second page.
- **Realtime connection count, reconnect rate, and message lag** for SSE and WebSocket.
- **Offline queue depth and replay failure rate**.

## Key takeaways

- Let HTTP caching do the first layer of work; use ETags and cache headers, and know which cache you are talking to.
- Pick the transport from the update direction and frequency.
- Cancel, dedupe, and retry deliberately — and only retry what is safe to repeat.
- Cursor pagination is the default for any list that grows; infinite scroll needs a link fallback.
- A BFF and a published contract reduce frontend/backend drift.
- Private data must never inherit a public cache policy.

## Next

Read [Browser storage and offline-first caching](/topics/browser-storage-and-offline) for the next layer beyond HTTP caching.
