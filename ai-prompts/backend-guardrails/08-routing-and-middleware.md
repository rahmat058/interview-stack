# Routing and middleware

One route table per service. Middleware order is fixed and visible in one file.

## Middleware order

```
requestId -> logger -> cors -> bodyLimit -> auth -> rateLimit -> validate -> handler -> error
```

| Middleware | Job | Never does |
|---|---|---|
| requestId | attach a request id and trace id | read business data |
| logger | log method, path, status, duration | log secrets or bodies |
| cors | allow the known origins | allow `*` in production |
| bodyLimit | cap payload size | parse business rules |
| auth | verify the token and attach the principal | read the database per field |
| rateLimit | enforce per user or IP budgets | use per-process counters |
| validate | parse params, query, body into typed input | call services |
| error | map errors to one envelope | leak stack traces |

## Guards

| Guard | Job |
|---|---|
| `requireAuth` | missing token returns `401` |
| `requireRole(...roles)` | wrong role returns `403` |
| `validate(schema)` | invalid input returns `422` |
| `verifySignature` | invalid webhook signature returns `401` |

A handler never checks a token or role itself. Guards wrap the route.

## Path map

| Area | Prefix | Example |
|---|---|---|
| health | `/health` | `/health`, `/health/ready` |
| public API | `/v1` | `/v1/auth/login` |
| protected API | `/v1` | `/v1/orders` |
| webhooks | `/webhooks` | `/webhooks/payments` |
| internal | `/internal` | `/internal/jobs` |

## Error envelope

```json
{
  "error": {
    "code": "ORDER_NOT_FOUND",
    "message": "Order was not found",
    "requestId": "req_123"
  }
}
```

## Adding a route

1. Add the row to `docs/04-modules-and-endpoints.md`.
2. Define the validation schema in `x.schema.ts`.
3. Add the handler method to `x.controller.ts`.
4. Register the path in `x.routes.ts` with guards.
5. Add an API test for success and the main failure.

## Hard rules

| Rule | Why |
|---|---|
| validate at the boundary | handlers receive typed input only |
| no business logic in middleware | it is hard to test and easy to reuse wrongly |
| no route without auth unless listed public | safe by default |
| one error envelope everywhere | clients parse one shape |
| no stack trace or secret in a response | production safety |
