---
title: Project structure and API validation
summary: Lay out an Express codebase that scales, and validate requests at the boundary with typed schemas.
difficulty: intermediate
topic: how-do-you-implement-api-validation
catalogTracks: [backend-system-design]
tags: [express, validation, architecture, zod]
objectives:
  - Separate transport, validation, business logic, and data access
  - Validate request bodies, params, and queries with one schema
  - Map validation failures to a consistent API error shape
---

## Overview

Express does not prescribe a project structure. A large codebase needs one anyway. The reliable pattern is a small set of layers with one direction of dependency:

1. **Routes** declare HTTP paths and middleware.
2. **Controllers** translate HTTP input and output.
3. **Services** implement business rules and transactions.
4. **Repositories** talk to the database or external APIs.
5. **Schemas** describe and validate the boundary.

Validation belongs at the boundary. Once a value reaches a service, it should already be typed and trustworthy.

## Why it matters

A flat `app.js` with fifty routes becomes impossible to test or change safely. Mixing validation with business logic creates handlers that are 200 lines long and produce different error shapes for every endpoint.

A consistent boundary gives you:

- one error format across the API
- reusable schemas for create/update/patch
- services that can be unit-tested without HTTP
- a clear place for authorization and transactions

## Where validation runs

```mermaid title="Validation happens before business logic"
flowchart LR
  REQ[Request] --> ROUTE[Route]
  ROUTE --> SCHEMA{Schema valid?}
  SCHEMA -- no --> ERR[422 response\nfield errors]
  SCHEMA -- yes --> CTRL[Controller]
  CTRL --> SVC[Service]
  SVC --> REPO[Repository]
  REPO --> DB[(Database)]
```

Validate all three inputs: `params`, `query`, and `body`. A missing schema for `:id` lets `"abc"` reach the database and become a 500 instead of a 400.

## Suggested layout

```text title="src/"
src/
  app.ts                 # express app, global middleware
  server.ts              # listen / graceful shutdown
  config.ts              # environment parsing
  routes/
    users.route.ts
  controllers/
    users.controller.ts
  services/
    users.service.ts
  repositories/
    users.repository.ts
  schemas/
    users.schema.ts
  middleware/
    validate.ts
    error-handler.ts
  errors/
    app-error.ts
  db/
    client.ts
```

The names are less important than the direction: routes know controllers, controllers know services, services know repositories. Repositories never import Express.

## Typed validation with Zod

```ts title="schemas/users.schema.ts"
import { z } from "zod";

export const userIdSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const listUsersSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
});

export const createUserSchema = z.object({
  email: z.string().trim().email(),
  name: z.string().trim().min(2).max(80),
  role: z.enum(["member", "admin"]).default("member"),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
```

`z.coerce` is appropriate for query strings, which arrive as strings. Do not apply coercion blindly to bodies; explicit schemas are easier to audit.

### A small validation middleware

```ts title="middleware/validate.ts"
import type { RequestHandler } from "express";
import type { ZodTypeAny } from "zod";

type Source = "body" | "params" | "query";

export function validate(source: Source, schema: ZodTypeAny): RequestHandler {
  return (request, response, next) => {
    const result = schema.safeParse(request[source]);

    if (!result.success) {
      response.status(422).json({
        error: "validation_failed",
        fields: result.error.flatten().fieldErrors,
      });
      return;
    }

    request[source] = result.data;
    next();
  };
}
```

Replacing `request.body` with the parsed value removes unknown keys when the schema uses the default object mode, preventing accidental mass assignment.

### Route, controller, service

```ts title="routes/users.route.ts"
import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { createUserSchema, listUsersSchema, userIdSchema } from "../schemas/users.schema.js";
import { createUser, getUser, listUsers } from "../controllers/users.controller.js";

export const usersRouter = Router();

usersRouter.get("/", validate("query", listUsersSchema), listUsers);
usersRouter.get("/:id", validate("params", userIdSchema), getUser);
usersRouter.post("/", validate("body", createUserSchema), createUser);
```

```ts title="controllers/users.controller.ts"
import type { RequestHandler } from "express";
import { createUser as createUserService } from "../services/users.service.js";

export const createUser: RequestHandler = async (request, response, next) => {
  try {
    const user = await createUserService(request.body);
    response.status(201).json({ data: user });
  } catch (error) {
    next(error);
  }
};
```

```ts title="services/users.service.ts"
import type { CreateUserInput } from "../schemas/users.schema.js";

export async function createUser(input: CreateUserInput) {
  const existing = await usersRepository.findByEmail(input.email);
  if (existing) throw new AppError(409, "email_already_registered");

  return usersRepository.insert(input);
}
```

The service receives a value that has already been validated and typed. It does not parse HTTP concerns.

## Consistent error responses

Pick one shape and document it:

```json title="422 response"
{
  "error": "validation_failed",
  "fields": {
    "email": ["Invalid email"],
    "name": ["String must contain at least 2 character(s)"]
  }
}
```

Map domain errors in the central error handler:

| Error | Status | Client message |
| --- | --- | --- |
| `AppError(409, "email_already_registered")` | 409 | Stable code + safe message |
| Invalid schema | 422 | Field-level details |
| Unexpected exception | 500 | Generic message + request id |

Never forward raw database errors. They leak schema details and are not stable API contracts.

## Production notes

- Validate environment variables at startup with the same schema approach; fail fast on missing secrets.
- Put authorization checks in the service layer, close to the data they protect. A route guard is not enough for object-level access.
- Use pagination schemas with hard maximums. Unbounded `limit` is a denial-of-service vector.
- Return a request id in error responses and logs, so support can correlate a client report.
- Test schemas directly. They are cheap to test and prevent a large class of bugs.
- Keep controllers thin; if a controller contains business rules, move them to a service.

## Trade-offs

| Decision | Benefit | Cost |
| --- | --- | --- |
| Zod at the boundary | Runtime safety plus inferred types | Schema duplication with database types |
| Layered structure | Testability and clear ownership | More files and indirection |
| Framework validation (NestJS pipes) | Built-in integration | Less explicit control |
| Hand-written validators | No dependency | Repetition and drift |

## Common mistakes

- Validating only the body and trusting `params` and `query`.
- Parsing numbers with `parseInt` without checking `NaN` and range.
- Returning `400` for every validation failure without field details.
- Letting unknown body fields flow into the database update.
- Putting validation in the service, where it runs after side effects have started.
- Forgetting that query values can be arrays (`?tag=a&tag=b`).

## Key takeaways

- Validate every external input at the boundary.
- One schema produces both runtime validation and TypeScript types.
- Controllers translate; services decide; repositories persist.
- Consistent errors are part of the API contract.

## Next

If you want the same layering with more built-in conventions, continue with [NestJS modules, controllers, and providers](/topics/nestjs-modules-controllers-providers).
