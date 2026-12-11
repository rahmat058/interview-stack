---
title: Client state, server state, and choosing a store
summary: Local versus global state, Context, Redux Toolkit, Zustand, TanStack Query, normalized and derived state, optimistic updates, and cache invalidation.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, state-management, redux, zustand, tanstack-query, context]
objectives:
  - Separate client state from server state
  - Pick Context, Redux Toolkit, Zustand, or TanStack Query with a reason
  - Normalize collections and derive values instead of duplicating them
  - Implement optimistic updates and cache invalidation safely
---

## Overview

Most "state management" problems are actually **server-state** problems. The server owns the data; the client keeps a cache of it. Mixing that cache with UI state in one global store creates stale data, duplicated normalization logic, and cache-invalidation bugs.

The useful split is:

| State type | Examples | Typical owner |
| --- | --- | --- |
| Server state | users, orders, products | TanStack Query / SWR / framework loader |
| Client global | theme, sidebar, selected workspace | Zustand / Redux Toolkit / Context |
| Client local | input value, open menu | `useState` |
| URL state | filters, pagination, tab | Router search params |
| Form state | field values, validation | React Hook Form / local state |

```mermaid title="State ownership"
flowchart TD
  Server[Server state cache] --> UI[UI components]
  Global[Global client state] --> UI
  Local[Local component state] --> UI
  URL[URL search params] --> UI
  Form[Form state] --> UI
```

## Server state with TanStack Query

```tsx title="app/products/use-products.ts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export function useProducts() {
  return useQuery({
    queryKey: ["products"],
    queryFn: () => fetch("/api/products").then((response) => response.json()),
    staleTime: 30_000,
  });
}

export function useCreateProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: NewProduct) =>
      fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }).then((response) => response.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });
}
```

TanStack Query gives you caching, deduplication, background refetching, retries, and mutations. Do not copy its data into a Redux store; that creates two sources of truth.

## Global client state

Use Context for low-frequency values (theme, locale, auth user) and a store for frequently updated, widely read values.

```ts title="store/workspace.ts"
import { create } from "zustand";

interface WorkspaceState {
  activeWorkspaceId: string | null;
  setActiveWorkspace: (id: string) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  activeWorkspaceId: null,
  setActiveWorkspace: (id) => set({ activeWorkspaceId: id }),
}));
```

Redux Toolkit is a good fit when you need time-travel debugging, strict action logs, or a large team with established conventions. Zustand is lighter and works well for focused slices. Context is not a performance tool: every consumer re-renders when the provider value changes.

## Normalized and derived state

Normalize collections by id so an update touches one record:

```ts
type Normalized<T> = { byId: Record<string, T>; allIds: string[] };
```

Keep derived values derived. Do not store `totalPrice` next to `items`; compute it with a selector. Duplicated derived state drifts.

```ts title="store/cart-selectors.ts"
export const selectCartTotal = (state: CartState) =>
  state.allIds.reduce((total, id) => {
    const item = state.byId[id];
    return total + item.priceMinor * item.quantity;
  }, 0);
```

## Optimistic updates and cache invalidation

Optimistic updates make the UI feel instant. Always keep a rollback path:

```tsx title="app/todos/use-toggle.ts"
const mutation = useMutation({
  mutationFn: (todo: Todo) =>
    fetch(`/api/todos/${todo.id}`, {
      method: "PATCH",
      body: JSON.stringify({ done: !todo.done }),
    }),
  onMutate: async (todo) => {
    await queryClient.cancelQueries({ queryKey: ["todos"] });
    const previous = queryClient.getQueryData<Todo[]>(["todos"]);
    queryClient.setQueryData<Todo[]>(["todos"], (current = []) =>
      current.map((item) => (item.id === todo.id ? { ...item, done: !item.done } : item))
    );
    return { previous };
  },
  onError: (_error, _todo, context) => {
    queryClient.setQueryData(["todos"], context?.previous);
  },
  onSettled: () => {
    queryClient.invalidateQueries({ queryKey: ["todos"] });
  },
});
```

Invalidation should be specific. Invalidating everything after every mutation hides bugs and creates request storms.

## Forms, URL state, and advanced patterns

- Keep form state close to the form; use a form library for validation and field arrays.
- Put filters, search, sort, and pagination in the URL so the view is shareable and refresh-safe.
- Use a state machine for multi-step or mutually exclusive flows.
- Use selectors to subscribe to the smallest slice possible.
- Persist only what you must; version the persisted shape.
- Sync across tabs with the `storage` event or a BroadcastChannel.
- Signals are a fine-grained reactivity model; use them when your framework supports them, not as a default.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Context | Built in, simple | Re-renders all consumers |
| Redux Toolkit | Predictable, tooling | Boilerplate and ceremony |
| Zustand | Small and flexible | Fewer enforced conventions |
| TanStack Query | Correct server-state cache | Another dependency |
| URL state | Shareable and refresh-safe | Parsing and validation work |
| State machines | Explicit transitions | More upfront modeling |

## Common mistakes

- Storing server data in Redux and forgetting to invalidate it.
- Using Context for high-frequency state.
- Duplicating derived values instead of selecting them.
- Optimistic updates without rollback.
- Persisting tokens or sensitive data in `localStorage`.

## Key takeaways

- Separate server cache from client UI state.
- Use TanStack Query or a framework loader for server state.
- Normalize collections and derive totals with selectors.
- Make optimistic updates reversible and invalidate narrowly.

## Next

Read [Frontend networking](/topics/http-caching-and-pagination) to connect state to request caching and pagination.
