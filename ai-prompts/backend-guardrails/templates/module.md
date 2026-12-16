# Template: module

Path: `src/modules/x/`

Files: `x.routes.ts`, `x.controller.ts`, `x.service.ts`, `x.repository.ts`, `x.schema.ts`, `x.types.ts`, `x.test.ts`, `index.ts`

Add `jobs/` only when the module enqueues background work.

## x.types.ts

```ts
export interface XItem {
  id: string
  name: string
  createdAt: string
}

export interface CreateXInput {
  name: string
}
```

## x.schema.ts

```ts
import { z } from 'zod'

export const createXSchema = z.object({
  name: z.string().min(1).max(120),
})

export const xIdSchema = z.object({
  xId: z.string().uuid(),
})
```

## x.repository.ts

```ts
import type { CreateXInput, XItem } from './x.types'

export interface XRepository {
  list(): Promise<XItem[]>
  create(input: CreateXInput): Promise<XItem>
}

export function createXRepository(db: Database): XRepository {
  return {
    async list() {
      return db.query('select id, name, created_at from x_items order by created_at desc')
    },
    async create(input) {
      return db.insert('x_items', input)
    },
  }
}
```

## x.service.ts

```ts
import type { CreateXInput, XItem } from './x.types'

export class XService {
  constructor(private readonly xs: XRepository) {}

  async list(): Promise<XItem[]> {
    return this.xs.list()
  }

  async create(input: CreateXInput): Promise<XItem> {
    return this.xs.create(input)
  }
}
```

## x.controller.ts

```ts
import type { Request, Response } from 'express'

export class XController {
  constructor(private readonly xs: XService) {}

  list = async (_req: Request, res: Response) => {
    const items = await this.xs.list()
    res.json({ data: items })
  }

  create = async (req: Request, res: Response) => {
    const item = await this.xs.create(req.body)
    res.status(201).json({ data: item })
  }
}
```

## x.routes.ts

```ts
import { Router } from 'express'

export function xRoutes(controller: XController, deps: Guards): Router {
  const router = Router()
  router.get('/', deps.requireAuth, controller.list)
  router.post('/', deps.requireAuth, deps.validate(createXSchema), controller.create)
  return router
}
```

## x.test.ts

```ts
describe('XService', () => {
  it.todo('lists items')
  it.todo('creates an item')
  it.todo('rejects invalid input')
})
```

## index.ts

```ts
export { XService } from './x.service'
export type { XItem, CreateXInput } from './x.types'
```

Then add the module and endpoint rows to `docs/04-modules-and-endpoints.md`.
