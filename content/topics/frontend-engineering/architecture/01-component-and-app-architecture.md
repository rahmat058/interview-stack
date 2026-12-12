---
title: Component architecture, design systems, and app structure
summary: Component and feature boundaries, a versioned design system, an enforced dependency graph, monorepo versus micro frontends, module federation, and feature-flag seams — with the bundle, CI, and Core Web Vitals budgets that keep the structure honest.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, architecture, design-systems, monorepo, micro-frontends, feature-flags, react, nextjs, code-splitting]
objectives:
  - Draw component and feature boundaries that survive team growth
  - Structure a feature module and expose a small public API
  - Enforce the dependency graph with lint, a dependency rule, and a bundle budget
  - Keep a design system versioned, accessible, and actually adopted
  - Choose monorepo versus polyrepo and micro frontends versus a single app
  - Set route-level bundle and Core Web Vitals budgets that reveal structural decay
---

## Overview

Frontend architecture is the set of boundaries that decide how easy it is to change one feature without breaking another. The useful boundaries are:

- **Component** — a reusable UI unit with an explicit contract.
- **Feature module** — everything one product capability needs.
- **Shared package** — UI primitives, utilities, and types used across features.
- **App shell** — routing, layout, providers, and cross-cutting concerns.

The goal is a dependency graph that flows inward: features depend on shared code, never the reverse.

The production scenario in this lesson is the storefront at `shop.example.com`: a Next.js App Router application, nine product teams, 1,900 files under one `src/components` directory, and a four-year history of "just put it in `components/`". The catalog holds 4.1 million SKUs, the product page serves about 90,000 page views per hour at peak, and 62% of sessions arrive on mobile over 4G. Before the refactor the initial JavaScript for a product page was 780 KB gzipped, p75 LCP on mobile was 3.4 s, and CI took 41 minutes on every pull request because nothing was scoped.

The incident that forced the change was small and typical. A designer changed the default variant in the shared `Button` from `primary` to `secondary`. One line, one reviewer, approved in eleven minutes. Because 38 routes imported that file directly, every primary action on the site changed color at once — and the new secondary text on white measured 3.1:1 against WCAG AA's 4.5:1 requirement. Nobody noticed from the diff; a customer noticed from the checkout page. There was no boundary between "a design decision about checkout" and "a shared primitive", so one approval carried the blast radius of the whole application.

After the refactor: feature folders with public entry points, a versioned `@shop/ui` package for primitives, an enforced one-way import graph, per-route JavaScript budgets, and affected-only CI. CI dropped to 11 minutes, product-page JavaScript to 168 KB gzipped, p75 LCP to 2.4 s, and boundary violations to zero because a deep cross-feature import now fails the build instead of surviving review.

## What component architecture does — and what it does not do

Architecture decides **who is allowed to depend on whom** and **where a change is allowed to stop**. It changes very little about the cost of the code inside a boundary.

| Component architecture does | Why it matters |
| --- | --- |
| Defines a component contract — props, events, slots, and what not to touch | A primitive can change without auditing 38 call sites |
| Groups code by product capability instead of file type | A reviewer sees the whole change for one feature in one diff |
| Exposes one public entry point per feature | Cross-feature coupling becomes explicit and countable |
| Enforces a one-way dependency graph in lint and CI | Violations fail the build rather than eroding the design |
| Makes route entries the code-splitting seams | The bundler can drop code for routes the user never visits |
| Gives cross-cutting concerns a single home in the app shell | Providers, routing, and error boundaries stop being copied per page |
| Separates tokens from primitives from patterns | Visual decisions are reviewed once, in one repository |
| Decouples deploy from release through flags | A risky feature can ship dark and be switched on separately |
| Assigns owners per feature | Reviews land with the people who know the failure modes |

| Component architecture does not do by itself | Use instead |
| --- | --- |
| Make a slow route fast | Bundle splitting, image and font work, and the rendering mode for that route |
| Fix an accessibility defect in a primitive | A primitive that owns its focus, labels, and contrast, tested with axe |
| Replace server-state design | Query caching, invalidation, and the rendering strategy lesson |
| Guarantee visual consistency | Tokens plus central review plus visual regression tests |
| Provide type safety across package boundaries | Published `.d.ts` files and a real build, not source-path aliases |
| Give independent deployability | Contract tests, versioning, and a shared runtime contract |
| Prevent bundle duplication in module federation | A shared dependency policy and a single React singleton |
| Share state across micro frontends | A deliberate contract — URL, events, or a shared store — not hope |
| Keep feature flags from becoming permanent | An owner and an expiry date on every flag |
| Prove the structure is right | Measurements: bundle size, CI time, LCP, and violation counts |

> [!INFO]
> A folder is not a boundary. A boundary exists only when three graphs agree: the **import graph** the bundler follows, the **runtime graph** of React components and providers, and the **ownership graph** in `CODEOWNERS`. A `features/` directory with deep imports between siblings is the same monolith with more folders — and a slower `git blame`.

## How it works

A bundler starts at an entry point — `src/main.tsx` for a Vite SPA, `app/**/page.tsx` for the Next.js App Router — and follows static `import` statements to build a module graph. Every node it reaches ships to the browser unless it can prove the node is unused. Two consequences follow directly:

1. **The import graph is the bundle.** A barrel file that re-exports forty modules forces the bundler to parse all forty at dev-server start, and makes the client bundle reachable from anything that imports one symbol. Deep imports are not a style preference; they are how much JavaScript ships.
2. **Unenforced boundaries decay silently.** Nothing in a folder name stops a new developer from importing `features/checkout/selectors/price` from the catalog page. Only a lint rule or a dependency check does.

In the Next.js App Router the route segment is a stronger boundary than a folder: each `page.tsx` is an entry point, `"use client"` marks the edge of the client bundle, and server components never cross the wire. That makes the boundary real in the import graph and in the bundle at the same time. The `server-only` package turns an accidental client import of a server module into a build error instead of a bundle leak.

The React tree is the runtime graph, and it has its own rule: a provider placed in the app shell is available everywhere, so a feature that adds a provider in the shell changes global behavior. Keep providers per route where possible, and treat a new global provider as an architectural change.

```mermaid title="Allowed dependency direction"
flowchart LR
  Features[Feature modules] --> Shared[Shared UI and utilities]
  App[App shell] --> Features
  App --> Shared
  Features -.->|forbidden| Features2[Other features]
```

```mermaid title="Anatomy of one feature module"
flowchart TD
  Route[Route entry] --> PublicApi[Feature public index]
  PublicApi --> Components[Feature components]
  PublicApi --> Hooks[Feature hooks]
  PublicApi --> Client[Feature API client]
  Components --> Primitives[Shared UI primitives]
  Hooks --> Lib[Shared lib]
  Client --> Contracts[Shared contracts]
  PublicApi -.->|publishes| Event[Shared domain event]
  Event -.->|consumed by| OtherFeature[Another feature]
```

The second diagram also shows the escape hatch. Two features sometimes genuinely need to talk. They do it through a **shared contract** — an event name, a typed payload, a URL parameter — that lives in `shared/`, not by importing each other's internals. When the contract is versioned, the compiler tells you who breaks.

## Feature-based structure

```text title="src structure"
src/
  app/
    router.tsx
    providers.tsx
    layout.tsx
  features/
    checkout/
      components/
      hooks/
      api.ts
      checkout.routes.tsx
      index.ts          # the only public door
    catalog/
      components/
      hooks/
      api.ts
      catalog.routes.tsx
      index.ts
  shared/
    ui/            # buttons, inputs, badges
    lib/           # dates, money, fetch
    config/        # env, feature flags
    contracts/     # cross-feature events and types
  styles/
```

Rules:

- A feature imports from `shared/`, never from another feature's internals.
- Cross-feature communication goes through shared contracts, events, or URL state.
- Every feature exposes a small public API through `index.ts`.
- Route registration lives with the feature, not in a giant global router file.
- A feature owns its tests, its fixtures, and its API client; nothing is shared because it was convenient.

The same boundary expressed in both frameworks. The React tab publishes a page component through the feature index; the Next.js tab shows the route segment consuming only that public door.

```tsx tab="React" group="feature-module" groupTitle="The same feature boundary in React and Next.js"
// src/features/checkout/index.ts
// Public API of the checkout feature. Everything not listed here is private,
// and a lint rule fails the build for deep imports.
export { CheckoutPage } from "./components/checkout-page";
export { useCheckoutTotals } from "./hooks/use-checkout-totals";
export type { CheckoutSummary, CheckoutStep } from "./types";

// src/app/router.tsx — the shell composes features, it does not know their insides.
import { CheckoutPage } from "@/features/checkout";

export const routes = [{ path: "/checkout", element: <CheckoutPage /> }];
```

```tsx tab="Next.js" group="feature-module"
// app/checkout/page.tsx
// In the App Router the route segment is a dependency boundary, a bundle
// boundary, and a data boundary at once. It imports the public door only.
import type { Metadata } from "next";
import { CheckoutPage } from "@/features/checkout";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false }, // Authenticated flow: keep it out of the index.
};

export default function Page() {
  return <CheckoutPage />;
}
```

## Lazy boundaries and code splitting

A feature boundary is also where you decide what the user downloads first. The rule is to split at **route** level by default and at **interaction** level for heavy widgets — a rich text editor, a chart, a map, a payment iframe wrapper — not to split every component into its own chunk.

```tsx tab="React" group="splitting" groupTitle="Lazy boundaries in React and Next.js"
import { lazy, Suspense } from "react";

// Each lazy import becomes its own chunk. The entry bundle stays small and
// the fallback renders while the chunk downloads.
const ReviewsPanel = lazy(() => import("@/features/reviews/reviews-panel"));

export function ProductPage({ id }: { id: string }) {
  return (
    <main>
      <h1>Product {id}</h1>
      <Suspense fallback={<p>Loading reviews</p>}>
        <ReviewsPanel productId={id} />
      </Suspense>
    </main>
  );
}
```

```tsx tab="Next.js" group="splitting"
import dynamic from "next/dynamic";

// next/dynamic is the same idea with control over server rendering.
// ssr false is only safe when the component renders nothing useful on the server
// and has no SEO or accessibility value in its first paint.
const MiniCart = dynamic(() => import("@/features/cart/mini-cart"), {
  ssr: false,
  loading: () => <span>Loading cart</span>,
});

export default function Header() {
  return (
    <header>
      <MiniCart />
    </header>
  );
}
```

Two costs are easy to miss. First, a lazy boundary adds a network round trip at interaction time, which shows up as a slow INP for the first user who clicks it — prefetch on hover or on viewport entry when the widget is likely to be used. Second, over-splitting creates a chunk waterfall: the entry loads, then discovers a chunk, which discovers another. Measure both against the same budget; a route that ships 40 tiny chunks is usually worse than one that ships 6.

## Component design and design systems

A design system is a versioned set of tokens, primitives, and patterns. Tokens (color, spacing, typography, radius) feed primitives (`Button`, `Input`, `Dialog`). Features compose primitives; they do not fork them.

Atomic design is one vocabulary: atoms → molecules → organisms → templates → pages. The names matter less than the rule that shared primitives are owned centrally and changes are reviewed.

```tsx title="shared/ui/button.tsx"
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
};

export function Button({ variant = "primary", className, ...props }: ButtonProps) {
  // A primitive owns the contract: a default type so it can never submit a form
  // by accident, a variant driven by a token, and a visible focus ring that the
  // caller cannot remove.
  return (
    <button
      type="button"
      data-variant={variant}
      className={className ? `ui-button ${className}` : "ui-button"}
      {...props}
    />
  );
}
```

A primitive is where accessibility becomes free. The `Button` owns its focus ring, its disabled semantics, and its contrast via tokens, so 38 call sites inherit the fix when the secondary variant is corrected. The same is true of `Dialog` (focus trap and restore), `Input` (label and `aria-describedby` wiring), and `Tabs` (roving tabindex). If primitives do not own these, every feature re-solves them slightly differently and the accessible version becomes the exception.

Version and review the system like a library: semantic versions, a changelog, a preview deploy, visual regression snapshots per primitive, and an axe run per primitive. A primitive change that alters contrast or focus is a breaking change, not a patch — that is exactly the review the Friday incident was missing.

## Feature flags and config-driven UI

```ts title="shared/config/flags.ts"
export const flags = {
  newCheckout: process.env.NEXT_PUBLIC_NEW_CHECKOUT === "true",
} as const;

export function guardFlag(enabled: boolean, fallback: React.ReactNode) {
  return enabled ? null : fallback;
}
```

Feature flags decouple deploy from release. Keep them scoped to a feature, give them an owner, and remove them after the rollout. Config-driven UI (schema-driven forms and dashboards) is powerful but can become an untyped mini-language; validate the schema.

Two rules keep flags from turning into a second architecture. A flag is read at exactly one place — the feature's public entry or its route — so a rollout can be reasoned about without grepping the tree. And a flag never gates authorization or data access: the server does not ship or withhold sensitive data based on a value the browser could flip.

> [!WARNING]
> `NEXT_PUBLIC_*` and `VITE_*` variables are inlined into the JavaScript bundle at build time. The flag above cannot be flipped without a redeploy, and its value is public: never put a secret or a tenant-specific rule in it. A flag that must change without a deploy has to be evaluated on the server or at the edge, which is a different mechanism with a different failure mode — the page renders before the flag is known.

## Enforcing the graph in CI

Documentation does not enforce anything. Three guardrails do, and each one catches a different failure.

```js tab="ESLint" group="guardrails" groupTitle="Three guardrails that make the folder layout real"
// eslint.config.js (flat config). One pattern blocks every deep feature import,
// so the only legal cross-feature edge is a feature's public index.
export default [
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/features/*/*"],
              message:
                "Import a feature through its index.ts, or move the shared code to shared/.",
            },
            {
              group: ["../../**/features/*/*"],
              message: "Use the @/ alias and the feature public index.",
            },
          ],
        },
      ],
    },
  },
];
```

```json tab="dependency-cruiser" group="guardrails"
{
  "forbidden": [
    { "name": "no-feature-to-feature", "from": { "path": "^src/features/([^/]+)" }, "to": { "path": "^src/features/(?!\\1)" } }
  ]
}
```

```json tab="Bundle budget" group="guardrails"
[
  { "name": "storefront entry", "path": "dist/assets/index-*.js", "limit": "170 kB" },
  { "name": "design system", "path": "packages/ui/dist/index.js", "limit": "40 kB" },
  { "name": "product route", "path": "dist/assets/product-*.js", "limit": "120 kB" }
]
```

The lint rule stops the violation at the keyboard. The dependency rule catches what lint cannot see — dynamic imports, re-export chains, and cycles — and runs in CI over the whole repository. The budget is the only guardrail measured in bytes, so it is the only one that notices when a boundary technically held but a feature quietly started shipping a date library, an icon set, and a charting engine to every route.

## Monorepos and micro frontends

- **Monorepo** — one repository, multiple apps and packages. Best when teams share code and want atomic changes. Tooling: workspace manager, task runner, affected-only CI.
- **Polyrepo** — independent repositories. Best when teams and release cadences are truly independent.
- **Micro frontends** — independently deployable frontend slices composed into one product. Useful for large organizations with separate release trains; costly in shared state, routing, and bundle duplication.
- **Module federation** — one implementation that lets a host load remote modules at runtime. Version and contract discipline are mandatory.

Concretely, a monorepo pays off when a design-system change and its 40 call sites land in one pull request and one CI run. It pays off only if CI is scoped: a workspace-aware task runner builds the packages affected by the diff, and a remote cache lets an unchanged package restore its outputs instead of rebuilding. Without affected-only execution and a shared lockfile, a monorepo is a slower polyrepo with a bigger checkout.

Micro frontends pay off when the deployment boundary is the problem — different teams, different release approvals, different availability requirements. They cost more than the folders they replace: two React copies break hooks with a null dispatcher, global CSS leaks across teams, the router has to be owned by someone, and shared state has to become an explicit contract. Contract tests between host and remote are not optional, because a remote can deploy at any time.

> [!INFO]
> Do not adopt micro frontends to solve a code-organization problem. A feature-module boundary in one app is usually enough. Adopt them when you cannot ship one product without two independent deploy schedules, and only after the single app already has enforced feature boundaries — otherwise you are distributing a monolith.

## Clean architecture and dependency boundaries

- UI depends on use cases; use cases depend on domain types.
- Browser APIs, HTTP clients, and storage live at the edges behind interfaces.
- Enforce boundaries with lint rules or dependency-cruiser, not documentation alone.
- Assign code ownership per feature so reviews land with the right context.

## Production notes

- **Budget per route, not per app.** A single global bundle limit hides a 300 KB dashboard behind a 90 KB landing page. Set a limit for the entry, a limit for each heavy route, and a limit for the design system package.
- **Split by route first.** Route-level chunks are free cache benefits: a user who never opens checkout never downloads it. Interaction-level splits earn their extra request only for widgets that are heavy and rarely used.
- **Design-system release process.** Primitives are versioned, published, and consumed; deprecations get a codemod, not a Slack message. A token rename is a breaking change.
- **Flag lifecycle.** Every flag has an owner and an expiry in the tracker. A flag older than two release cycles is either promoted to a config setting or deleted.
- **Preview deploys per feature branch.** Reviewers should click the change, not read about it, and automated accessibility and visual checks should run against the same preview.
- **Ownership.** `CODEOWNERS` per feature folder, so a change to checkout lands with the checkout team and a change to a primitive lands with the design-system owners.
- **SEO and accessibility implications of structure.** Route-level metadata belongs with the route, so titles, canonical URLs, and `robots` directives cannot drift. Landmarks and heading order belong to the layout and the primitives, so no feature can accidentally emit a second `<h1>` or a `<main>` inside a `<main>`.

## Bottlenecks

- **CI wall clock.** Without affected-only execution and a remote cache, test and build time grows with the repository, not with the diff.
- **Barrel files.** A `shared/index.ts` that re-exports everything slows the dev server, defeats tree-shaking, and turns one import into a graph traversal.
- **Design-system review queue.** One central team reviewing every primitive change saturates; features then fork the primitive to ship.
- **Chunk waterfall.** Too-fine splitting trades one big download for many small round trips and a slower first interaction.
- **Bundle duplication.** Two copies of React or two copies of the design system in a federated app are a correctness bug, not just a size bug.
- **Circular dependencies.** Cyclic feature edges make build order unstable and produce `undefined` at import time in ways that only appear in production builds.
- **Ownership gaps.** A feature nobody owns accumulates direct imports from everywhere and becomes the new `components/` directory.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Feature modules | Clear ownership | More folders and public APIs |
| Design system | Consistency | Central review bottleneck |
| Monorepo | Shared code, atomic changes | Tooling and CI complexity |
| Micro frontends | Independent deploys | Shared state and duplication |
| Module federation | Runtime composition | Versioning complexity |
| Config-driven UI | Fast variation | Schemas become code |
| Enforced import rules | Boundaries survive growth | Escape hatches need a design, not a disable comment |
| Route-level splitting | Small entry bundle | More requests, more cache entries |
| Build-time flags | No runtime dependency | Redeploy to flip, value is public |
| Server-evaluated flags | Flip without deploy, can be targeted | A server or edge hop and a new failure mode |
| One large app | Simplest possible deploy | Coupling unless the boundaries are real |

## Common mistakes

- Organizing by file type (`components/`, `hooks/`) instead of by feature.
- Letting features import each other's internals.
- Forking design-system components instead of extending them.
- Adopting micro frontends before the team has a real deployment boundary.
- Leaving feature flags in the codebase forever.
- Treating a public `index.ts` as a re-export of everything, which rebuilds the coupling the folder was meant to remove.
- Assuming `NEXT_PUBLIC_*` flags are runtime flags; they are constants baked into the bundle.
- Shipping a primitive change as a patch version when it changes contrast, focus, or layout.
- Splitting every component into a lazy chunk and calling the resulting waterfall "performance work".
- Adding providers to the app shell for one feature, turning a local concern into a global one.
- Enforcing the dependency graph in documentation only, then discovering cycles during a production build.

## Metrics to watch

- Initial JavaScript per route in KB gzipped, against a per-route budget, from the CI bundle report.
- Route-level p75 LCP (budget 2.5 s mobile), INP (200 ms), and CLS (0.1) from real-user monitoring.
- CI pipeline duration at p50 and p95, plus the share of builds that were fully cache-restored.
- Boundary violations per week from the lint and dependency rules; the target is zero and any rise is a review problem.
- Circular dependency count, which should be zero and stay zero.
- Design-system adoption rate: imports of primitives versus raw `<button>` and `<div>` elements.
- Duplicate package instances in the bundle graph (`pnpm why react` and the bundler's stats output).
- Number of live flags and the median age of a flag.
- Number of public exports per package; a package whose API surface doubles every quarter has no boundary.

## Key takeaways

- Structure by feature and enforce a one-way dependency graph.
- A design system is tokens plus primitives plus review, not a component dump.
- A boundary is real only when the import graph, the runtime graph, and the ownership graph all agree.
- Primitives are where accessibility is either guaranteed once or re-solved badly 38 times.
- Monorepos solve shared-code problems; micro frontends solve organizational ones.
- Feature flags and schemas are seams, and both need cleanup and validation.
- Route-level splitting and per-route budgets are what keep the structure measurable after the refactor.

## Next

Read [Frontend security](/topics/xss-csrf-and-auth) to secure the boundaries you just defined.
