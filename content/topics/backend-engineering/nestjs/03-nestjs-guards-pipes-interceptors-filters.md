---
title: Guards, pipes, interceptors, and filters
summary: Understand the NestJS request pipeline and where authorization, validation, transformation, and error handling belong — with the payout incident that shows what happens when the check runs too late.
difficulty: advanced
catalogTracks: [backend-system-design]
tags: [nestjs, guards, pipes, interceptors, filters, validation, authorization, observability]
objectives:
  - Order the NestJS request pipeline correctly and explain why the order matters
  - Implement a guard, a validation pipe, an interceptor, and an exception filter
  - Choose the right extension point for a cross-cutting concern
  - Register pipeline components so they stay dependency-injection aware
---

## Overview

The production case is a payouts API for a marketplace: `POST /v1/payouts` moves money to a seller, and the endpoint is restricted to `admin` and `finance` roles. The first version of the permission check lived in an interceptor, because an interceptor was the thing that could "wrap the handler":

```ts
// Wrong layer. This runs after the handler has already started.
intercept(context: ExecutionContext, next: CallHandler) {
  const request = context.switchToHttp().getRequest();
  return next.handle().pipe(
    tap(() => {
      if (!["admin", "finance"].includes(request.user?.role)) {
        throw new ForbiddenException("insufficient_role");
      }
    })
  );
}
```

The handler had already written the payout row and published a `payout.requested` event by the time the `tap` ran. The client got a `403`, the money still moved, and the reconciliation job found the mismatch two days later. The fix was a ten-line move into a guard — the request now never reaches the handler.

A second incident came from the opposite direction: the global error handler returned `message: error.stack` in non-production environments, and a staging box pointed at a production read replica. A failing query leaked table names, a fragment of SQL, and an internal hostname into an API response during a security review.

Both incidents are ordering problems, not framework problems. NestJS wraps every controller handler in a pipeline of reusable components:

- **Middleware** runs before routing and has no access to the handler result.
- **Guards** decide whether a request may proceed.
- **Interceptors** wrap the handler and can transform results, measure timing, or map errors.
- **Pipes** transform and validate handler arguments.
- **Exception filters** convert thrown errors into HTTP responses.

Each extension point runs at a different time. Using the wrong one causes duplicated logic, leaked errors, or authorization that runs too late.

## What the pipeline does — and what it does not do

| Extension point | What it is good at |
| --- | --- |
| Middleware | Raw request and response access, request ids, body parsing, cookie sessions, rate limiting with a store |
| Guard | Authentication and coarse authorization before any parsing work |
| Pipe | Validating and transforming one argument into the type the handler declares |
| Interceptor | Response envelopes, timing, caching, timeouts, mapping domain results to transport shapes |
| Exception filter | One error shape for every failure, plus server-side logging with correlation ids |
| `ExecutionContext` | Switching between HTTP, RPC, and WebSocket transports in shared components |
| `Reflector` | Reading route metadata written by custom decorators like `@Roles(...)` |
| `APP_GUARD` / `APP_PIPE` / `APP_INTERCEPTOR` / `APP_FILTER` | Registering globals that can inject dependencies |

| What it does not do | Where the responsibility actually lives |
| --- | --- |
| Object-level authorization for one resource | The service that loads the resource and knows the owner |
| Validate a body because the class exists | A registered `ValidationPipe` |
| Prevent a guard from starting a database query per request | Caching identity earlier, or attaching it in middleware |
| Catch errors thrown in Express middleware | Express error handling, or a Nest filter that wraps only the routed pipeline |
| Give a guard access to the handler's return value | Nothing — the handler has not run yet |
| Serialize an entity safely for you | An explicit response DTO or a serializer interceptor |
| Redact sensitive fields from logs | Your logging interceptor; nothing does it automatically |
| Enforce request size limits | The edge proxy, for example Nginx `client_max_body_size` |
| Retry idempotent work | The caller or a queue consumer, with idempotency keys |
| Map a database error to a 4xx | The service or the filter; a raw driver error is a 500 by default |

> [!INFO]
> The pipeline is per **route handler**, not per request. Middleware runs first, then the router selects a handler, and only then do guards, interceptors, pipes, and filters run — which is why a guard can read `context.getHandler()` metadata for that specific route and an interceptor can see the matched method.

## How the pipeline runs

```mermaid title="Order of execution for one request"
sequenceDiagram
  participant C as Client
  participant MW as Middleware
  participant G as Guard
  participant I as Interceptor
  participant P as Pipe
  participant H as Handler
  participant F as Exception filter
  C->>MW: request
  MW->>G: canActivate
  G-->>F: throw ForbiddenException
  G->>I: allowed
  I->>P: before handler
  P->>H: validated arguments
  H-->>I: return value
  I-->>C: mapped response
  H-->>F: throw HttpException
  F-->>C: error response
```

The practical order is:

1. Middleware
2. Guards
3. Interceptors (pre-handler)
4. Pipes
5. Route handler
6. Interceptors (post-handler)
7. Exception filters, if anything threw

Two consequences follow directly from that order. Guards run before pipes, so an unauthenticated caller never learns which field failed validation. Interceptors wrap pipes and the handler in one observable, so a pipe error surfaces inside the interceptor's `catchError` before any filter shapes the response.

```mermaid title="Choosing the extension point for a concern"
flowchart TD
  Concern[Cross-cutting concern] --> Raw{Needs raw request or response}
  Raw -->|yes| MW[Middleware]
  Raw -->|no| Allow{Decides if the request proceeds}
  Allow -->|yes| G[Guard]
  Allow -->|no| Args{Validates or transforms arguments}
  Args -->|yes| P[Pipe]
  Args -->|no| Wrap{Wraps the result or the timing}
  Wrap -->|yes| I[Interceptor]
  Wrap -->|no| Err[Exception filter]
```

## Guards: authorization

A guard implements `CanActivate` and returns a boolean, a promise, or an observable. Returning `false` produces a `403`; throwing an exception produces that exception.

```ts title="authorize.ts" tab="Express" group="guard" groupTitle="Coarse authorization in both frameworks"
import type { NextFunction, Request, Response } from "express";

export function requireRole(...roles: string[]) {
  return (request: Request, response: Response, next: NextFunction) => {
    const user = (request as Request & { user?: { role: string } }).user;

    if (!user) return response.status(401).json({ error: "unauthenticated" });
    if (!roles.includes(user.role)) {
      return response.status(403).json({ error: "insufficient_role" });
    }

    // Crucially, next() is only called when the check passed, so the handler
    // and its side effects never start.
    return next();
  };
}

app.post("/payouts", requireRole("admin", "finance"), createPayout);
```

```ts title="roles.guard.ts" tab="NestJS" group="guard"
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

export const ROLES_KEY = "roles";
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // Method metadata wins over the controller's; read both sources.
    const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // A public route carries no roles metadata and passes straight through.
    if (!required?.length) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // No identity and not enough permission are different answers.
    if (!user) throw new UnauthorizedException("authentication_required");
    if (!required.includes(user.role)) {
      throw new ForbiddenException("insufficient_role");
    }
    return true;
  }
}

// Used per route, next to the handler it protects.
@Roles("admin", "finance")
@Post("payouts")
createPayout(@Body() body: CreatePayoutDto) {
  return this.payouts.create(body);
}
```

The Express version is a chain element that must call `next()`; the Nest version is a class the container instantiates, so it can inject `Reflector`, a cache client, or a policy engine. That is the reason to prefer a guard over middleware for anything role-based: metadata, DI, and a per-route decision.

Guards are the right place for authentication and coarse authorization. Object-level authorization still belongs in the service that loads the object, because the guard usually does not know the resource owner — and a guard that loads an order to find out turns every request into an extra query.

> [!WARNING]
> A guard that throws `ForbiddenException` for a missing user turns every unauthenticated request into a 403, which hides an expired-token problem behind an authorization problem. Throw `UnauthorizedException` when there is no identity and `ForbiddenException` when the identity is known but not allowed, so dashboards and clients can react correctly.

## Pipes: validation and transformation

Pipes run **after** guards and before the handler. They receive the raw argument and return the value the handler should see.

```ts title="routes/users.ts" tab="Express + zod" group="validation" groupTitle="Validating a request body in both frameworks"
import { z } from "zod";
import type { RequestHandler } from "express";

const createUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  role: z.enum(["member", "admin"]).optional(),
});

export const validateCreateUser: RequestHandler = (request, response, next) => {
  const result = createUserSchema.safeParse(request.body);

  if (!result.success) {
    return response.status(422).json({
      error: "validation_failed",
      fields: result.error.flatten().fieldErrors,
    });
  }

  // The validated value replaces the raw body; the handler never sees junk.
  request.body = result.data;
  return next();
};
```

```ts title="users/dto/create-user.dto.ts" tab="NestJS + class-validator" group="validation"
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

// main.ts or a CoreModule provider: register the pipe once, globally.
app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
    errorHttpStatusCode: 422,
  })
);
```

- `whitelist` removes unknown properties.
- `forbidNonWhitelisted` rejects them instead of silently dropping, which catches client bugs early.
- `transform` creates class instances and converts query strings when combined with `@Type`.
- `errorHttpStatusCode` chooses `400` (the default) or `422`; pick one and use it everywhere.
- Use `ParseIntPipe`, `ParseUUIDPipe`, or custom pipes for parameters.

Because guards run first, an unauthenticated user learns nothing about validation details.

A `ValidationPipe` is not magic: it needs `class-validator` and `class-transformer` installed, a class type on the parameter, and `emitDecoratorMetadata` enabled. A `@Body() body: { name: string }` object literal is validated as `Object`, so every decorator is skipped — that is the most common "validation is not running" report.

## Interceptors: wrapping the handler

An interceptor implements `NestInterceptor` and receives an `Observable` of the handler result. It can map data, measure timing, add headers, or convert errors.

```ts title="logging.interceptor.ts" tab="Bad" group="interceptor" groupTitle="A logging interceptor under production traffic"
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { Observable } from "rxjs";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest();

    // Logs passwords, bearer tokens, and card numbers into a shared index,
    // and stringifies the body of every response on the hot path.
    console.log(request.method, request.url, JSON.stringify(request.body));

    return next.handle();
  }
}
```

```ts title="logging.interceptor.ts" tab="Production" group="interceptor"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from "@nestjs/common";
import { Observable, catchError, tap, throwError } from "rxjs";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(LoggingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest();
    const started = Date.now();

    // Route template, not the raw URL: no ids, no query strings with PII.
    const route = `${request.method} ${request.route?.path ?? request.url}`;

    return next.handle().pipe(
      tap(() => {
        this.logger.log({
          route,
          status: http.getResponse().statusCode,
          durationMs: Date.now() - started,
          requestId: request.id,
        });
      }),
      catchError((error: unknown) => {
        // Log metadata here; the exception filter logs the error itself.
        this.logger.warn({
          route,
          durationMs: Date.now() - started,
          requestId: request.id,
        });
        return throwError(() => error);
      })
    );
  }
}
```

Use interceptors for:

- response envelopes (`{ data, meta }`)
- timing and metrics
- caching
- mapping domain results to transport shapes
- timeouts around slow downstream calls, mapped to a `504`:

```ts
import { GatewayTimeoutException } from "@nestjs/common";
import { TimeoutError, catchError, throwError, timeout } from "rxjs";

return next.handle().pipe(
  timeout({ each: 5_000 }),
  catchError((error) =>
    error instanceof TimeoutError
      ? throwError(() => new GatewayTimeoutException("upstream_timeout"))
      : throwError(() => error)
  )
);
```

Do not use an interceptor to perform authorization. It runs after guards for a reason, and its stream starts the handler.

> [!WARNING]
> `timeout` cancels the observable, not the work behind it. If a handler has already sent a payment request, a 5-second timeout returns a `504` while the payment still completes. Timeouts belong at the boundary of side-effecting calls, together with an idempotency key, not wrapped blindly around a handler that writes.

## Exception filters: consistent errors

Nest has a default filter that turns `HttpException` into a JSON response. A custom filter lets you shape every error consistently and keep the stack trace on the server.

```ts title="cats.controller.ts" tab="Default" group="errors" groupTitle="Error responses: Nest default versus a production filter"
// Without a custom filter, Nest maps HttpException to its own body and wraps
// anything else in a generic 500.
@Get(":id")
findOne(@Param("id", ParseIntPipe) id: number) {
  return this.catsService.findOne(id); // throws NotFoundException
}

// GET /cats/42
// { "statusCode": 404, "message": "Cat 42 not found", "error": "Not Found" }
// GET /cats/42 when the query fails
// { "statusCode": 500, "message": "Internal server error" }
```

```ts title="http-exception.filter.ts" tab="Production" group="errors"
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse();
    const request = http.getRequest();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const message =
      exception instanceof HttpException
        ? exception.getResponse()
        : "internal_error";

    // Stack traces, SQL, and hostnames go to the log; the client gets an id.
    if (status >= 500) {
      this.logger.error(
        { requestId: request.id, path: request.url },
        exception instanceof Error ? exception.stack : String(exception)
      );
    }

    response.status(status).json({
      error: message,
      path: request.url,
      requestId: request.id,
      timestamp: new Date().toISOString(),
    });
  }
}
```

Register it globally with `app.useGlobalFilters(new AllExceptionsFilter())` or as an `APP_FILTER` provider so dependency injection works. The difference is not cosmetic: `new AllExceptionsFilter()` cannot inject a logger, a metrics client, or a config service, and in a test the global instance is invisible to the module.

```ts title="main.ts" tab="Manual registration" group="register" groupTitle="Registering a global filter with and without DI"
const app = await NestFactory.create(AppModule);

// Works, but this instance has no module context: no injected dependencies,
// and Test.createTestingModule cannot override it.
app.useGlobalFilters(new AllExceptionsFilter());
```

```ts title="core/core.module.ts" tab="DI-aware registration" group="register"
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { AllExceptionsFilter } from "./all-exceptions.filter.js";
import { LoggingInterceptor } from "./logging.interceptor.js";
import { RolesGuard } from "../auth/roles.guard.js";

@Module({
  providers: [
    // Registered as providers, so the container constructs them and tests
    // can override them like any other dependency.
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        errorHttpStatusCode: 422,
      }),
    },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class CoreModule {}
```

One detail worth knowing before you rely on a global filter: it covers the routed pipeline — middleware, guards, interceptors, pipes, and the handler — but not errors thrown inside Express middleware registered before Nest's router. Those need Express error handling or a wrapper.

`request.id` in the filter is your own convention: a request-id middleware reads `X-Request-ID` from the proxy, generates one when it is absent, and stores it on the request. The same value goes into the log line, the error response, and the trace, which is what makes a `500` report from a customer actionable. When Nginx is in front, `$request_id` is already generated at the edge — see [Nginx in production](/topics/nginx-in-production).

## Production notes

- Register `ValidationPipe` globally. Per-route validation drifts, and the route that forgets it is the one in the incident.
- Keep guards fast. A guard that calls a database on every request is a latency source; cache the identity lookup or attach identity in authentication middleware.
- Use `APP_GUARD`, `APP_PIPE`, `APP_INTERCEPTOR`, and `APP_FILTER` providers when the component needs dependencies. Passing `new` to `useGlobal*` bypasses the container.
- Prefer authentication at the edge plus a coarse guard, and keep object-level authorization in the service that loads the object.
- Never log raw bodies containing passwords, tokens, or personal data in interceptors. Log route templates and request ids.
- Ensure exception filters do not leak stack traces in production, and log them with the same request id the client receives.
- Set request size limits at the proxy. A 20 MB JSON body reaches the pipe before validation rejects it, and parsing it is work you cannot undo.
- Map expected domain failures to `HttpException` in the service — `ConflictException`, `UnprocessableEntityException` — so the filter does not need a lookup table of error classes.
- Test the order: an unauthorized request should return `401`/`403` and never reveal validation errors.
- Test the error shape. Clients and dashboards depend on `requestId` and the status code, and a filter change is a breaking API change.
- Keep one error shape across services. A second filter with a different envelope turns every client into a switch statement.

## Bottlenecks

- **Per-request identity lookups in guards.** A session or permission query per request doubles database traffic and adds its latency to every route. The signal is guard time dominating handler time.
- **`ValidationPipe` on large payloads.** `class-transformer` walks the whole body, and `enableImplicitConversion` adds per-property coercion. A 5 MB bulk endpoint can spend more time validating than doing the work.
- **Interceptors that buffer.** An envelope interceptor that collects the entire response into memory before emitting defeats streaming and raises heap use with response size.
- **Serialization cost in interceptors.** Mapping every entity field by hand in an interceptor is CPU per request; a serializer with a cache, or a projection in the query, is cheaper.
- **Reflector lookups on a hot path.** `getAllAndOverride` is a metadata read, but it is per request per guard; keeping the number of global guards small matters more than micro-optimising it.
- **Synchronous logging.** A `console.log` or blocking transport in a logging interceptor serializes the event loop; the p99 grows with log volume, not with request complexity.
- **Global filters that reformat everything.** Stringifying large error objects, or attaching stack traces to every response before redaction, wastes memory under a burst of failures.
- **RxJS operator chains.** Each interceptor adds subscription work; ten global interceptors is ten operator chains around every handler.

## Trade-offs

| Extension point or choice | Strength | Cost |
| --- | --- | --- |
| Middleware | Raw access, earliest possible rejection | No handler context or return value |
| Guard | Early authorization with metadata and DI | No access to the handler result or the loaded resource |
| Pipe | Typed validation, one declaration per DTO | Runs after guards and per argument |
| Interceptor | Result mapping, timing, timeouts | Easy to overuse for business logic; side effects already started |
| Exception filter | One consistent error shape | Catches after the fact; cannot undo work |
| Global registration via `APP_*` | DI-aware, test-overridable | One more provider in the graph |
| Manual `useGlobal*` | Obvious and quick | No injected dependencies, invisible to tests |
| Global guard for every route | Uniform policy | Every route pays for it, including public ones |
| `whitelist` plus `forbidNonWhitelisted` | Rejects junk early, protects the ORM | Clients that send extra fields break on deploy |
| Error envelope with `requestId` | Debuggable incidents | A contract to keep stable |

## Common mistakes

- Doing authorization in an interceptor, after the handler may already have started side effects.
- Using `useGlobalPipes(new ValidationPipe())` when the pipe needs injected dependencies.
- Forgetting `transform: true`, then wondering why DTO properties are missing methods.
- Typing a body as a plain object literal, so `ValidationPipe` silently skips every decorator.
- Throwing plain `Error` objects and expecting a useful 4xx response.
- Logging the full request body in a global interceptor.
- Assuming guards can see the handler's return value. They cannot.
- Returning `undefined` from a guard and treating it as an allow; only `true` passes.
- Letting a guard load the resource, then loading it again in the handler.
- Returning `403` for a missing identity instead of `401`, so clients cannot tell what to do.
- Catching everything in a global filter and returning `200` with an error body.
- Leaving stack traces in the response because `NODE_ENV` was not set in that environment.

## Metrics to watch

- **Pipeline time split**: guard, interceptor pre, handler, interceptor post, filter — measured at each stage on a sample of routes.
- **Validation rejection rate and top failing fields**. A spike after a client release is a contract change, not an attack.
- **`401` versus `403` counts by route**. A `403` spike on a route that used to be `200` usually means a role or claim change.
- **`5xx` rate with `requestId`**, and the ratio of filtered errors that map to no known domain error.
- **Interceptors and guards registered globally**, and their p95 contribution per request.
- **Request body size distribution** on validated endpoints, to catch the payloads that make validation expensive.
- **Timeouts emitted by the timeout interceptor**, which are cancellations, not completed work.
- **Error-shape contract tests** in CI: a snapshot of one `4xx` and one `5xx` body.

## Key takeaways

- The order is middleware → guards → interceptors → pipes → handler → interceptors → filters.
- Guards authorize, pipes validate and transform arguments, interceptors wrap results, filters shape errors.
- Authorization that runs after the handler is not authorization. The side effects have already happened.
- Global components should be DI-aware providers when they need dependencies.
- Authorization belongs before parsing details; object-level checks belong in services.
- A `ValidationPipe` needs a class type, the right packages, and emitted metadata to do anything.
- Error responses are part of your API contract: keep one shape, include a request id, and never leak stacks.

## Next

Continue with [configuration and testing](/topics/nestjs-configuration-and-testing) to make the pipeline verifiable and production-ready.
