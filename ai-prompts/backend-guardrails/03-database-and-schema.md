# Database and schema

The schema is the source of truth. Every change goes through a migration. A manual edit in a database console is a bug.

## Schema rules

| Rule | Meaning |
|---|---|
| tables are plural snake_case | `orders`, `order_items` |
| columns are snake_case | `created_at`, `customer_id` |
| primary key is `id` | UUID or bigint, chosen once per project |
| foreign keys are `<table>_id` | index every foreign key |
| timestamps are `created_at`, `updated_at` | stored as UTC `timestamptz` |
| money is an integer in minor units | never float |
| enums are reference tables or checked strings | no scattered magic values |
| soft delete uses `deleted_at` | queries filter deleted rows explicitly |
| no `SELECT *` | select the columns the caller needs |
| every list query is bounded | pagination is required |

## Column types

| Need | Use |
|---|---|
| identifier | UUID v7 or bigint |
| short text | `varchar(255)` or `text` with a check |
| long text | `text` |
| structured metadata | `jsonb` for flexible data only |
| timestamp | `timestamptz`, UTC |
| boolean | `boolean` with a default |
| money | bigint minor units plus currency code |

## Migrations

| Rule | Why |
|---|---|
| one logical change per migration | easy review and rollback |
| forward and backward steps | production rollback stays possible |
| additive first, destructive later | deploy code before dropping columns |
| backfill in a job for large tables | no long locks |
| migrations run before app start | code never sees an older schema |

## Transactions

- The transaction boundary lives in the service.
- A repository never opens its own transaction unless the service passes one.
- Never call an external API inside a database transaction.
- Emit events and enqueue jobs after commit.

## Add a column

1. Add a migration with the new nullable column or default.
2. Update the schema type and repository mapper.
3. Backfill if needed in a background job.
4. Add the constraint after the backfill completes.
5. Run integration tests against a fresh test database.
