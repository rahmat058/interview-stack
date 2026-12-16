# 0001 Layered boundaries with a one way flow

Status: Accepted
Date: 2026-12-15

## Context

A backend service becomes hard to change when a controller queries a table directly or a repository replies with an HTTP response. The same rule then gets copied in three files.

## Decision

One direction only:

```
routes -> controllers -> services -> repositories -> database
```

| Layer | May import |
|---|---|
| routes | controllers, middleware |
| controllers | services, schemas |
| services | repositories, domain, adapters |
| repositories | database client, domain types |
| domain | pure types and utils |

No layer may import a layer above it. Jobs and adapters call services and never controllers.

## Consequences

| Good | Cost |
|---|---|
| business rules test without HTTP | a small mapping layer per module |
| persistence can be swapped | one extra file per module |
| an agent knows where to place new code | layer must be chosen before coding |

## Alternatives rejected

| Option | Why not |
|---|---|
| controller talks to the database | transactions and rules spread everywhere |
| active record entities with queries inside | test setup needs a database |
| feature folders with no layers | the same rule appears in controller and service |
