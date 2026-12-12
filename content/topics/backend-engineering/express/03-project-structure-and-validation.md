---
title: Project structure and API validation
summary: Lay out an Express codebase that scales, and validate requests at the boundary with typed schemas — layering rules, Zod middleware, error shapes, the same boundary in NestJS pipes, and the database constraints that validation cannot replace.
difficulty: intermediate
topic: how-do-you-implement-api-validation
catalogTracks: [backend-system-design]
tags: [express, validation, architecture, zod, nestjs, typescript, api]
objectives:
  - Separate transport, validation, business logic, and data access
  - Validate request bodies, params, and queries with one schema per boundary
  - Map validation failures to a consistent API error shape
  - Enforce invariants that schemas cannot, using database constraints
  - Compare Express plus Zod with NestJS pipes and class-validator DTOs
---

## Overview

Express does not prescribe a project structure. A large codebase needs one anyway. The reliable pattern is a small set of layers with one direction of dependency:

1. **Routes** declare HTTP paths and middleware.
2. **Controllers** translate HTTP input and output.
3. **Services** implement business rules and transactions.
4. **Repositories** talk to the database or external APIs.
5. **Schemas** describe and validate the boundary.

Validation belongs at the boundary. Once a value reaches a service, it should already be typed and trustworthy.

The scenario is the accounts service behind `api.shop.example.com`: sixty-one endpoints, four teams committing to the same repository, and a `users` table that stores `role` because the admin console reads it. Three incidents from that service set the rules below.

- **Mass assignment.** `PATCH /users/:id` passed `request.body` straight into the repository, and the update schema left `role` optional, so a mobile client sent `{"role": "admin"}` and was promoted. The endpoint had validation; it just did not validate the right set of fields for that operation.
- **A 500 where a 400 belonged.** `GET /users/abc` reached PostgreSQL and returned `invalid input syntax for type integer: "abc"` with the column name in the response body. `params` had no schema at all.
- **A check that was not a constraint.** The service called `findByEmail` and then inserted. Two concurrent signups with the same address both passed the check, and one of them became a 500 on the unique index. The schema was correct; the invariant was enforced in the wrong place.

## What boundary validation does — and what it does not do

| Boundary validation does | Why it belongs there |
| --- | --- |
| Rejects malformed input before any business logic runs | The service never sees a value it cannot trust |
| Produces one error shape for every endpoint | Clients can render field errors without per-route code |
| Converts transport types, such as query strings to numbers | `?page=2` arrives as a string, not a number |
| Removes unknown keys before they reach a write | Blocks mass assignment without a code review |
| Derives TypeScript types from the same schema | The runtime check and the compile-time type cannot drift |
| Documents the contract in one file per resource | Reviewers see accepted fields in a single diff |
| Fails fast on missing configuration | A bad environment stops the boot, not the first request |

| Boundary validation does not do by itself | Use instead |
| --- | --- |
| Object-level authorization | A policy check in the service, after loading the row |
| Uniqueness or referential integrity | Database constraints: `UNIQUE`, `FOREIGN KEY`, `CHECK` |
| Business rules that need other rows or state | Service logic inside a transaction |
| Schema evolution for existing clients | Versioned fields, defaults, and deprecation windows |
| Output shape guarantees | A serializer or response schema, not the input schema |
| Protection from payload flooding | A body limit, a proxy limit, and an edge rate limit |
| Deep semantic checks, such as tax rules | Domain validation in the service, tested directly |
| Type safety inside SQL | Parameterized queries and column types |

> [!INFO]
> A schema is a **trust boundary**, not a form of defense in depth. It defines what your service will accept from a client. It does not define what the database will accept from any writer, including a migration script, a background job, or a second service. Both layers are necessary, and they should agree.

## How it works

"Validation" is three operations that are easy to conflate, and each one fails differently:

1. **Parse.** Turn the wire format into a value. `express.json()` decodes the body into an object; path params and query strings stay strings no matter what the client intended.
2. **Validate and coerce.** Check shape, ranges, and enums, then convert to the type the domain wants: `"42"` becomes `42`, `"member"` must be one of two literals, a missing `limit` becomes the default.
3. **Replace.** Put the trusted, typed value where the rest of the request reads it, so nothing downstream parses the same input again.

A schema library performs all three in one call. `schema.parse(input)` returns the output value or throws a `ZodError`; `schema.safeParse(input)` returns `{ success: true, data }` or `{ success: false, error }`. The error is a tree of issues, each with a `path` array and a `message`. That structure is the reason `flatten().fieldErrors` maps so directly onto a form: it groups issues by their first path segment, which is exactly the field name a client sent.

Order inside the request matters as much as the schema content:

| Position | Middleware | Why there |
| --- | --- | --- |
| 1 | Body parser with a size limit | Nothing can validate a body that was never parsed |
| 2 | Request id and logging | A rejected request should still be traceable |
| 3 | Authentication | Reject anonymous traffic before spending CPU on schemas |
| 4 | Schema validation | Produces the typed values authorization needs |
| 5 | Authorization | Needs a validated id and the loaded row |
| 6 | Controller and service | Receives only trustworthy input |

Validation runs once, at the edge of the process. If a service validates again "just in case", the same input is parsed twice, the two schemas drift, and a change in one produces a failure that points at the wrong layer.

### Where validation runs

```mermaid title="Validation happens before business logic"
flowchart LR
  REQ[Request] --> ROUTE[Route]
  ROUTE --> SCHEMA{Schema valid}
  SCHEMA -- no --> ERR[422 response with field errors]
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

That dependency direction is the whole point of the layout. An import that points backwards — a repository importing a controller, a service importing `express` types for a response — is the first sign that a layer is doing two jobs.

```mermaid title="Allowed dependency direction"
flowchart TD
  ROUTES[Routes] --> CTRL[Controllers]
  CTRL --> SVC[Services]
  SVC --> REPO[Repositories]
  SVC --> SCHEMAS[Schemas and types]
  CTRL --> SCHEMAS
  REPO --> DB[(Database client)]
  ERRORS[AppError] --> SVC
  ERRORS --> CTRL
```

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

Three details make the difference between a schema that works and one that holds:

- **`z.infer` gives the output type**, after parsing. If you need the shape a client must send, use `z.input<typeof schema>`; the two differ wherever you apply a default or a transform.
- **Object mode strips unknown keys by default.** That is what stops mass assignment, and it means `request.body` after parsing contains only declared fields.
- **`.strict()` inverts that behavior** and rejects unknown keys with a validation error instead of silently dropping them. Choose deliberately: untrusted public APIs often prefer rejection so a typo is visible, while forward-compatible clients prefer silently ignoring new fields.

For updates, do not reuse the create schema. A `PATCH` needs every field optional plus an explicit allowlist of what may change, and a separate schema for the privileged fields an admin may set.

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

> [!WARNING]
> Assigning back to `request.params` and `request.query` is not portable. `request.query` is computed by a getter rather than stored, and `request.params` is re-created when a request enters another mounted router. If the parsed value must survive, attach it to `response.locals.validated` (or a typed `request.validated`) and read it from there instead of relying on the original property.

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

That `findByEmail` check is a fast, friendly path, not the guarantee. Two concurrent requests can both pass it, so the repository must also translate the database's unique violation into the same domain error:

```ts title="repositories/users.repository.ts"
// Imported by the service as usersRepository.insert, next to findByEmail.
export async function insert(input: CreateUserInput) {
  try {
    const { rows } = await pool.query(
      "INSERT INTO users (email, name, role) VALUES ($1, $2, $3) RETURNING id, email, name, role",
      [input.email, input.name, input.role],
    );
    return rows[0];
  } catch (error) {
    // 23505 unique_violation: the constraint, not the check, is the truth.
    const code = (error as { code?: string }).code;
    if (code === "23505") throw new AppError(409, "email_already_registered");
    throw error;
  }
}
```

The same boundary looks different in NestJS: the pipe validates and transforms, and the DTO is the schema. The behavior is equivalent, but the framework owns the wiring. The Express tabs below use the async wrapper from the middleware lesson: `const asyncHandler = (handler) => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);`

```ts tab="Express + Zod" group="validation" groupTitle="One request boundary in both frameworks"
// Reusable per-source middleware, composed in the route chain.
usersRouter.post(
  "/",
  validate("body", createUserSchema),
  asyncHandler(createUser),
);
```

```ts tab="NestJS pipe" group="validation"
// dto/create-user.dto.ts
import { IsEmail, IsIn, IsOptional, IsString, Length } from "class-validator";

export class CreateUserDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(2, 80)
  name!: string;

  @IsOptional()
  @IsIn(["member", "admin"])
  role?: "member" | "admin";
}

// main.ts: strip unknown keys and reject extras.
app.useGlobalPipes(
  new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
);
```

```ts tab="NestJS controller" group="validation"
import { Body, Controller, Post } from "@nestjs/common";
import { CreateUserDto } from "./dto/create-user.dto";
import { UsersService } from "./users.service";

@Controller("users")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  create(@Body() input: CreateUserDto) {
    return this.usersService.create(input);
  }
}
```

The layering is also expressible in both. Express needs the folders and a discipline about imports; NestJS encodes the same graph in module metadata, which the framework wires at boot.

```ts tab="Express" group="structure" groupTitle="The same layers in both frameworks"
// routes/users.route.ts: only paths and middleware.
usersRouter.post("/", validate("body", createUserSchema), asyncHandler(createUser));

// controllers/users.controller.ts: HTTP in, HTTP out.
export const createUser: RequestHandler = async (request, response, next) => {
  try {
    const user = await usersService.create(request.body);
    response.status(201).json({ data: user });
  } catch (error) {
    next(error);
  }
};

// services/users.service.ts: rules and transactions, no express import.
export async function create(input: CreateUserInput) {
  return usersRepository.insert(input);
}
```

```ts tab="NestJS" group="structure"
// users.module.ts declares the graph once.
@Module({
  controllers: [UsersController],
  providers: [UsersService, UsersRepository],
  exports: [UsersService],
})
export class UsersModule {}

// users.service.ts receives its dependency instead of importing a singleton.
@Injectable()
export class UsersService {
  constructor(private readonly users: UsersRepository) {}

  create(input: CreateUserDto) {
    return this.users.insert(input);
  }
}
```

Configuration deserves the same treatment as request bodies: it is external input, and a missing variable should fail the boot rather than the first request that needs it.

```ts tab="Express" group="config" groupTitle="Validating the environment at startup"
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
});

export const config = envSchema.parse(process.env);
// Throws at import time and stops the process before it accepts traffic.
```

```ts tab="NestJS" group="config"
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import * as Joi from "joi";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: Joi.object({
        NODE_ENV: Joi.string().valid("development", "test", "production").default("development"),
        PORT: Joi.number().port().default(3000),
        DATABASE_URL: Joi.string().uri().required(),
        JWT_SECRET: Joi.string().min(32).required(),
      }),
    }),
  ],
})
export class AppModule {}
```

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

Two conventions keep the shape useful. First, `error` is a machine-readable code, not a sentence, so clients can branch on it and translate it. Second, `fields` maps a field path to an array of messages, which is exactly what `flatten().fieldErrors` produces and what form libraries expect.

## Production notes

- Validate environment variables at startup with the same schema approach; fail fast on missing secrets.
- Put authorization checks in the service layer, close to the data they protect. A route guard is not enough for object-level access.
- Use pagination schemas with hard maximums. Unbounded `limit` is a denial-of-service vector.
- Return a request id in error responses and logs, so support can correlate a client report.
- Test schemas directly. They are cheap to test and prevent a large class of bugs.
- Keep controllers thin; if a controller contains business rules, move them to a service.

Further practices that survive contact with a growing codebase:

- Validate `params` and `query` as strictly as `body`. A missing `params` schema is the most common source of 500s in an otherwise well-validated API.
- Reject unknown keys on public write endpoints, and strip them on internal ones. Silent stripping on a privileged field is how the mass-assignment incident happens.
- Keep one schema per operation, not one per resource. `createUser`, `updateUser`, and `adminUpdateUser` accept different fields and should be different files or at least different exports.
- Never build SQL by concatenating validated strings. Validation narrows the input; parameterized queries are what make injection impossible.
- Validate third-party API responses too. An upstream that starts returning `null` for a required field is an input validation problem on your side of the wire.
- Put the coercion at the edge only. Once a value is inside the service, a `number` should already be a number; a service that re-parses strings has two boundaries and no owner.

## Bottlenecks

- **Per-request validation cost.** Zod parsing is fast but not free; a deeply nested schema on a high-volume endpoint shows up as CPU on the event loop. Measure before optimizing, and cache compiled schema objects rather than rebuilding them per request.
- **Large bodies.** Parsing and validating a 512 KB payload costs orders of magnitude more than a 2 KB one. Body limits are a latency control as much as a security control.
- **Extra database round trips for uniqueness.** A `findByEmail` before every insert doubles write round trips. Let the unique index do the work and map the violation.
- **Unbounded list endpoints.** A `limit` schema with no maximum, or a default of 1000, pushes load into the database and the serializer at the same time.
- **N+1 queries hiding behind a thin service.** Layering does not prevent a service from calling a repository inside a loop. Watch query counts per request, not just latency.
- **Missing index under a validated filter.** A perfectly validated `search` parameter still does a sequential scan if no index matches it.
- **Application-level checks that scale with rows.** `findByEmail` is fine; `findAllThenFilterInMemory` is a service that will fall over at a million users.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Zod at the boundary | Runtime safety plus inferred types | Schema duplication with database types |
| Layered structure | Testability and clear ownership | More files and indirection |
| Framework validation (NestJS pipes) | Built-in integration and less glue code | Less explicit control over error shape |
| Hand-written validators | No dependency | Repetition and drift |
| Strip unknown keys | Forward compatible, no mass assignment | A client typo is silently ignored |
| Reject unknown keys | Loud contract violations | Breaks clients that add fields early |
| Database constraints | Correct under concurrency | Errors must be mapped to domain codes |

## Common mistakes

- Validating only the body and trusting `params` and `query`.
- Parsing numbers with `parseInt` without checking `NaN` and range.
- Returning `400` for every validation failure without field details.
- Letting unknown body fields flow into the database update.
- Putting validation in the service, where it runs after side effects have started.
- Forgetting that query values can be arrays (`?tag=a&tag=b`).
- Reusing the create schema for updates, so a client can set `role` or `id`.
- Enforcing uniqueness with a `find` instead of a `UNIQUE` constraint.
- Validating `limit` but not the page depth, then sorting an unindexed column.
- Catching a validation error and returning 500 because the error was not mapped.
- Importing `express` into a repository to read a header, which reverses the dependency direction.

## Metrics to watch

- 422 rate per route and per field, which shows where clients are guessing the contract.
- 400 rate from body-parser failures, which usually means a client is sending malformed JSON or the wrong content type.
- 500 rate on routes with `params`, which is the signature of a missing params schema.
- Validation duration as part of request latency, sampled by route.
- Database constraint violations, split by constraint name; a rising unique violation rate with a stable error rate means the friendly check is doing all the work.
- Request body size distribution and the count of requests rejected by the body limit.
- Query count and query time per request, to catch N+1 regressions hidden behind a clean layering.
- Boot failures caused by environment validation, which should be caught in CI, not in production.

## Key takeaways

- Validate every external input at the boundary.
- One schema produces both runtime validation and TypeScript types.
- Controllers translate; services decide; repositories persist.
- Consistent errors are part of the API contract.
- Schemas define what you accept; constraints define what can exist. You need both.
- Uniqueness enforced by a `find` is a race, not a rule.

## Next

If you want the same layering with more built-in conventions, continue with [NestJS modules, controllers, and providers](/topics/nestjs-modules-controllers-providers).
