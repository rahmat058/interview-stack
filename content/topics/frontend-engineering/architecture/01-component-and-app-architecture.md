---
title: Component architecture, design systems, and app structure
summary: Component boundaries, design systems, feature modules, dependency rules, monorepos, micro frontends, feature flags, and scalable folder structure.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, architecture, design-systems, monorepo, micro-frontends, feature-flags]
objectives:
  - Draw component and feature boundaries that scale
  - Structure a feature module and enforce dependency rules
  - Choose monorepo versus polyrepo and micro frontends versus a single app
  - Add design-system, theming, and feature-flag seams
---

## Overview

Frontend architecture is the set of boundaries that decide how easy it is to change one feature without breaking another. The useful boundaries are:

- **Component** — a reusable UI unit with an explicit contract.
- **Feature module** — everything one product capability needs.
- **Shared package** — UI primitives, utilities, and types used across features.
- **App shell** — routing, layout, providers, and cross-cutting concerns.

The goal is a dependency graph that flows inward: features depend on shared code, never the reverse.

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
      index.ts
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
  styles/
```

Rules:

- A feature imports from `shared/`, never from another feature's internals.
- Cross-feature communication goes through shared contracts, events, or URL state.
- Every feature exposes a small public API through `index.ts`.
- Route registration lives with the feature, not in a giant global router file.

```mermaid title="Allowed dependency direction"
flowchart LR
  Features[Feature modules] --> Shared[Shared UI and utilities]
  App[App shell] --> Features
  App --> Shared
  Features -.->|forbidden| Features2[Other features]
```

## Component design and design systems

A design system is a versioned set of tokens, primitives, and patterns. Tokens (color, spacing, typography, radius) feed primitives (`Button`, `Input`, `Dialog`). Features compose primitives; they do not fork them.

Atomic design is one vocabulary: atoms → molecules → organisms → templates → pages. The names matter less than the rule that shared primitives are owned centrally and changes are reviewed.

```ts title="shared/ui/button.tsx"
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
};

export function Button({ variant = "primary", className, ...props }: ButtonProps) {
  return <button data-variant={variant} className={className} {...props} />;
}
```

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

## Monorepos and micro frontends

- **Monorepo** — one repository, multiple apps and packages. Best when teams share code and want atomic changes. Tooling: workspace manager, task runner, affected-only CI.
- **Polyrepo** — independent repositories. Best when teams and release cadences are truly independent.
- **Micro frontends** — independently deployable frontend slices composed into one product. Useful for large organizations with separate release trains; costly in shared state, routing, and bundle duplication.
- **Module federation** — one implementation that lets a host load remote modules at runtime. Version and contract discipline are mandatory.

Do not adopt micro frontends to solve a code-organization problem. A feature-module boundary in one app is usually enough.

## Clean architecture and dependency boundaries

- UI depends on use cases; use cases depend on domain types.
- Browser APIs, HTTP clients, and storage live at the edges behind interfaces.
- Enforce boundaries with lint rules or dependency-cruiser, not documentation alone.
- Assign code ownership per feature so reviews land with the right context.

```json title=".dependency-cruiser.json"
{
  "forbidden": [
    { "name": "no-feature-to-feature", "from": { "path": "^src/features/([^/]+)" }, "to": { "path": "^src/features/(?!\\1)" } }
  ]
}
```

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Feature modules | Clear ownership | More folders and public APIs |
| Design system | Consistency | Central review bottleneck |
| Monorepo | Shared code, atomic changes | Tooling and CI complexity |
| Micro frontends | Independent deploys | Shared state and duplication |
| Module federation | Runtime composition | Versioning complexity |
| Config-driven UI | Fast variation | Schemas become code |

## Common mistakes

- Organizing by file type (`components/`, `hooks/`) instead of by feature.
- Letting features import each other's internals.
- Forking design-system components instead of extending them.
- Adopting micro frontends before the team has a real deployment boundary.
- Leaving feature flags in the codebase forever.

## Key takeaways

- Structure by feature and enforce a one-way dependency graph.
- A design system is tokens plus primitives plus review, not a component dump.
- Monorepos solve shared-code problems; micro frontends solve organizational ones.
- Feature flags and schemas are seams, and both need cleanup and validation.

## Next

Read [Frontend security](/topics/xss-csrf-and-auth) to secure the boundaries you just defined.
