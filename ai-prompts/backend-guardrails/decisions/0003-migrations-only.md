# 0003 Schema changes only through migrations

Status: Accepted
Date: 2026-12-15

## Context

Manual schema edits drift between local, staging, and production. A deploy that assumes a column exists fails when the database was changed by hand.

## Decision

Every schema change is a reviewed migration file with a forward and backward step. The application runs migrations before starting and fails if the schema is behind.

| Rule | Meaning |
|---|---|
| one logical change per file | small review and rollback |
| additive first | code can deploy before old columns are removed |
| large backfills run in jobs | no long table locks |
| migrations are immutable after release | no history rewrite |

## Consequences

| Good | Cost |
|---|---|
| any environment rebuilds to the same schema | migration authoring takes discipline |
| rollback path is explicit | two steps for destructive changes |
| an agent can check schema history | timestamped files in the tree |

## Alternatives rejected

| Option | Why not |
|---|---|
| manual SQL in a console | unrepeatable and invisible |
| auto sync schema on boot | accidental drops in production |
| one huge migration per release | hard to review and roll back |
