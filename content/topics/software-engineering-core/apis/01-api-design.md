---
title: "API design: REST, HTTP, auth, and contracts"
summary: Resource modeling, HTTP semantics, status codes, auth, pagination, versioning, idempotency, CORS, GraphQL, gRPC, webhooks, and OpenAPI contracts.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [api, rest, http, openapi, graphql, grpc, oauth, webhooks]
objectives:
  - Model resources and choose HTTP semantics correctly
  - Design pagination, filtering, versioning, and idempotency
  - Choose REST, GraphQL, or gRPC for a use case
  - Publish a contract that clients can rely on
---

## Overview

An API is a contract: inputs, outputs, errors, auth, and limits. Good API design makes the common case easy, the error case explicit, and change safe for existing clients.

## Request lifecycle

```mermaid title="API request lifecycle"
flowchart LR
  Client[Client] --> Edge[CDN or gateway]
  Edge --> Auth[Authentication]
  Auth --> Limit[Rate limit]
  Limit --> Handler[Route handler]
  Handler --> Validate[Validation]
  Validate --> Service[Service layer]
  Service --> DB[(Database or cache)]
  Handler --> Response[Response and status]
```

## REST resources and methods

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

## Status codes and errors

Use the narrowest correct code:

- `400` malformed input, `401` unauthenticated, `403` unauthorized.
- `404` missing, `409` conflict, `422` semantic validation failure.
- `429` rate limited with `Retry-After`.
- `500` unexpected server error, `503` dependency unavailable.

Return a consistent error shape with a machine-readable code and a human message. Do not leak stack traces or internal identifiers.

## Auth and authorization

- API keys identify a client, not a user.
- OAuth 2.0 / OIDC delegates user authorization.
- JWTs are self-contained but hard to revoke; opaque tokens require introspection.
- Enforce authorization on every resource, not only at the route.
- Scope tokens narrowly and rotate secrets.

## Pagination, filtering, and versioning

- Cursor pagination for large or changing collections; offset for small admin tables.
- Whitelist sortable and filterable fields; never interpolate raw SQL.
- Version in the path (`/v1`) or through a media type. Prefer additive changes and deprecate with a timeline.
- Use idempotency keys for unsafe retries.

## Idempotency

```http title="Idempotent create"
POST /api/v1/payments
Idempotency-Key: 5f0c2e1a-...
Content-Type: application/json

{ "orderId": "9001", "amountMinor": 12900 }

HTTP/1.1 201 Created
{ "id": "pay_123", "status": "authorized" }
```

Store the key with a request hash and the response. A replay with the same key and body returns the stored response; a different body returns `409`.

## CORS and rate limits

CORS is enforced by the browser. The server responds to preflight `OPTIONS` requests and declares allowed origins, methods, and headers. Do not use `*` together with credentials.

Rate limits belong at the gateway. Return `X-RateLimit-*` headers and `Retry-After` so clients can back off.

## GraphQL, gRPC, and webhooks

| Style | Strength | Weakness |
| --- | --- | --- |
| REST | Simple, cacheable, universal | Over/under-fetching |
| GraphQL | Client-selected fields, one endpoint | Caching and query-cost control |
| gRPC | Typed, fast, streaming | Browser support and tooling |
| Webhooks | Push events to consumers | Retries, signatures, ordering |

GraphQL needs query depth limits and persisted queries to prevent abuse. gRPC works well for internal service-to-service calls. Webhooks must be signed, retried with backoff, and idempotent.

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

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Cursor pagination | Stable under writes | No random page jumps |
| Path versioning | Obvious and simple | URL churn |
| JWT | Stateless verification | Revocation complexity |
| GraphQL | Flexible queries | Cost control and caching |
| gRPC | Performance and typing | Browser friction |
| Webhooks | Real-time integration | Delivery reliability work |

## Common mistakes

- Using `GET` for state-changing operations.
- Returning `200` for errors.
- Paginating with `OFFSET` on huge tables.
- Trusting client-supplied IDs for authorization.
- Shipping breaking changes without a version or deprecation window.

## Key takeaways

- Model resources and let HTTP methods carry semantics.
- Make errors consistent and actionable.
- Use cursor pagination, idempotency keys, and a versioning policy.
- Publish an OpenAPI or schema contract and test against it.

## Next

Read [Microservices and event-driven architecture](/topics/microservices-and-events) for APIs between services.
