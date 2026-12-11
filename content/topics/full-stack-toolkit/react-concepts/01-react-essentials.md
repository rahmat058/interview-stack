---
title: React essentials for full-stack developers
summary: Components, props, state, hooks, composition, state management, routing, forms, data fetching, performance, TypeScript, testing, and protected routes.
difficulty: intermediate
catalogTracks: [full-stack-toolkit, frontend-engineering]
tags: [react, hooks, components, routing, forms, tanstack-query, typescript]
objectives:
  - Build components with clear props and state boundaries
  - Use hooks without stale closures or unnecessary effects
  - Fetch server data with a query library
  - Implement routing, forms, and role-based UI
---

## Overview

React is a rendering library with a small API and a large set of conventions. The interview signal is in component boundaries, state ownership, effect discipline, and how you fetch and mutate server data.

## Data flow

```mermaid title="React data flow"
flowchart TD
  Parent[Parent component] -->|props| Child[Child component]
  Child -->|callback| Parent
  State[Local state] --> Child
  Server[Server query cache] --> Child
  Router[URL and route params] --> Child
```

Data flows down through props; events flow up through callbacks. Lift state only as high as needed.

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

Keep components presentational unless they own a concern. Derive values during render instead of storing them in state.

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

## Server data with TanStack Query

```tsx title="features/orders/use-orders.ts"
export function useOrders() {
  return useQuery({
    queryKey: ["orders"],
    queryFn: () => fetch("/api/orders").then((response) => response.json()),
  });
}
```

Do not keep server data in `useState` and `useEffect` if a query library can cache, deduplicate, and refetch it. Server state has different rules from UI state.

## Composition patterns

- **Composition** — pass children and slots instead of adding boolean props.
- **Render props** — pass a function when the caller needs control over rendering.
- **Higher-order components** — wrap a component for cross-cutting behavior; less common with hooks.
- **Compound components** — share implicit state through context for a cohesive UI primitive.

Prefer composition over inheritance. Keep context values stable and narrow.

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

For forms, use controlled inputs or a form library. Validate on the client for UX and on the server for correctness. Show field-level errors and disable submit while pending.

## Performance and styling

- Split routes and heavy widgets; measure before memoizing.
- Virtualize long lists.
- Use stable keys, not array indexes, for reorderable lists.
- Prefer CSS modules, Tailwind, or a design system over ad-hoc inline styles.
- Keep images sized and fonts optimized.

## TypeScript and testing

- Type props and API responses at the boundary; parse untrusted JSON with a schema validator.
- Use generics for reusable components and hooks.
- Test behavior with Testing Library; mock the network with MSW.
- Add Playwright for critical flows.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Local state | Simple and isolated | Prop drilling when overused |
| Context | Built in | Re-renders consumers |
| Query library | Correct server cache | New mental model |
| Redux Toolkit | Predictable global state | Boilerplate |
| Client validation | Fast feedback | Not a security boundary |
| Memoization | Avoids wasted renders | Complexity and stale deps |

## Common mistakes

- Using `useEffect` to derive state that could be computed during render.
- Fetching in effects without cancellation or caching.
- Using array indexes as keys for dynamic lists.
- Trusting client-side authorization.
- Memoizing everything without profiling.

## Key takeaways

- Props down, events up; lift state only when shared.
- Effects synchronize with external systems, not with derived data.
- Server data belongs in a query cache.
- Client-side auth is UX; server-side authorization is security.

## Next

Read [Git workflow](/topics/git-workflow) to ship these changes safely.
