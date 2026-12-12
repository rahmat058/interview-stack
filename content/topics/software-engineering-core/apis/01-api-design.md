---
title: "API design: REST, HTTP, auth, and contracts"
summary: Resource modeling, HTTP semantics, status codes, auth, cursor pagination, versioning, idempotency, CORS, GraphQL, gRPC, webhooks, and OpenAPI contracts — with Express and NestJS implementations, error envelopes, and the compatibility rules that keep 240,000 installed mobile clients working.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [api, rest, http, openapi, graphql, grpc, oauth, webhooks, pagination, versioning, idempotency]
objectives:
  - Model resources and choose HTTP semantics correctly
  - Design pagination, filtering, versioning, and idempotency
  - Choose REST, GraphQL, or gRPC for a use case
  - Publish a contract that clients can rely on and break safely
---

## Overview

`shop.example.com` has an orders API that 240,000 installed mobile clients call, three partner integrations on long-lived API keys, and 12,000 requests per second at peak. On a Thursday, someone changes `total` from a number of cents to a decimal string "to be more correct". It passes review and CI, ships at 14:00, and by 14:20 the Android app shows `NaN` for every order total because `parseFloat("12.90")` on a field that used to be `1290` changes the unit as well as the type. The rollback takes nine minutes; the app-store rollout for the fix takes six days.

Nothing about that failure was a database or framework problem. It was a contract problem: an unversioned, undocumented, silently widened field on a public interface with clients you cannot deploy.

This lesson is the discipline that prevents it: model resources rather than actions, let HTTP carry semantics, return one error shape, paginate by cursor, version deliberately, require idempotency keys on unsafe retries, and publish a machine-readable contract that CI checks for breaking changes.

## What an API contract does — and what it does not do

| Capability | What it buys | Production use |
| --- | --- | --- |
| Resource-oriented URLs | Predictable, cacheable surface | `/orders/{id}/items` |
| Correct HTTP methods and codes | Intermediaries understand the request | Retries, caching, monitoring |
| Consistent error envelope | Clients branch on a code, not a string | `payment_declined` versus `card_expired` |
| Cursor pagination | Stable pages on a changing table | Order history, activity feeds |
| Idempotency keys | Safe retries of unsafe writes | Payments, refunds, webhooks |
| Versioning and deprecation | Change without breaking installed clients | Mobile apps with a 90-day tail |
| OpenAPI contract | Generated clients and CI diffing | Partner SDKs, contract tests |
| Rate limits and quota headers | Fair use and predictable backoff | Public APIs and partner tiers |

| What an API contract does not do | Use instead |
| --- | --- |
| Make a slow backend fast | Caching, pagination limits, query tuning |
| Replace authorization | Per-resource checks on every read and write |
| Guarantee a client follows the rules | Server-side validation and limits |
| Prevent abuse by itself | Rate limiting, quotas, anomaly detection |
| Provide strongly consistent reads across regions | Explicit consistency guarantees or read-your-writes pinning |
| Keep old clients working forever | A deprecation policy with dates and telemetry |
| Make GraphQL cheap to operate | Depth limits, persisted queries, cost budgets |
| Make webhooks reliable | Signing, retries, ordering keys, and idempotent handlers |

> [!INFO]
> Additive changes are safe; everything else is a version bump. Adding an optional response field, a new endpoint, a new enum value the client must tolerate, or a new optional query parameter is additive. Renaming, removing, retyping, narrowing an enum the client switches on, or changing units is breaking — even when the JSON still parses.

## How it works

### Resources and methods

| Method | Meaning | Safe | Idempotent |
| --- | --- | --- | --- |
| `GET` | Read a resource | Yes | Yes |
| `POST` | Create or trigger | No | No unless keyed |
| `PUT` | Replace a resource | No | Yes |
| `PATCH` | Partially update | No | Not guaranteed |
| `DELETE` | Remove a resource | No | Yes |

Use nouns for resources (`/orders`, `/orders/{id}/items`) and let HTTP methods carry the verb. Return `201 Created` with a `Location` header for creation, `204 No Content` for empty success, and `409 Conflict` for state conflicts.

```http title="REST example"
GET /api/v1/orders?status=paid&limit=20&cursor=eyJpZCI6OTk5fQ
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: private, max-age=0, no-cache

{
  "items": [{ "id": "o1", "status": "paid", "totalMinor": 12900 }],
  "nextCursor": "eyJpZCI6MTAxOX0"
}
```

The unit is in the field name (`totalMinor`) rather than in documentation. That single convention removes an entire class of currency bugs and makes the THU incident above impossible to ship accidentally.

### One request, end to end

```mermaid title="Authenticated read, idempotent write, and a retry"
sequenceDiagram
  participant C as Mobile client
  participant E as Edge gateway
  participant A as Orders API
  participant D as PostgreSQL
  C->>E: GET orders with bearer token
  E->>E: Authenticate and check quota
  E->>A: Forward with trace id
  A->>D: Keyset query using cursor
  D-->>A: 20 rows and a cursor
  A-->>C: 200 with nextCursor
  C->>A: POST payment with Idempotency-Key
  A->>D: Insert key and payment in one transaction
  D-->>A: committed
  A-->>C: 201 created
  C->>A: Retry same key after timeout
  A-->>C: 201 replayed from the stored response
```

The gateway owns authentication, quota, and request logging. The API owns validation, authorization per resource, and the response shape. Neither owns the other's job, which is why the trace id must survive every hop.

### Status codes and errors

Use the narrowest correct code:

- `400` malformed input, `401` unauthenticated, `403` unauthorized.
- `404` missing, `409` conflict, `422` semantic validation failure.
- `429` rate limited with `Retry-After`.
- `500` unexpected server error, `503` dependency unavailable.

Return a consistent error shape with a machine-readable code and a human message. Do not leak stack traces or internal identifiers.

```json title="Error envelope"
{
  "error": {
    "code": "payment_declined",
    "message": "The card was declined by the issuer.",
    "requestId": "req_8f2c1a",
    "details": [{ "field": "paymentMethod", "issue": "declined" }]
  }
}
```

Three rules make an error envelope usable: `code` is stable and enumerable, `message` is for humans and may change freely, and `details` never contains internal identifiers or stack frames. Monitoring should alert on `code` distribution, not on message text.

### Pagination

- Cursor pagination for large or changing collections; offset for small admin tables.
- Whitelist sortable and filterable fields; never interpolate raw SQL.
- Version in the path (`/v1`) or through a media type. Prefer additive changes and deprecate with a timeline.
- Use idempotency keys for unsafe retries.

A cursor is an opaque, signed encoding of the last row's sort keys — usually base64url of `{createdAt, id}`. Two properties matter: it must be opaque (clients do not parse it, so the encoding can change) and it must be stable (it encodes values, not an absolute offset).

| Property | Offset | Cursor |
| --- | --- | --- |
| Cost at page 40,000 | O(offset) | O(log n) |
| Rows shift when data changes | Duplicates and gaps | Stable |
| Random access to page N | Yes | No |
| Total count for the UI | Cheap | Requires a separate count |

### Versioning and compatibility

| Change | Breaking | Handling |
| --- | --- | --- |
| Add an optional response field | No | Ship it |
| Add a new endpoint | No | Ship it |
| Add an optional query parameter | No | Ship it |
| Add a value to an enum | Sometimes | Clients must tolerate unknown values |
| Rename a field | Yes | Add new, dual-write, deprecate, remove |
| Change a type or unit | Yes | New field or new version |
| Make an optional request field required | Yes | New version |
| Change default page size | Yes, in effect | Announce, or version it |
| Remove an endpoint | Yes | Deprecation window with telemetry |

Keep a deprecation window that matches the slowest client you have. For mobile, that is the OS upgrade tail — often 90 to 180 days. Track calls per version per client and only remove a version when the traffic is below a threshold you are willing to cut off.

> [!WARNING]
> Removing or repurposing a field is a breaking change even when the JSON still validates. The classic version is a unit change: `total: 1290` in cents becoming `total: "12.90"` in dollars. Old clients do not throw — they render `NaN`, or worse, `12.90` as 12 dollars 90 cents when the field was already in cents. Add `totalMinor` as a new field, dual-write both, migrate clients, then delete the old one in a later version with a dated deprecation notice.

### Idempotency

```http title="Idempotent create"
POST /api/v1/payments
Idempotency-Key: 5f0c2e1a-...
Content-Type: application/json

{ "orderId": "9001", "amountMinor": 12900 }

HTTP/1.1 201 Created
{ "id": "pay_123", "status": "authorized" }
```

Store the key with a request hash and the response. A replay with the same key and body returns the stored response; a different body returns `409`.

The stored record needs four states: `in_progress` (a concurrent retry must wait or get `409`), `succeeded` (replay the response), `failed` (replay the failure, or allow a retry depending on the error class), and `reused` (same key, different body — always `409`).

### Auth and authorization

- API keys identify a client, not a user.
- OAuth 2.0 / OIDC delegates user authorization.
- JWTs are self-contained but hard to revoke; opaque tokens require introspection.
- Enforce authorization on every resource, not only at the route.
- Scope tokens narrowly and rotate secrets.

Route-level checks answer "may this token call `GET /orders`?" Resource-level checks answer "may this user read order `o_123`?" The second question is the one that leaks data, so every query needs the owner predicate (`WHERE user_id = $1`), not just a middleware.

### CORS and rate limits

CORS is enforced by the browser. The server responds to preflight `OPTIONS` requests and declares allowed origins, methods, and headers. Do not use `*` together with credentials.

Rate limits belong at the gateway. Return `X-RateLimit-*` headers and `Retry-After` so clients can back off.

### GraphQL, gRPC, and webhooks

| Style | Strength | Weakness |
| --- | --- | --- |
| REST | Simple, cacheable, universal | Over/under-fetching |
| GraphQL | Client-selected fields, one endpoint | Caching and query-cost control |
| gRPC | Typed, fast, streaming | Browser support and tooling |
| Webhooks | Push events to consumers | Retries, signatures, ordering |

GraphQL needs query depth limits and persisted queries to prevent abuse. gRPC works well for internal service-to-service calls. Webhooks must be signed, retried with backoff, and idempotent.

## Implementation

The same list endpoint in both frameworks. The Express version validates with a schema at the boundary; the NestJS version uses a DTO and a global `ValidationPipe`. Both return the same shape, which is the point — the contract is not the framework.

```ts tab="Express" group="endpoint" groupTitle="Cursor-paginated list endpoint"
import express from "express";
import { z } from "zod";
import { Pool } from "pg";

const db = new Pool({ connectionString: process.env.DATABASE_URL });
export const app = express();
app.use(express.json());

const ListQuery = z.object({
  status: z.enum(["pending", "paid", "refunded"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
});

function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    return typeof parsed.id === "string" ? parsed : null;
  } catch {
    return null; // A malformed cursor is a client error, not a 500.
  }
}

app.get("/api/v1/orders", async (req, res) => {
  const query = ListQuery.safeParse(req.query);
  if (!query.success) {
    return res.status(400).json({
      error: { code: "invalid_query", message: "Invalid query", details: query.error.issues },
    });
  }

  const { status, limit, cursor } = query.data;
  const after = cursor ? decodeCursor(cursor) : null;
  if (cursor && !after) {
    return res.status(400).json({ error: { code: "invalid_cursor", message: "Bad cursor" } });
  }

  const { rows } = await db.query(
    `SELECT id, status, total_minor, created_at
       FROM orders
      WHERE user_id = $1
        AND ($2::text IS NULL OR status = $2)
        AND ($3::timestamptz IS NULL OR (created_at, id) < ($3, $4))
      ORDER BY created_at DESC, id DESC
      LIMIT $5`,
    [req.user.id, status ?? null, after?.createdAt ?? null, after?.id ?? null, limit + 1]
  );

  // Fetch one extra row to know whether a next page exists.
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);

  res.json({
    items,
    nextCursor: hasMore && last
      ? Buffer.from(JSON.stringify({ createdAt: last.created_at, id: last.id })).toString("base64url")
      : null,
  });
});
```

```ts tab="NestJS" group="endpoint"
import {
  Controller,
  Get,
  Inject,
  Injectable,
  Query,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { IsEnum, IsInt, IsOptional, Max, Min } from "class-validator";
import { Type } from "class-transformer";
import { Pool } from "pg";

export enum OrderStatus {
  Pending = "pending",
  Paid = "paid",
  Refunded = "refunded",
}

export class ListOrdersQuery {
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @IsOptional()
  cursor?: string;
}

@Injectable()
export class OrdersService {
  constructor(@Inject("PG_POOL") private readonly db: Pool) {}

  async list(userId: string, query: ListOrdersQuery) {
    const after = query.cursor ? decodeCursor(query.cursor) : null;

    const { rows } = await this.db.query(
      `SELECT id, status, total_minor, created_at
         FROM orders
        WHERE user_id = $1
          AND ($2::text IS NULL OR status = $2)
          AND ($3::timestamptz IS NULL OR (created_at, id) < ($3, $4))
        ORDER BY created_at DESC, id DESC
        LIMIT $5`,
      [userId, query.status ?? null, after?.createdAt ?? null, after?.id ?? null, query.limit + 1]
    );

    const hasMore = rows.length > query.limit;
    const items = hasMore ? rows.slice(0, query.limit) : rows;
    const last = items.at(-1);

    return {
      items,
      nextCursor:
        hasMore && last
          ? Buffer.from(JSON.stringify({ createdAt: last.created_at, id: last.id })).toString(
              "base64url"
            )
          : null,
    };
  }
}

@Controller("api/v1/orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  list(@Query() query: ListOrdersQuery) {
    // req.user.id comes from the auth guard in a real app.
    return this.orders.list("u_42", query);
  }
}
```

```ts tab="Express" group="errors" groupTitle="One error envelope for every failure"
import type { NextFunction, Request, Response } from "express";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown
  ) {
    super(message);
  }
}

export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  const apiError =
    error instanceof ApiError
      ? error
      : new ApiError(500, "internal_error", "Something went wrong");

  // Log the stack, never return it.
  console.error(JSON.stringify({ requestId: req.id, code: apiError.code, stack: (error as Error)?.stack }));

  res.status(apiError.status).json({
    error: {
      code: apiError.code,
      message: apiError.message,
      requestId: req.id,
      details: apiError.details,
    },
  });
}

// throw new ApiError(409, "order_already_paid", "This order is already paid");
```

```ts tab="NestJS" group="errors"
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { Response } from "express";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const status = exception.getStatus();
      return res.status(status).json({
        error: {
          code: typeof body === "object" && body !== null && "code" in body
            ? (body as { code: string }).code
            : HttpStatus[status].toLowerCase(),
          message: exception.message,
        },
      });
    }

    // Unknown errors become a stable 500 with no internals exposed.
    return res.status(500).json({
      error: { code: "internal_error", message: "Something went wrong" },
    });
  }
}
```

Both filters return the same envelope, so a partner SDK written against Express keeps working when a route is migrated to NestJS. That is what a contract buys you.

## Contracts with OpenAPI

```yaml title="openapi.yaml"
openapi: 3.1.0
info:
  title: Orders API
  version: 1.0.0
paths:
  /orders:
    get:
      parameters:
        - name: status
          in: query
          schema:
            type: string
            enum: [pending, paid, refunded]
        - name: cursor
          in: query
          schema:
            type: string
      responses:
        "200":
          description: A page of orders
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/OrderPage"
components:
  schemas:
    OrderPage:
      type: object
      required: [items]
      properties:
        items:
          type: array
          items:
            type: object
            required: [id, status]
            properties:
              id: { type: string }
              status: { type: string }
        nextCursor:
          type: [string, "null"]
```

A contract lets you generate clients, validate responses in CI, and review breaking changes. Without one, the frontend and backend discover drift in production.

Two CI checks are worth the effort: a schema diff that fails on a breaking change, and a contract test that replays recorded requests against a live build. The first catches the `total` → string change before merge; the second catches a response that no longer matches the documented one.

## Production notes

- **Set a maximum page size** and enforce it server-side. `?limit=1000000` is a denial-of-service request that looks legitimate.
- **Cap request bodies** and reject unexpected content types before parsing.
- **Return `Retry-After` on `429` and `503`.** A client with no backoff signal retries immediately.
- **Support `Idempotency-Key` on every unsafe endpoint**, not just payments.
- **Keep request ids in every response and log line** so support can trace a complaint to a query.
- **Serve `OPTIONS` correctly** and cache preflights with `Access-Control-Max-Age`.
- **Document deprecation dates in the contract**, and emit a `Sunset` or warning header on deprecated routes.
- **Version the contract, not just the code.** A tag per release is enough to diff.

## Bottlenecks

- **N+1 queries behind a list endpoint.** One request becomes 40 queries.
- **Unbounded fan-out.** A GraphQL query that joins four lists multiplies cost.
- **Offset pagination** on deep pages of a large table.
- **Large responses.** A 5 MB JSON payload costs more than the query behind it.
- **Synchronous third-party calls** in the request path.
- **Gateway per-request work.** Auth introspection on every call adds a hop; cache the result.
- **Rate-limit counters in the database** instead of a shared in-memory store.
- **Payload compression done twice**, at the gateway and the app, wasting CPU.
- **Chatty clients.** Fifty small calls because the endpoint returns only one field.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Cursor pagination | Stable under writes | No random page jumps |
| Path versioning | Obvious and simple | URL churn |
| JWT | Stateless verification | Revocation complexity |
| GraphQL | Flexible queries | Cost control and caching |
| gRPC | Performance and typing | Browser friction |
| Webhooks | Real-time integration | Delivery reliability work |
| Opaque tokens | Instant revocation | An introspection hop |
| One error envelope | Clients branch on codes | Migration work for old shapes |
| Additive-only changes | No client churn | Awkward field names over time |

## Common mistakes

- Using `GET` for state-changing operations.
- Returning `200` for errors.
- Paginating with `OFFSET` on huge tables.
- Trusting client-supplied IDs for authorization.
- Shipping breaking changes without a version or deprecation window.
- Putting units in documentation instead of the field name.
- Using `PUT` for a partial update and wiping omitted fields.
- Returning a stack trace or an ORM error message to a client.
- Setting `Access-Control-Allow-Origin: *` with credentials.
- Retrying a `POST` without an idempotency key.
- Adding an enum value that makes an old client's exhaustive switch throw.

## Metrics to watch

- Request rate, error rate, and p50/p95/p99 latency per route and per API version.
- Error distribution by `error.code`, not by message.
- `429` rate and quota headroom per client and per key.
- Request and response bytes per route; a growing payload usually means a missing field boundary.
- Calls per version and per client version, to decide when a version can be removed.
- Idempotency replay rate and `409` reuse rate.
- Gateway latency versus handler latency, to find where the time goes.
- GraphQL query depth, cost, and rejected-query rate.
- Webhook delivery success, retry rate, and signature failures.

## Key takeaways

- Model resources and let HTTP methods carry semantics.
- Make errors consistent and actionable.
- Use cursor pagination, idempotency keys, and a versioning policy.
- Publish an OpenAPI or schema contract and test against it.
- Treat additive changes as safe and everything else as a version bump.
- Enforce authorization per resource, not just per route.

## Next

Read [Microservices and event-driven architecture](/topics/microservices-and-events) for APIs between services.
