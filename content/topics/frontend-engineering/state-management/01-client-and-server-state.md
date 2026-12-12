---
title: Client state, server state, and choosing a store
summary: Local versus global state, Context, Redux Toolkit, Zustand, TanStack Query, Next.js server components and server actions, normalized and derived state, optimistic updates with rollback, cache invalidation, persistence, and cross-tab sync.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, state-management, redux, zustand, tanstack-query, context, nextjs, cache-invalidation]
objectives:
  - Separate client state from server state and assign an owner to each kind
  - Pick Context, Redux Toolkit, Zustand, TanStack Query, or a framework loader with a reason
  - Normalize collections and derive values instead of duplicating them
  - Implement optimistic updates and cache invalidation with a safe rollback path
  - Avoid the SSR, persistence, and cross-tab bugs that follow state into production
---

## Overview

Most "state management" problems are actually **server-state** problems. The server owns the data; the client keeps a cache of it. Mixing that cache with UI state in one global store creates stale data, duplicated normalization logic, and cache-invalidation bugs.

The production scenario in this lesson is a B2B analytics product at `pulse.example.com`: 40,000 monthly active users, an average of 6 workspaces per user, dashboards with up to 1,800 rows, and a settings panel where users rename projects. The app runs a React SPA shell around TanStack Query, with a Next.js marketing and onboarding surface, and a Zustand store for the workspace switcher.

Three bugs pushed the team to rewrite its state layer:

- A project rename showed the old name in the sidebar for minutes, because the name lived in a Redux slice that was never invalidated after the mutation.
- Typing in the dashboard filter box re-rendered all 1,800 rows, because the filter string lived in a Context provider wrapped around the table.
- Two tabs open on the same account disagreed about the selected workspace, and only a hard refresh reconciled them.

The rewrite was not "pick a better library". It was assigning an owner to every kind of state and making the invalidation graph explicit.

## What state management solves — and what it does not solve

| A state layer does | Why it matters |
| --- | --- |
| Names one owner per piece of data | Removes the "two sources of truth" class of bugs |
| Caches remote data with freshness rules | Fewer requests, faster navigation, predictable refetches |
| Deduplicates identical concurrent reads | One request per key per window instead of one per component |
| Propagates updates to the smallest set of subscribers | Keeps render work proportional to the change |
| Normalizes collections by id | An update touches one record, not every copy of it |
| Holds a rollback path for optimistic writes | UI stays instant without lying permanently |
| Makes UI state shareable through the URL | Back button, refresh, and copy-paste keep working |
| Survives reloads where it must | Drafts, filters, and preferences persist |

| A state layer does not solve | Use instead |
| --- | --- |
| A slow or inconsistent API | Contract design, pagination, and server-side caching |
| Conflicts between concurrent editors | A server-side version check or merge policy |
| Authorization decisions | Server checks; client state is not a security boundary |
| Cache invalidation semantics invented on the client | Tags, versions, or ETags from the server |
| Bundle size | Code splitting; a store is not free |
| Re-render cost for a genuinely huge table | Virtualization and memoized rows |
| Cross-tab consistency by accident | `storage` events or a `BroadcastChannel` |
| Offline durability | IndexedDB plus a replay queue (see the browser storage lesson) |

> [!INFO]
> A global store is a cache with no expiry. Every field you put in it is a field you are now responsible for invalidating by hand. TanStack Query, SWR, and framework loaders exist because that responsibility is the actual source of bugs — not the reducer plumbing.

## How it works

The useful split is by **owner of truth**, not by scope:

| State type | Examples | Typical owner |
| --- | --- | --- |
| Server state | users, orders, products | TanStack Query / SWR / framework loader |
| Client global | theme, sidebar, selected workspace | Zustand / Redux Toolkit / Context |
| Client local | input value, open menu | `useState` |
| URL state | filters, pagination, tab | Router search params |
| Form state | field values, validation | React Hook Form / local state |

```mermaid title="One dashboard screen and the five owners behind it"
flowchart TD
  API[REST or GraphQL API] --> Cache[Query cache keyed by route and filters]
  Cache --> Rows[Table rows and totals]
  URL[URL search params] --> Query[Query key]
  Query --> Cache
  Store[Workspace store] --> Header[Header and switcher]
  Store --> Query
  Local[Local component state] --> Inputs[Filter input and open menus]
  Form[Form state] --> Settings[Settings form]
  Rows --> Table[Virtualized table]
```

The mechanism behind the cache is a keyed map with three timers per entry: freshness (`staleTime`), garbage collection (an entry with no subscribers is dropped after the GC window), and retry state. A read either hits a fresh entry, returns a stale entry and triggers a background refetch, or suspends until the first response. Every mutation is a separate concern that must say what it invalidates.

```mermaid title="Optimistic mutation and rollback"
sequenceDiagram
  participant U as User
  participant C as Query cache
  participant S as API
  U->>C: Toggle todo done
  C->>C: Snapshot previous list
  C->>U: Render optimistic state
  C->>S: PATCH /api/todos/42
  alt request succeeds
    S-->>C: 200 with server row
    C->>C: Invalidate todos so the list refetches
  else request fails
    S-->>C: 422 or network error
    C->>C: Restore snapshot
    C->>U: Render previous state with an error
  end
```

Three properties make this safe: the snapshot is taken *before* the optimistic write, the invalidation targets a specific key, and the settled callback always runs — including on error, so the UI never stays in a half-applied state.

## Choosing the tool

| Need | Reach for | Avoid when |
| --- | --- | --- |
| Data from an API | TanStack Query, SWR, framework loader | The value is purely local |
| Low-frequency config (theme, locale, auth user) | Context | The value changes on every keystroke |
| Frequently updated, widely read value | Zustand, Redux Toolkit | A single subtree needs it |
| Strict action log and time travel | Redux Toolkit | The team is small and the state is simple |
| Shareable view state | URL search params | The value is a secret or large |
| Multi-step wizard | State machine or a reducer | Transitions are trivially linear |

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

```tsx tab="React + TanStack Query" group="server-state" groupTitle="The same read on the client and on the server"
import { useQuery } from "@tanstack/react-query";

export function ProjectTitle({ projectId }: { projectId: string }) {
  const { data, isPending, error } = useQuery({
    queryKey: ["project", projectId],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/projects/${projectId}`, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json() as Promise<Project>;
    },
    staleTime: 60_000,
  });

  if (isPending) return <h1 aria-busy="true">Loading project…</h1>;
  if (error) return <p role="alert">Could not load the project.</p>;
  return <h1>{data.name}</h1>;
}
```

```tsx tab="Next.js server component" group="server-state"
import { notFound } from "next/navigation";

// No client cache, no loading state, no fetch on mount: the HTML already
// contains the title, so the crawler and the first paint both see it.
export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const project = await getProject(id); // cached and tagged on the server
  if (!project) notFound();

  return (
    <main>
      <h1>{project.name}</h1>
      <ProjectSettings project={project} />
    </main>
  );
}
```

```tsx tab="React hydration" group="server-state"
"use client";

import { useState } from "react";
import { HydrationBoundary, QueryClient, QueryClientProvider, dehydrate } from "@tanstack/react-query";

// A client provider that receives server-fetched data: the cache is warm on
// the first render, so there is no loading flash and no duplicate request.
export function QueryProvider({
  children,
  state,
}: {
  children: React.ReactNode;
  state: ReturnType<typeof dehydrate>;
}) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <HydrationBoundary state={state}>{children}</HydrationBoundary>
    </QueryClientProvider>
  );
}
```

The three tabs are three answers to the same question — "who owns the read?" The React SPA answer is "the client cache, keyed by project". The server component answer is "the server, per request". The hydration answer is "the server, but handed to the client cache so navigation stays instant".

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

```tsx tab="Context" group="global-store" groupTitle="The same workspace selection in three libraries"
import { createContext, useContext, useMemo, useState } from "react";

const WorkspaceContext = createContext<{
  activeWorkspaceId: string | null;
  setActiveWorkspace: (id: string) => void;
} | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [activeWorkspaceId, setActiveWorkspace] = useState<string | null>(null);

  // The value object must be memoized, or every render of the provider
  // re-renders every consumer in the tree.
  const value = useMemo(() => ({ activeWorkspaceId, setActiveWorkspace }), [activeWorkspaceId]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return context;
}
```

```tsx tab="Zustand" group="global-store"
import { create } from "zustand";

interface WorkspaceState {
  activeWorkspaceId: string | null;
  setActiveWorkspace: (id: string) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  activeWorkspaceId: null,
  setActiveWorkspace: (id) => set({ activeWorkspaceId: id }),
}));

// Subscribe to one field: a component that only needs the id does not
// re-render when an unrelated field in the same store changes.
export function WorkspaceBadge() {
  const activeWorkspaceId = useWorkspaceStore((state) => state.activeWorkspaceId);
  return <span>{activeWorkspaceId ?? "No workspace"}</span>;
}
```

```ts tab="Redux Toolkit" group="global-store"
import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { useDispatch, useSelector } from "react-redux";

const workspaceSlice = createSlice({
  name: "workspace",
  initialState: { activeWorkspaceId: null as string | null },
  reducers: {
    setActiveWorkspace(state, action: PayloadAction<string>) {
      state.activeWorkspaceId = action.payload;
    },
  },
});

export const { setActiveWorkspace } = workspaceSlice.actions;

export const store = configureStore({
  reducer: { workspace: workspaceSlice.reducer },
});

export function WorkspaceSwitcher() {
  const dispatch = useDispatch();
  const activeWorkspaceId = useSelector((state: RootState) => state.workspace.activeWorkspaceId);

  return (
    <button type="button" onClick={() => dispatch(setActiveWorkspace("ws_2"))}>
      {activeWorkspaceId ?? "Select workspace"}
    </button>
  );
}
```

The Context version is correct and still expensive: the provider's `value` changes whenever the id changes, so every consumer re-renders — including the 1,800-row table if it sits under the provider. Splitting context per concern (a stable setter context and a changing value context) is the standard fix, but a store solves it without the ceremony.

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

Deriving is not free: if the selector runs on every render over 10,000 items, it becomes the bottleneck. Memoize at the boundary (`useMemo`, `createSelector`, or the store's own selector), and keep the selector pure so the memoization holds.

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

```tsx tab="React + TanStack Query" group="optimistic" groupTitle="Optimistic writes on the client and in the framework"
// Rollback lives in the mutation context: one snapshot, one restore path.
const rename = useMutation({
  mutationFn: (input: { id: string; name: string }) =>
    fetch(`/api/projects/${input.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: input.name }),
    }).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json() as Promise<Project>;
    }),
  onMutate: async (input) => {
    await queryClient.cancelQueries({ queryKey: ["project", input.id] });
    const previous = queryClient.getQueryData<Project>(["project", input.id]);
    queryClient.setQueryData<Project>(["project", input.id], (current) =>
      current ? { ...current, name: input.name } : current
    );
    return { previous };
  },
  onError: (_error, input, context) => {
    queryClient.setQueryData(["project", input.id], context?.previous);
  },
  onSettled: (_data, _error, input) => {
    // Invalidate the detail and the list that renders the name.
    queryClient.invalidateQueries({ queryKey: ["project", input.id] });
    queryClient.invalidateQueries({ queryKey: ["projects"] });
  },
});
```

```tsx tab="Next.js server action" group="optimistic"
"use client";

import { useOptimistic, useTransition } from "react";
import { rename as renameAction } from "./actions";

export function RenameForm({ project }: { project: Project }) {
  const [optimisticName, setOptimisticName] = useOptimistic(project.name);
  const [pending, startTransition] = useTransition();

  return (
    <form
      action={(formData) =>
        startTransition(async () => {
          // The optimistic value is discarded automatically when the action
          // settles, so a failed rename reverts without manual bookkeeping.
          setOptimisticName(String(formData.get("name")));
          await renameAction(project.id, String(formData.get("name")));
        })
      }
    >
      <input name="name" defaultValue={optimisticName} aria-busy={pending} />
      <button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
```

```tsx tab="Next.js revalidation" group="optimistic"
"use server";

import { revalidateTag } from "next/cache";

export async function rename(id: string, name: string) {
  await db.project.update({ where: { id }, data: { name } });

  // Tag-based invalidation: every fetch tagged "projects" is re-fetched on the
  // next request, including the list and the detail view.
  revalidateTag("projects");
}
```

Two invalidation styles coexist in the same product: key-based invalidation in the client cache and tag-based invalidation on the server. Whichever you use, the rule is the same — the mutation declares what it affects, and a stale read must be traceable to a missing invalidation, not to luck.

> [!WARNING]
> Invalidating a key that is currently mounted causes a refetch for every subscriber of that key. Calling `invalidateQueries()` with no key after each mutation turns one user action into a request storm across every mounted query, and it hides genuine staleness bugs instead of surfacing them.

## Forms, URL state, and advanced patterns

- Keep form state close to the form; use a form library for validation and field arrays.
- Put filters, search, sort, and pagination in the URL so the view is shareable and refresh-safe.
- Use a state machine for multi-step or mutually exclusive flows.
- Use selectors to subscribe to the smallest slice possible.
- Persist only what you must; version the persisted shape.
- Sync across tabs with the `storage` event or a BroadcastChannel.
- Signals are a fine-grained reactivity model; use them when your framework supports them, not as a default.

```ts title="store/persisted-workspace.ts"
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

const STORAGE_VERSION = 3;

// Versioning matters: a shape change without a version leaves users with a
// store that hydrates into an object the new code cannot read.
export const usePreferences = create(
  persist(
    (set) => ({
      density: "comfortable" as "comfortable" | "compact",
      setDensity: (density: "comfortable" | "compact") => set({ density }),
    }),
    {
      name: "pulse:preferences",
      version: STORAGE_VERSION,
      storage: createJSONStorage(() => localStorage),
      migrate: (state, version) => {
        if (version < 3) return { density: "comfortable" };
        return state as { density: "comfortable" | "compact" };
      },
      partialize: (state) => ({ density: state.density }),
    }
  )
);
```

Never persist derived server data in a client store; persist preferences and drafts only.

## Production notes

- **Never persist tokens in `localStorage`.** An XSS payload reads it; the same token in an `HttpOnly` cookie is not reachable from JavaScript.
- **Hydration must be deterministic.** A store initialised from `localStorage` renders different markup on the server and the client. Read persisted state in an effect, or gate the subtree behind a mounted flag, or you get a hydration mismatch.
- **Reset per user.** On logout, clear the query cache and every store slice. A shared device that keeps the previous user's workspace list in memory is a data leak.
- **Give query keys a convention**: `[resource, id, params]`. Keys are the invalidation API, so `["project", id]` and `["projects"]` must be distinct levels, not string concatenations.
- **Bound retries.** A query that retries three times against a failing endpoint multiplies load during an outage. Retry idempotent reads only, and never retry 4xx.
- **Keep the store out of the render path for expensive values.** Compute totals in a selector with memoization, not inline in a component that renders 1,800 rows.

### Accessibility and SEO implications

- URL state is accessibility infrastructure: the back button, refresh, and a shared link all work, and screen reader users can bookmark a filtered view.
- Optimistic UI must announce the pending state. `aria-busy` on the region plus a polite live region for "Saved" prevents a silent failure for non-visual users.
- A rollback that changes content without focus management leaves keyboard users lost. Keep focus on the control that triggered the mutation.
- If the first render is a loading skeleton, the content is not in the HTML. Anything that must be indexed or read by a crawler has to come from a server render, not from a client query.

## Bottlenecks

- **Context fan-out.** One provider update re-renders every consumer; the cost scales with the subtree, not with the changed value.
- **Over-broad selectors.** `useSelector((state) => state)` re-renders on every unrelated action.
- **Invalidation storms.** A mutation that invalidates the root key refetches every mounted query at once.
- **Normalization gaps.** An update that has to map over 5,000 rows because the data is a flat array is O(n) per keystroke.
- **Persisted payload size.** A multi-megabyte `localStorage` write blocks the main thread and hurts INP.
- **Cross-tab echo.** A `storage` event writes back to the store, which writes to storage, which fires again.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Context | Built in, simple | Re-renders all consumers |
| Redux Toolkit | Predictable, tooling | Boilerplate and ceremony |
| Zustand | Small and flexible | Fewer enforced conventions |
| TanStack Query | Correct server-state cache | Another dependency |
| URL state | Shareable and refresh-safe | Parsing and validation work |
| State machines | Explicit transitions | More upfront modeling |
| Optimistic updates | Instant perceived latency | Rollback logic and conflict risk |
| Persisted client state | Survives reload | Versioning and hydration risk |
| Server components for reads | No client cache to invalidate | Less interactive by default |

## Common mistakes

- Storing server data in Redux and forgetting to invalidate it.
- Using Context for high-frequency state.
- Duplicating derived values instead of selecting them.
- Optimistic updates without rollback.
- Persisting tokens or sensitive data in `localStorage`.
- Copying query results into a store "for convenience", creating a second cache with no expiry.
- Invalidating the whole cache after every mutation to make staleness disappear.
- Forgetting to cancel in-flight queries before an optimistic write, so the server response overwrites the optimistic value with the old one.
- Hydrating persisted state during the first render and shipping a mismatch error.
- Leaving the previous user's cached data in memory after logout.

## Metrics to watch

- **Requests per session per route**, and duplicate requests for the same query key — the clearest sign of a cache that is not being used.
- **Refetch count per mutation**, to catch invalidation storms.
- **Cache hit ratio** on the query client (fresh reads versus network reads).
- **Mutation error rate and rollback rate** — a high rollback rate means optimistic updates are hiding server rejections.
- **Render count per component** for the hot list, measured with the React Profiler.
- **Persisted payload size in bytes** and the number of migrations per release.
- **Time from mutation to visible confirmation**, split into optimistic and confirmed.
- **Stale-data reports** from support, which is the only metric users actually feel.

## Key takeaways

- Separate server cache from client UI state.
- Use TanStack Query or a framework loader for server state.
- Normalize collections and derive totals with selectors.
- Make optimistic updates reversible and invalidate narrowly.
- Every persisted store needs a version and a migration path.
- A state bug is usually a missing invalidation or a wrong owner, not a missing library.

## Next

Read [Frontend networking](/topics/http-caching-and-pagination) to connect state to request caching and pagination.
