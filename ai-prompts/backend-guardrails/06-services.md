# Services and repositories

Controllers never touch the database. Services orchestrate business rules and transactions. Repositories only read and write storage.

## Flow

```
controller -> service -> repository -> database
                 |
              adapter -> third party
```

## Service registry

| Module | Entry | Depends on | Status |
|---|---|---|---|
| orders | `OrdersService` | orders repository, payments adapter | built |
| users | `UsersService` | users repository | built |
| auth | `AuthService` | users service, token adapter | built |
| billing | `BillingService` | billing repository, payments adapter | skeleton |
| uploads | `UploadsService` | storage adapter | skeleton |

## Rules

| Rule | Why |
|---|---|
| one service per domain | business rules have one owner |
| controller maps HTTP, service returns domain results | services stay framework-free |
| repositories own queries and mappers | SQL stays in one layer |
| transaction boundary lives in the service | one unit of work |
| external calls go through an adapter | vendor types do not leak |
| retries only on idempotent operations | no duplicate side effects |
| dependencies are injected | tests replace them without a module mock |

## Hard stops

- No raw SQL in a controller or service.
- No `req` or `res` object passed into a service.
- No third-party SDK imported outside its adapter.
- No cross-module repository import.
- No service call to another service inside a database transaction unless required.
- No hidden global state in a service.

## Example

```ts
export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly payments: PaymentsAdapter
  ) {}

  async create(input: CreateOrderInput): Promise<Order> {
    const order = await this.orders.create(input)
    return order
  }
}
```
