# Module and endpoint registry

Every module is one row. Every public endpoint is one row. A new module or endpoint without a row fails review.

## Modules

| Module | Entry | Auth | Status |
|---|---|---|---|
| health | `modules/health` | public | ready |
| auth | `modules/auth` | mixed | built |
| users | `modules/users` | protected | built |
| orders | `modules/orders` | protected | built |
| billing | `modules/billing` | protected | skeleton |
| uploads | `modules/uploads` | protected | skeleton |
| webhooks | `modules/webhooks` | signature | skeleton |

## Endpoints

| Method | Path | Auth | Handler | Status |
|---|---|---|---|---|
| GET | `/health` | public | `healthController.check` | ready |
| POST | `/v1/auth/login` | public | `authController.login` | built |
| POST | `/v1/auth/refresh` | refresh token | `authController.refresh` | built |
| GET | `/v1/me` | access token | `usersController.me` | built |
| GET | `/v1/orders` | access token | `ordersController.list` | built |
| POST | `/v1/orders` | access token | `ordersController.create` | built |
| GET | `/v1/orders/:orderId` | access token | `ordersController.get` | built |
| POST | `/webhooks/payments` | HMAC signature | `webhooksController.payment` | skeleton |

## Rules

- A row says which module owns the route.
- An endpoint is added to the registry before the handler is written.
- Public endpoints are explicit. Everything else requires auth.
- Status is one of `skeleton`, `built`, `ready`, or `deprecated`.
- A removed endpoint is removed from this table in the same change.
