# Template: route

Path: `src/modules/x/x.routes.ts`

Every route is registered with guards in a fixed order: auth, role, validation, handler.

## x.routes.ts

```ts
import { Router } from 'express'
import type { XController } from './x.controller'
import { createXSchema, xIdSchema } from './x.schema'
import type { Guards } from '@/middleware'

export function xRoutes(controller: XController, guards: Guards): Router {
  const router = Router()

  router.get('/', guards.requireAuth, controller.list)
  router.get('/:xId', guards.requireAuth, guards.validate(xIdSchema), controller.get)
  router.post('/', guards.requireAuth, guards.validate(createXSchema), controller.create)
  router.delete(
    '/:xId',
    guards.requireAuth,
    guards.requireRole('admin'),
    guards.validate(xIdSchema),
    controller.remove
  )

  return router
}
```

## Register in the route table

```ts
app.use('/v1/x', xRoutes(xController, guards))
```

## Checklist

- [ ] row added to `docs/04-modules-and-endpoints.md`
- [ ] public routes are explicitly listed, everything else uses `requireAuth`
- [ ] params, query, and body are validated by a schema
- [ ] handler does not read `req.user` for business rules
- [ ] success and main failure are covered by a route test
