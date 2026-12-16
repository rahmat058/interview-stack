# Backend guardrails

Reading order for any backend service, human or agent.

| Doc | Read it when |
|---|---|
| [01-architecture.md](./01-architecture.md) | first. layers and request flow |
| [02-folder-structure.md](./02-folder-structure.md) | before creating a file |
| [03-database-and-schema.md](./03-database-and-schema.md) | before touching the schema |
| [04-modules-and-endpoints.md](./04-modules-and-endpoints.md) | before adding a module or route. check for a duplicate |
| [05-naming-conventions.md](./05-naming-conventions.md) | before naming a file |
| [06-services.md](./06-services.md) | before writing business rules or queries |
| [07-state-and-caching.md](./07-state-and-caching.md) | before adding cache, queue work, or shared state |
| [08-routing-and-middleware.md](./08-routing-and-middleware.md) | before adding a route or guard |
| [09-testing.md](./09-testing.md) | before writing a test |
| [10-mocks-and-seeds.md](./10-mocks-and-seeds.md) | while wiring local data or provider fakes |
| [11-roadmap.md](./11-roadmap.md) | to see the build order |
| [12-contributing.md](./12-contributing.md) | before a feature. the step list |
| [13-review-checklist.md](./13-review-checklist.md) | before saying done |
| [14-agent-setup.md](./14-agent-setup.md) | to see which AI editor reads which rule file |
| [templates/](./templates) | copy-paste file sets |
| [decisions/](./decisions) | why the shape is what it is |

## The three sources of truth

| Question | File |
|---|---|
| What may import what | `rules/scoped/backend.md` at the repo root |
| How do I add a feature | `docs/12-contributing.md` |
| What exists already | `docs/04-modules-and-endpoints.md` |

Nothing else is authoritative. If a doc and the rule disagree, the rule wins, and the doc gets fixed in the same change.
