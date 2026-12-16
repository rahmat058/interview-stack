# Template: service

Path: `src/modules/x/x.service.ts`

The service owns business rules and transaction boundaries. It never imports HTTP types or a third-party SDK.

## x.service.ts

```ts
import type { CreateXInput, XItem } from './x.types'

export class XService {
  constructor(
    private readonly xs: XRepository,
    private readonly clock: Clock,
    private readonly events: EventBus
  ) {}

  async create(input: CreateXInput): Promise<XItem> {
    const item = await this.xs.create(input)
    await this.events.publish('x.created', { id: item.id, at: this.clock.now() })
    return item
  }
}
```

## Transaction variant

```ts
async transfer(input: TransferInput): Promise<void> {
  await this.db.transaction(async (tx) => {
    await this.ledger.debit(tx, input.from, input.amount)
    await this.ledger.credit(tx, input.to, input.amount)
  })
}
```

## Checklist

- [ ] no `req`, `res`, or framework import
- [ ] no raw SQL, call a repository
- [ ] external calls go through an adapter
- [ ] transaction opened in the service and kept short
- [ ] events and jobs emitted or enqueued after commit
- [ ] success, failure, and rollback covered by tests
