---
title: React essentials for full-stack developers
summary: Build the frontend half of a production commerce app — render and reconcile, state ownership, effect discipline, server data with TanStack Query or Next.js server components, routing and protected routes, forms, performance budgets, accessibility, SEO, and the browser metrics that prove a regression.
difficulty: intermediate
catalogTracks: [full-stack-toolkit, frontend-engineering]
tags: [react, hooks, components, routing, forms, tanstack-query, typescript, nextjs, performance, accessibility]
objectives:
  - Build components with clear props and state boundaries and stable keys
  - Use hooks without stale closures, unnecessary effects, or derived state in useState
  - Fetch and mutate server data with a query cache or a Next.js server component
  - Implement routing, forms, and role-based UI in React and Next.js
  - Set performance and accessibility budgets and read the browser metrics that prove them
---

## Overview

React is a rendering library with a small API and a large set of conventions. The interview signal is in component boundaries, state ownership, effect discipline, and how you fetch and mutate server data.

The production scenario is the storefront at `shop.example.com`: a product listing page with 600 SKUs, a filter rail, a reviews panel, and a checkout flow. Marketing runs paid traffic to the listing page, so 60 percent of sessions arrive on a mid-tier Android phone over a slow 4G connection. Three measured problems made this page the top support topic for a quarter:

1. **LCP of 4.1 seconds.** The listing shipped as a client-only SPA, so the browser had to download 480 KB of JavaScript before it could even start fetching products.
2. **INP of 350 milliseconds.** Every keystroke in the filter input re-rendered all 600 rows, because the filter value lived in the page component and every row was declared inline.
3. **A silent data bug.** The cart row list used the array index as its key. After removing an item, the quantity input kept the previous row's value, so customers edited the wrong line.

None of these are React bugs. Each is a state-ownership, rendering, or data-fetching decision, which is exactly what this lesson covers.

## What React does — and what it does not do

React is a UI library for describing what a screen should look like from current data. It is not a framework, a data layer, or a router.

| React does | Why it matters here |
| --- | --- |
| Render a tree of components from props and state | The UI becomes a function of data |
| Reconcile the previous tree with the new one | Only changed DOM nodes are touched |
| Preserve component state by position and key | Predictable identity across renders |
| Batch state updates in event handlers | Fewer renders per interaction |
| Run effects after the commit | Integration point for non-React systems |
| Suspend and stream with `Suspense` and transitions | Keep input responsive while work completes |
| Compose behaviour through hooks and children | No inheritance, no mixins |
| Enforce a declarative, pure render contract | Rendering can be interrupted and retried |

| React does not do by itself | Use instead |
| --- | --- |
| Routing | React Router, TanStack Router, or the Next.js App Router |
| Server state caching, deduplication, and refetch | TanStack Query, SWR, or a server component |
| Forms, validation, and error display | Controlled inputs plus a schema, or a form library |
| Server rendering, static generation, and streaming | Next.js, Remix, or your own server renderer |
| Code splitting at the route level | A bundler or framework route convention |
| Global state with devtools | Context plus reducers, Zustand, or Redux Toolkit |
| Accessibility and semantic HTML | You; React only forwards props |
| SEO metadata and sitemaps | Server rendering plus framework metadata APIs |
| Authorization | The server; a client check is UX only |
| Image optimisation and font strategy | A framework image component or your CDN |

> [!INFO]
> React never guarantees that a render runs exactly once. In development `StrictMode` deliberately mounts, unmounts, and remounts components and re-runs effects to surface impure renders and missing cleanup. Code that creates a subscription, a timer, or a charge in a render or a non-idempotent effect is a bug that production will eventually find for you.

## How it works

A render is a pure function from props and state to a description of the UI. React then reconciles that description against the previous one, commits the minimal DOM changes, and finally runs effects. The important consequence: identity is positional. React decides "this is the same component as before" from the position in the tree and the `key`, not from the data inside.

```mermaid title="React data flow"
flowchart TD
  Parent[Parent component] -->|props| Child[Child component]
  Child -->|callback| Parent
  State[Local state] --> Child
  Server[Server query cache] --> Child
  Router[URL and route params] --> Child
```

Data flows down through props; events flow up through callbacks. Lift state only as high as needed.

Each update walks the same three phases, and where you put work determines whether it can be interrupted or undone:

```mermaid title="Render reconcile commit"
flowchart TD
  Trigger[State or prop change] --> Render[Render phase builds a new tree]
  Render --> Diff[Reconcile against the previous tree]
  Diff --> Key{Key and type match}
  Key -->|yes| Reuse[Reuse the DOM node and its state]
  Key -->|no| Remount[Unmount and mount a new node]
  Reuse --> Commit[Commit phase updates the DOM]
  Remount --> Commit
  Commit --> Effects[Run layout and passive effects]
  Effects --> Idle[Wait for the next update]
```

| Phase | Runs | Must be | Symptom when you break the rule |
| --- | --- | --- | --- |
| Render | On every state or prop change, possibly more than once | Pure, no side effects | Duplicate requests, flash of wrong data |
| Reconcile | On the new tree | Keyed by identity | State jumping between rows |
| Commit | After the diff | Fast | Janky frames, slow paint |
| Effects | After paint, or before it with `useLayoutEffect` | Idempotent with cleanup | Leaked listeners, stale timers |

## Components, props, and state

```tsx title="components/order-card.tsx"
type OrderCardProps = {
  order: { id: string; status: string; totalMinor: number };
  onCancel: (id: string) => void;
};

export function OrderCard({ order, onCancel }: OrderCardProps) {
  const [pending, setPending] = useState(false);

  async function handleCancel() {
    setPending(true);
    try {
      await onCancel(order.id);
    } finally {
      setPending(false);
    }
  }

  return (
    <article>
      <h3>Order {order.id}</h3>
      <p>{order.status} · {formatMoney(order.totalMinor)}</p>
      <button type="button" onClick={handleCancel} disabled={pending}>
        {pending ? "Cancelling…" : "Cancel"}
      </button>
    </article>
  );
}
```

Keep components presentational unless they own a concern. Derive values during render instead of storing them in state: `const total = items.reduce(...)` is always correct, while `const [total, setTotal]` needs an effect to stay in sync and drifts the moment a new code path forgets to update it.

Three rules cover most state bugs:

- **Colocate state.** The filter value belongs in the filter component, not three levels above the list it filters.
- **Key by identity, never by index**, for any list that can be reordered, filtered, or inserted into. Use the server id; generate a stable id at creation time for client-only rows.
- **Lift only what is shared.** Two siblings needing the same value is the trigger to lift, not a suspicion that a parent might want it later.

> [!WARNING]
> A component that owns a `useState` and receives a new `key` is a different component instance. Using `key={Math.random()}` or an index in a dynamic list silently throws away input values, scroll position, and component state. It looks like a rendering fix and behaves like a data-loss bug.

## Hooks

- `useState` for local state.
- `useEffect` for synchronizing with external systems, not for deriving data.
- `useRef` for mutable values and DOM references.
- `useMemo`/`useCallback` for expensive computations or stable identities, only when measured.
- Custom hooks for reusable logic.

```tsx title="hooks/use-debounced-value.ts"
export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}
```

A common bug is a stale closure: an effect captures an old state value. Include dependencies or use a ref when the latest value matters.

```tsx title="hooks/use-interval.ts — latest value without re-subscribing"
export function useInterval(callback: () => void, delayMs: number) {
  const saved = useRef(callback);

  // Keep the ref current without restarting the interval on every render.
  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  useEffect(() => {
    const id = setInterval(() => saved.current(), delayMs);
    return () => clearInterval(id); // cleanup is what prevents the leak
  }, [delayMs]);
}
```

An effect needs a cleanup whenever it starts something that outlives the render: a timer, a subscription, an `AbortController`, a WebSocket. And an effect is usually the wrong tool when the answer is "compute it during render", "reset the component with a key", or "handle it in the event handler that caused it".

## Server data with TanStack Query

```tsx title="features/orders/use-orders.ts"
export function useOrders() {
  return useQuery({
    queryKey: ["orders"],
    queryFn: () => fetch("/api/orders").then((response) => response.json()),
  });
}
```

Do not keep server data in `useState` and `useEffect` if a query library can cache, deduplicate, and refetch it. Server state has different rules from UI state: it is not owned by the component, it can be stale, and two components asking for the same key should share one request.

A query cache gives you four things a hand-written effect does not: deduplication of concurrent requests for the same key, a stale-while-revalidate policy, automatic retries with backoff, and a single invalidation point after a mutation. Set `staleTime` to match how fast the data actually changes — 0 for a cart, 30 seconds for an order list, minutes for a product catalogue.

## Where React ends and Next.js begins

React renders. Next.js decides *where* the render happens, which is what fixes the LCP problem in the overview: if the first screen is rendered on the server, the browser paints content without waiting for your JavaScript.

```tsx tab="React" group="data" groupTitle="The same orders list in React and Next.js"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export function useOrders() {
  return useQuery({
    queryKey: ["orders"],
    queryFn: () => fetch("/api/orders").then((response) => response.json()),
    staleTime: 30_000,
  });
}

export function useCancelOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) =>
      fetch(`/api/orders/${id}/cancel`, { method: "POST" }).then((response) => {
        if (!response.ok) throw new Error("cancel failed");
        return response.json();
      }),
    // One invalidation refreshes every component using the orders key.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["orders"] }),
  });
}
```

```tsx tab="Next.js" group="data"
// app/orders/page.tsx — a server component: this fetch never reaches the browser.
import { OrderList } from "./order-list";

async function getOrders() {
  const response = await fetch(`${process.env.API_URL}/api/orders`, {
    // Explicit cache policy instead of the runtime default.
    next: { revalidate: 30, tags: ["orders"] },
  });
  if (!response.ok) throw new Error(`orders fetch failed with ${response.status}`);
  return response.json();
}

export default async function OrdersPage() {
  const orders = await getOrders();
  return <OrderList orders={orders} />;
}

// app/orders/actions.ts
"use server";
import { revalidateTag } from "next/cache";

export async function cancelOrder(id: string) {
  await fetch(`${process.env.API_URL}/api/orders/${id}/cancel`, { method: "POST" });
  // Invalidates every cached fetch tagged orders, not just this page.
  revalidateTag("orders");
}
```

The trade is explicit. The React SPA fetches after hydration: simpler, one deployment, but the first paint waits for JavaScript. The Next.js server component fetches on the server: faster first paint and no loading spinner, but you now own a caching policy, a separate API origin, and the boundary between server and client components. Data that needs `useState`, event handlers, or browser APIs must live in a `"use client"` component at the leaf, not at the page root.

## Composition patterns

- **Composition** — pass children and slots instead of adding boolean props.
- **Render props** — pass a function when the caller needs control over rendering.
- **Higher-order components** — wrap a component for cross-cutting behavior; less common with hooks.
- **Compound components** — share implicit state through context for a cohesive UI primitive.

Prefer composition over inheritance. Keep context values stable and narrow.

A boolean wall is the signal to switch to composition: `<Modal hasHeader hasFooter isFullscreen hideClose />` becomes `<Modal><Modal.Header /><Modal.Body /><Modal.Footer /></Modal>`. For context, memoize the value and split contexts by update frequency, because every consumer re-renders when the value identity changes.

## Routing, forms, and protected routes

```tsx title="routes/protected-route.tsx"
export function ProtectedRoute({ role, children }: { role: string; children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.roles.includes(role)) return <Navigate to="/forbidden" replace />;

  return <>{children}</>;
}
```

```tsx tab="React Router" group="routes" groupTitle="Protected routes in React Router and Next.js"
import { Navigate, Route, Routes } from "react-router-dom";

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/orders"
        element={
          <ProtectedRoute role="customer">
            <OrdersPage />
          </ProtectedRoute>
        }
      />
      <Route path="/admin/*" element={<ProtectedRoute role="admin"><AdminApp /></ProtectedRoute>} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
```

```tsx tab="Next.js" group="routes"
// middleware.ts — runs before the page renders, on every matched request.
import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const session = request.cookies.get("session");

  if (!session) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = { matcher: ["/orders/:path*", "/admin/:path*"] };
```

Both examples are UX, not security. The React Router guard prevents a flash of the wrong screen; the Next.js middleware prevents rendering a protected page. Neither replaces the server check on `GET /api/orders`, because a client can call the API directly.

For forms, use controlled inputs or a form library. Validate on the client for UX and on the server for correctness. Show field-level errors and disable submit while pending.

| Form concern | Client | Server |
| --- | --- | --- |
| Shape and required fields | Immediate inline feedback | Authoritative validation with a schema |
| Business rules, prices, stock | Never | Inside the transaction |
| Duplicate submission | Disable the button | Idempotency key |
| Server-side field errors | Map back onto inputs | Return per-field `details` |
| Accessibility | `aria-describedby` on errors, focus first invalid field | Nothing to do |

## Performance, accessibility, and SEO

Prefix performance work with a measurement, because most "optimizations" are guesses. Two changes fixed the listing page in the overview: keys and memoization for the filter interaction, and server rendering for the first paint.

```tsx tab="Before" group="perf" groupTitle="The same list before and after a profiling pass"
export function FilterList({
  rows,
  onSelect,
}: {
  rows: Row[];
  onSelect: (id: string) => void;
}) {
  return (
    <ul>
      {rows.map((row, index) => (
        // Index key: React reuses the DOM node and the data moves underneath it.
        // After a filter change, row state and the focused input land on the wrong record.
        <Row key={index} row={row} onSelect={onSelect} />
      ))}
    </ul>
  );
}
```

```tsx tab="After" group="perf"
const Row = memo(function Row({
  row,
  onSelect,
}: {
  row: Row;
  onSelect: (id: string) => void;
}) {
  return (
    <li>
      <button type="button" onClick={() => onSelect(row.id)}>{row.title}</button>
    </li>
  );
});

export function FilterList({
  rows,
  onSelect,
}: {
  rows: Row[];
  onSelect: (id: string) => void;
}) {
  // A stable callback keeps memo effective; a new function every render defeats it.
  const handleSelect = useCallback((id: string) => onSelect(id), [onSelect]);

  return (
    <ul>
      {rows.map((row) => (
        // Identity key: the node follows the record, so state stays attached to data.
        <Row key={row.id} row={row} onSelect={handleSelect} />
      ))}
    </ul>
  );
}
```

- Split routes and heavy widgets; measure before memoizing.
- Virtualize long lists.
- Use stable keys, not array indexes, for reorderable lists.
- Prefer CSS modules, Tailwind, or a design system over ad-hoc inline styles.
- Keep images sized and fonts optimized.

Concrete budgets keep this honest, checked in CI rather than argued about in review:

| Budget | Target | Where it is measured |
| --- | --- | --- |
| LCP | 2.5 seconds or less at p75 on mobile | Real user monitoring, field data |
| INP | 200 milliseconds or less at p75 | Field data from interaction events |
| CLS | 0.1 or less | Field data, layout shift events |
| TTFB | 0.8 seconds or less | Server and CDN logs |
| Route JavaScript | Under 170 KB gzipped for the entry route | Bundle analyzer in CI |
| Images | Correctly sized, modern format, explicit dimensions | Audits and CLS |

Accessibility is a production requirement, not a polish item: every input has a label, async status changes announce through an `aria-live` region, focus moves to the new heading on client-side navigation, and the whole checkout flow is completable by keyboard. A custom `<div onClick>` is not a button — no key handling, no role, no focus.

SEO depends on rendering. A client-rendered catalogue is invisible to crawlers that do not execute JavaScript, and it produces no per-product metadata. Server rendering or static generation fixes both, but only if the page also has real `<title>`, canonical URLs, and structured data.

## TypeScript and testing

- Type props and API responses at the boundary; parse untrusted JSON with a schema validator.
- Use generics for reusable components and hooks.
- Test behavior with Testing Library; mock the network with MSW.
- Add Playwright for critical flows.

Type the API response as `unknown` first and narrow it with a schema. A `fetch().json() as Order[]` cast is a runtime crash waiting for the first backend rename. For tests, assert what the user sees and does — `findByRole("button", { name: /cancel/i })` — rather than internal state, so refactors do not rewrite the suite.

## Production notes

- **Error boundaries per region.** A checkout summary failing must not blank the whole page. Class components or a framework error file catch render errors; they do not catch async errors, so also handle query and mutation errors explicitly.
- **Hydration mismatches.** Server and client must produce the same markup for the first render. `Date.now()`, `Math.random()`, `window` checks, and locale formatting in render are the usual causes; move them into an effect or pass the value down from the server.
- **Cache headers before the query cache.** A CDN or browser cache in front of the API is cheaper than a client cache, but a mismatched `Cache-Control` on user data is a privacy incident. Keep `private, no-store` on anything authenticated.
- **Bundle budgets in CI.** Fail the build when the entry route exceeds the budget; a regression discovered in a review comment is a regression that ships.
- **Real user monitoring, not just lab data.** Lighthouse on a fast laptop does not see the mid-tier Android that marketing pays for.
- **Feature flags for the risky render paths.** A new server-rendered section can be dark-launched and reverted without a deploy.

## Bottlenecks

- **Render storms.** One state update re-rendering a large subtree. Signal: INP above 200 milliseconds, React DevTools showing hundreds of components per keystroke.
- **Unstable props and callbacks.** `memo` does nothing because a parent creates a new object or function every render.
- **Large lists without virtualization.** Signal: DOM node count in the thousands, scroll jank, memory growth.
- **Client bundle size.** Signal: route JavaScript over budget, main-thread long tasks during load, LCP dominated by script evaluation.
- **Request waterfalls.** A parent fetch followed by child fetches. Signal: TTFB fine, content late; the Network panel shows sequential requests.
- **Hydration cost.** Signal: content visible but unresponsive for a second — LCP looks acceptable while INP fails.
- **Over-fetching.** One request per row. Signal: request count scaling with list size.
- **Unbounded query cache.** No `gcTime` policy and no pagination, so a long session accumulates every page in memory.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Local state | Simple and isolated | Prop drilling when overused |
| Context | Built in | Re-renders consumers |
| Query library | Correct server cache | New mental model |
| Redux Toolkit | Predictable global state | Boilerplate |
| Client validation | Fast feedback | Not a security boundary |
| Memoization | Avoids wasted renders | Complexity and stale deps |
| React SPA | Simple deployment, one origin | Slow first paint, weaker SEO |
| Next.js server components | Fast first paint, less JavaScript | Server and client boundary, cache policy |
| Client-side rendering everything | No server to operate for the UI | Field LCP and SEO suffer |
| Virtualized list | Constant DOM cost | More code, trickier accessibility |

## Common mistakes

- Using `useEffect` to derive state that could be computed during render.
- Fetching in effects without cancellation or caching.
- Using array indexes as keys for dynamic lists.
- Trusting client-side authorization.
- Memoizing everything without profiling.
- Creating a new object or callback prop on every render and expecting `memo` to help.
- Copying props into state and then wondering why the UI is stale.
- Reading `window` or `localStorage` during render and causing a hydration mismatch.
- Passing a whole query cache provider per route, so every route refetches from scratch.
- Storing server data in `useState` and adding a second, competing source of truth.
- Shipping a `<div onClick>` as an interactive control with no role or keyboard handling.

## Metrics to watch

- LCP, INP, and CLS at p75 from real user monitoring, split by device class and route.
- TTFB at the CDN and at the origin.
- Route JavaScript and total bundle size per release, against the CI budget.
- Long tasks and total blocking time during initial load.
- Query cache hit rate, refetch frequency, and mutation error rate.
- Client error rate and hydration-mismatch warnings per release.
- API request count per session, to catch N+1 style fetching.
- Interaction counts that exceed the INP budget, by component region.

## Key takeaways

- Props down, events up; lift state only when shared.
- Effects synchronize with external systems, not with derived data.
- Server data belongs in a query cache, or on the server with Next.js server components.
- Client-side auth is UX; server-side authorization is security.
- Keys decide identity, and identity decides where state lives.
- Measure LCP, INP, and CLS in the field before optimizing anything.

## Next

Read [Git workflow](/topics/git-workflow) to ship these changes safely, then [Core Web Vitals](/topics/core-web-vitals) for the field metrics behind the budgets above.
