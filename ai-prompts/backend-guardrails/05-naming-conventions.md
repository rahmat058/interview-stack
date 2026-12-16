# Naming conventions

One table. No exceptions.

## Files

| Kind | Pattern | Example |
|---|---|---|
| Routes | `x.routes.ts` | `orders.routes.ts` |
| Controller | `x.controller.ts` | `orders.controller.ts` |
| Service | `x.service.ts` | `orders.service.ts` |
| Repository | `x.repository.ts` | `orders.repository.ts` |
| Validation schema | `x.schema.ts` | `orders.schema.ts` |
| Types | `x.types.ts` | `orders.types.ts` |
| Middleware | `x.middleware.ts` | `auth.middleware.ts` |
| Job | `x.job.ts` | `orders.export.job.ts` |
| Adapter | `x.adapter.ts` | `stripe.adapter.ts` |
| Migration | timestamp prefix | `20260101_add_orders.ts` |
| Test | `x.test.ts` | `orders.service.test.ts` |
| Config | `x.config.ts` | `cors.config.ts` |
| Util | `x.util.ts` | `money.util.ts` |
| Barrel | `index.ts` | `modules/orders/index.ts` |

## Folders and routes

| Where | Casing | Example |
|---|---|---|
| modules | lowercase plural | `orders`, `order-items` |
| shared services | lowercase | `services/mail` |
| routes | lowercase kebab-case, plural nouns | `/v1/order-items` |
| path parameters | camelCase | `/v1/orders/:orderId` |
| query parameters | camelCase | `?page=1&pageSize=20` |
| env variables | SCREAMING_SNAKE_CASE | `DATABASE_URL` |
| database tables | snake_case plural | `order_items` |
| events | `noun.verb` past tense | `order.created` |

## Why the suffixes exist

| Suffix | Reason |
|---|---|
| `.routes` | the URL surface is visible in the tree |
| `.controller` | request and response mapping stays separate |
| `.service` | business rules and transactions have one home |
| `.repository` | persistence can be swapped or mocked |
| `.schema` | input validation sits at the boundary |
| `.types` | contracts are readable without opening logic |
| `.job` | background work is easy to find |
| `.test` | a test sits next to its target |

## Anti patterns

| Wrong | Right |
|---|---|
| `OrderService.ts` | `orders.service.ts` |
| `order-service.ts` | `orders.service.ts` |
| `services/OrderRepository.ts` | `orders.repository.ts` |
| `handlers/orders.ts` | `orders.controller.ts` |
| `GET /getOrders` | `GET /v1/orders` |
| `process.env` outside config | `config/env.ts` |

## Imports

| Rule | Example |
|---|---|
| App alias, not deep relative paths | `import { OrdersService } from '@/modules/orders'` |
| Relative only inside one module | `./orders.types` |
| Type only imports marked | `import type { Order } from './orders.types'` |
| No module reaches into another module folder | call its public service export |
