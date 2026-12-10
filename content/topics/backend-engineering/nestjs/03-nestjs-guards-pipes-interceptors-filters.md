---
title: Guards, pipes, interceptors, and filters
summary: Understand the NestJS request pipeline and where authorization, validation, transformation, and error handling belong.
difficulty: advanced
catalogTracks: [backend-system-design]
tags: [nestjs, guards, pipes, interceptors, filters]
objectives:
  - Order the NestJS request pipeline correctly
  - Implement a guard, a validation pipe, an interceptor, and an exception filter
  - Choose the right extension point for a cross-cutting concern
---

## Overview

NestJS wraps every controller handler in a pipeline of reusable components:

- **Middleware** runs before routing and has no access to the handler result.
- **Guards** decide whether a request may proceed.
- **Interceptors** wrap the handler and can transform results, measure timing, or map errors.
- **Pipes** transform and validate handler arguments.
- **Exception filters** convert thrown errors into HTTP responses.

Each extension point runs at a different time. Using the wrong one causes duplicated logic, leaked errors, or authorization that runs too late.

## Why it matters

Most NestJS interview questions are really about ordering:

- Should authorization run before or after validation?
- Why does a global pipe not apply to a guard's dependencies?
- Why does an interceptor see the handler's return value but a guard does not?
- Where do you log a failed request without logging sensitive body fields?

Knowing the order lets you answer those questions precisely.

## The pipeline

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

## Guards: authorization

A guard implements `CanActivate` and returns a boolean, a promise, or an observable. Returning `false` produces a `403`; throwing an exception produces that exception.

```ts title="roles.guard.ts"
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ROLES_KEY } from "./roles.decorator.js";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!required?.length) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user || !required.includes(user.role)) {
      throw new ForbiddenException("insufficient_role");
    }
    return true;
  }
}
```

```ts title="roles.decorator.ts"
import { SetMetadata } from "@nestjs/common";

export const ROLES_KEY = "roles";
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
```

Guards are the right place for authentication and coarse authorization. Object-level authorization still belongs in the service that loads the object, because the guard usually does not know the resource owner.

## Pipes: validation and transformation

Pipes run **after** guards and before the handler. They receive the raw argument and return the value the handler should see.

```ts title="create-user.dto.ts"
import { IsEmail, IsOptional, IsString, Length } from "class-validator";

export class CreateUserDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(2, 80)
  name!: string;

  @IsOptional()
  @IsString()
  role?: "member" | "admin";
}
```

```ts title="main.ts"
import { ValidationPipe } from "@nestjs/common";

app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  })
);
```

- `whitelist` removes unknown properties.
- `forbidNonWhitelisted` rejects them instead of silently dropping.
- `transform` creates class instances and converts query strings when combined with `@Type`.
- Use `ParseIntPipe`, `ParseUUIDPipe`, or custom pipes for parameters.

Because guards run first, an unauthenticated user learns nothing about validation details.

## Interceptors: wrapping the handler

An interceptor implements `NestInterceptor` and receives an `Observable` of the handler result. It can map data, measure timing, add headers, or convert errors.

```ts title="logging.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { Observable, tap } from "rxjs";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest();
    const started = Date.now();

    return next.handle().pipe(
      tap({
        next: () =>
          console.log(`${request.method} ${request.url} ${Date.now() - started}ms`),
        error: (error) =>
          console.error(`${request.method} ${request.url} failed`, error.message),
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
- retries and timeouts around downstream calls (carefully)

Do not use an interceptor to perform authorization. It runs after guards for a reason.

## Exception filters: consistent errors

Nest has a default filter that turns `HttpException` into a JSON response. A custom filter lets you shape every error consistently.

```ts title="http-exception.filter.ts"
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    const request = host.switchToHttp().getRequest();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const message =
      exception instanceof HttpException
        ? exception.getResponse()
        : "internal_error";

    response.status(status).json({
      error: message,
      path: request.url,
      requestId: request.id,
    });
  }
}
```

Register it globally with `app.useGlobalFilters(new AllExceptionsFilter())` or as an `APP_FILTER` provider so dependency injection works.

## Production notes

- Register `ValidationPipe` globally. Per-route validation drifts.
- Keep guards fast. A guard that calls a database on every request is a latency source; cache or attach identity in authentication middleware.
- Use `APP_GUARD`, `APP_PIPE`, `APP_INTERCEPTOR`, and `APP_FILTER` providers when the component needs dependencies. Passing `new` to `useGlobal*` bypasses the container.
- Never log raw bodies containing passwords, tokens, or personal data in interceptors.
- Ensure exception filters do not leak stack traces in production.
- Test the order: an unauthorized request should not reveal validation errors.

## Trade-offs

| Extension point | Strength | Limitation |
| --- | --- | --- |
| Middleware | Raw request/response access | No handler context or result |
| Guard | Early authorization | No access to handler result |
| Pipe | Typed argument validation | Runs per argument, after guards |
| Interceptor | Result mapping and timing | Easy to overuse for business logic |
| Exception filter | Consistent error output | Catches after the fact |

## Common mistakes

- Doing authorization in an interceptor, after the handler may already have started side effects.
- Using `useGlobalPipes(new ValidationPipe())` when the pipe needs injected dependencies.
- Forgetting `transform: true`, then wondering why DTO properties are missing methods.
- Throwing plain `Error` objects and expecting a useful 4xx response.
- Logging the full request body in a global interceptor.
- Assuming guards can see the handler's return value. They cannot.

## Key takeaways

- The order is middleware → guards → interceptors → pipes → handler → interceptors → filters.
- Guards authorize, pipes validate and transform arguments, interceptors wrap results, filters shape errors.
- Global components should be DI-aware providers when they need dependencies.
- Authorization belongs before parsing details; object-level checks belong in services.

## Next

Continue with [configuration and testing](/topics/nestjs-configuration-and-testing) to make the pipeline verifiable and production-ready.
