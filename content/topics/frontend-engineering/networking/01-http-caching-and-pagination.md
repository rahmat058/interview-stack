---
title: Frontend networking, caching, and real-time transport
summary: REST versus GraphQL, HTTP caching and ETags, pagination, polling, WebSockets, SSE, retries, deduping, cancellation, BFF, and CORS.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, networking, http, websockets, sse, caching, cors]
objectives:
  - Choose between REST, GraphQL, polling, WebSockets, and SSE
  - Use ETags and cache headers correctly
  - Implement retries, deduping, and cancellation
  - Design a resilient pagination and error strategy
---

## Overview

Frontend networking is about shaping requests so the browser and CDN can do as much work as possible, while keeping the UI responsive when the network is slow or unreliable.

The key decisions are the transport (REST, GraphQL, WebSocket, SSE), the caching layer (HTTP, service worker, query cache), and the failure strategy (retry, timeout, fallback).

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

## HTTP caching and ETags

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
  Browser["Browser"] -->|cached and fresh| Use["Use cache"]
  Browser -->|stale| Reval["Revalidate with ETag"]
  Reval -->|304| Use
  Reval -->|200| Replace["Replace cache entry"]
  Replace --> Use
```

## Pagination and infinite scroll

- **Offset pagination** is simple but drifts when rows change.
- **Cursor pagination** is stable for feeds and large datasets.
- **Infinite scroll** needs an intersection observer, a known end state, and a fallback for keyboard users.
- Deduplicate by id when pages overlap.

```ts title="api/products.ts"
export async function fetchPage(cursor?: string, signal?: AbortSignal) {
  const url = new URL("/api/products", window.location.origin);
  if (cursor) url.searchParams.set("cursor", cursor);
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<{ items: Product[]; nextCursor: string | null }>;
}
```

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

## BFF, CORS, and rate limits

- A **Backend for Frontend** aggregates and reshapes data for one client, keeping browser requests simple.
- **CORS** is a server policy; the browser enforces it. Preflight `OPTIONS` requests appear when methods or headers are non-simple.
- Handle `429` with a visible retry state and respect `Retry-After`.
- Use timeouts so a hung request does not block the UI forever.
- Publish an API contract or schema so the frontend and backend fail together in CI, not in production.

## Offline queue

When a mutation fails because the network is down, queue it locally and replay when connectivity returns. Make the operation idempotent with a client-generated key, and show a pending state so the user knows the write is not confirmed.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| REST | Simple caching and tooling | Multiple round trips |
| GraphQL | Flexible payloads | Harder caching and server complexity |
| SSE | Simple server push | One-way only |
| WebSocket | Low-latency bidirectional | Connection management |
| Aggressive retries | Improves flaky networks | Can amplify outages |
| Offline queue | Better UX on poor networks | Conflict resolution |

## Common mistakes

- Retrying non-idempotent writes without an idempotency key.
- Ignoring `AbortSignal` and rendering stale search results.
- Using GraphQL for a single simple resource.
- Forgetting `Vary` or `Cache-Control: private` on personalized responses.
- Treating CORS as a frontend bug instead of a server policy.

## Key takeaways

- Let HTTP caching do the first layer of work; use ETags and cache headers.
- Pick the transport from the update direction and frequency.
- Cancel, dedupe, and retry deliberately.
- A BFF and a published contract reduce frontend/backend drift.

## Next

Read [Browser storage and offline-first caching](/topics/browser-storage-and-offline) for the next layer beyond HTTP caching.
