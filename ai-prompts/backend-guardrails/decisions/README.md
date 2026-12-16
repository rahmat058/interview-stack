# Decisions

One file per decision that is expensive to reverse. Short, dated, with the rejected options written down.

| File | Decision | Status |
|---|---|---|
| [0001-layered-boundaries.md](./0001-layered-boundaries.md) | controller to service to repository, one direction | Accepted |
| [0002-repository-boundary.md](./0002-repository-boundary.md) | only repositories touch the database | Accepted |
| [0003-migrations-only.md](./0003-migrations-only.md) | schema changes only through migrations | Accepted |

Add a file when a choice affects more than one folder. Do not add one for a local detail.
