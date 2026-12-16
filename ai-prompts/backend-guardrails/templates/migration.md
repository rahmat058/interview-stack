# Template: migration

Path: `src/db/migrations/<timestamp>_<name>.ts`

One logical change per migration. Always include a forward and a backward step.

## Migration

```ts
import type { Migration } from './migration.types'

export const up: Migration['up'] = async (db) => {
  await db.schema.createTable('coupons', (table) => {
    table.uuid('id').primaryKey()
    table.string('code', 64).notNullable().unique()
    table.bigint('discount_minor').notNullable()
    table.timestamptz('expires_at').nullable()
    table.timestamptz('created_at').notNullable().defaultTo(db.fn.now())
  })

  await db.schema.createIndex('idx_coupons_expires_at').on('coupons').column('expires_at')
}

export const down: Migration['down'] = async (db) => {
  await db.schema.dropTableIfExists('coupons')
}
```

## Safety rules

- [ ] one logical change
- [ ] reversible without data loss where possible
- [ ] new columns are nullable or have a default
- [ ] large backfills run in a background job
- [ ] destructive changes ship in a later release
- [ ] tested against a fresh database and an upgrade from the previous schema
