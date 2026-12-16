# 0002 Only repositories touch the database

Status: Accepted
Date: 2026-12-15

## Context

Queries written inside services and controllers are hard to mock, hard to reuse, and hide which module owns a table.

## Decision

Repositories own every query and every row to domain mapping. A module may only import its own repository. Cross-module reads go through the owning module's service.

| Rule | Meaning |
|---|---|
| one repository per module | table ownership stays clear |
| repository returns domain types | row shapes do not leak |
| transaction handle passed from the service | one unit of work |
| no HTTP types in a repository | data layer stays transport free |

## Consequences

| Good | Cost |
|---|---|
| SQL has one home | one mapper per table shape |
| service tests replace the repository | an interface per repository |
| table ownership is obvious | cross-module calls go through a service |

## Alternatives rejected

| Option | Why not |
|---|---|
| raw SQL in services | duplicates queries and types |
| ORM models used as API responses | internal fields leak to clients |
| shared repository across modules | ownership disappears |
