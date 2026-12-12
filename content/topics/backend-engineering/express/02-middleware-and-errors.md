---
title: Middleware and error handling
summary: Control the middleware order, propagate failures with next(error), and centralize error responses — the layer walk internals, async error traps in Express 4 and 5, auth and error equivalents in NestJS, and the metrics that show a broken pipeline.
difficulty: intermediate
topic: what-is-middleware
catalogTracks: [backend-system-design]
tags: [express, middleware, errors, api, nestjs, async, observability]
objectives:
  - Explain the middleware signature, ordering rules, and how next walks the layer stack
  - Distinguish application, router, route, and error middleware
  - Avoid async error handling traps on Express 4 and use Express 5 promise forwarding correctly
  - Centralize error responses, logging, and status mapping in one place
  - Compare the same auth and error concerns in Express and NestJS
---

## Overview

Middleware is any function with the signature `(request, response, next)`. It can read the request, modify it, send a response, or pass control. Express composes these functions into a chain that is evaluated in registration order.

Error middleware uses `(error, request, response, next)` and is invoked when a previous middleware calls `next(error)` or throws synchronously.

The scenario for this lesson is the checkout API at `api.shop.example.com`: about forty route modules, Express 4, and a peak of 900 `POST /checkout` requests per minute during a flash sale. Two incidents shaped the pipeline it runs today.

- **The silent hang.** A new handler awaited a payment client and then filtered results with `orders.forEach(async (order) => { await reserve(order); })`. The outer handler resolved immediately, the inner rejections became unhandled, and Express 4 never received them. Nginx's `proxy_read_timeout 30s` fired first, so the edge logged 3.4% `504`s for twenty minutes while the application logged nothing at all.
- **The ordering regression.** A PR moved the admin router above `app.use("/admin", requireRole("admin"))` to "make the paths easier to read". The admin endpoints were public for six days. Nothing in the diff looked like a security change, which is exactly why ordering bugs survive review.

Middleware is where cross-cutting concerns live: logging, request IDs, authentication, rate limiting, compression, and CORS. It is also where most Express incidents happen, because the framework gives you an ordered array and no compiler to check it.

## What middleware does — and what it does not do

| Middleware does | Why it belongs in the pipeline |
| --- | --- |
| Run cross-cutting code before and after handlers | Logging, timing, request ids, and correlation stay out of business logic |
| Short-circuit a request | Auth, rate limits, and CORS preflight can answer without touching a service |
| Enrich the request | Parse bodies, resolve the current user, attach `request.id` |
| Normalize responses | Error shapes, security headers, compression, cache headers |
| Isolate failures in one place | A single error layer owns status mapping and log output |
| Scope behavior to a router or route | Per-module auth, per-route body limits, per-route rate limits |

| Middleware does not do by itself | Use instead |
| --- | --- |
| Know which handler will run next | Read the registration order, or add an explicit comment per mount |
| Catch rejected promises on Express 4 | `try`/`catch` with `next(error)`, an async wrapper, or Express 5 |
| Survive an error thrown after headers are sent | Destroy the response or let the socket close; the client already has a partial body |
| Validate request bodies | A schema middleware such as Zod or `express-validator` |
| Enforce per-user or per-tenant quotas | A shared store such as Redis; in-memory counters die with the process |
| Replace authorization near the data | Object-level checks inside services, where the row is read |
| Guarantee delivery of logs when the process dies | An external log shipper and `process.on("uncaughtException")` with a hard restart |
| Compensate for a missing reverse proxy | Timeouts, TLS, and connection limits belong at the edge |

> [!INFO]
> Express detects error middleware by **function arity**: a handler with four declared parameters is registered as an error layer, and everything else is a normal layer. That is why `app.use((error, request, response) => {})` silently acts as a regular middleware that receives `error` as its request object, and why wrapping an error handler in a helper that declares `(...args)` breaks it.

## The pipeline

```mermaid title="Middleware order and the error path"
flowchart TD
  REQ[Request] --> JSON[express.json]
  JSON --> LOG[request logger]
  LOG --> AUTH{auth guard}
  AUTH -- denied --> ERR401[next error 401]
  AUTH -- ok --> ROUTE[route handler]
  ROUTE -- success --> RES[response]
  ROUTE -- next error --> ERRH[error middleware]
  ERR401 --> ERRH
  ERRH --> RES
```

The traversal is linear. A middleware that sends a response should not call `next()`. A middleware that calls `next()` should not send a response.

## How it works

The chain is an array of layers, and `next` is a closure that owns an index into that array. Each call to `next()` increments the index and scans forward for the next layer whose path and method match. That single mechanism produces every behavior people find surprising:

- **Synchronous throws are caught.** The router calls each handler inside a `try`/`catch`. A `throw` in a normal middleware becomes `next(error)` automatically. A `throw` inside an `async` function becomes a rejected promise instead — Express 4 does not attach a handler to it, so it is lost. Express 5 does attach one.
- **Errors skip normal layers.** When `next(error)` is called with a truthy argument, the scan skips every layer that is not an error layer. Middleware registered after the error handler does not run.
- **`next("route")` skips the rest of a route.** Inside a route with several handlers, it jumps to the next route instead of the next handler. Useful for a "not this route's precondition" case.
- **`response.headersSent` is the real boundary.** Once headers are flushed, a handler cannot change the status code or add a header. The only honest options are to end the response or destroy the socket.
- **The response `finish` event is where logging belongs.** It fires after the last byte is handed to the kernel, so `response.statusCode` and the duration are final. Logging before that records the status at the time of the call, which is wrong for handlers that change it later.
- **Mounted routers keep their own stack.** `app.use("/admin", adminRouter)` matches the prefix, strips it, and runs the router's layers. Middleware mounted inside that router never runs for requests that do not enter the prefix, which is why per-router auth is safer than per-app auth plus a path check.

## Types of middleware

| Type | Registration | Scope |
| --- | --- | --- |
| Application | `app.use(fn)` | Every request |
| Router | `router.use(fn)` | Requests mounted at that router |
| Route | `app.get("/path", fn)` | That method and path only |
| Error | `app.use((err, req, res, next) => {})` | Errors from earlier layers |
| Built-in | `express.json()`, `express.static()` | Wherever registered |
| Third-party | Helmet, CORS, rate limiters | Wherever registered |

The scope column is a design decision, not a detail. Authentication is usually application-level, authorization is per-router or per-route, and body parsing is often per-route when one upload endpoint needs a larger limit than the rest of the API.

## A production-shaped stack

```js title="app.mjs"
import express from "express";
import { randomUUID } from "node:crypto";

const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "512kb" }));

app.use((request, response, next) => {
  request.id = randomUUID();
  const started = performance.now();

  response.on("finish", () => {
    console.log(
      JSON.stringify({
        id: request.id,
        method: request.method,
        path: request.path,
        status: response.statusCode,
        durationMs: Math.round(performance.now() - started),
      })
    );
  });

  next();
});

app.get("/users/:id", async (request, response, next) => {
  try {
    const user = await findUser(request.params.id);
    if (!user) {
      response.status(404).json({ error: "not found" });
      return;
    }
    response.json(user);
  } catch (error) {
    next(error);
  }
});

app.use((request, response) => {
  response.status(404).json({ error: "not found" });
});

app.use((error, request, response, next) => {
  if (response.headersSent) {
    return next(error);
  }

  const status = error.status ?? 500;
  if (status >= 500) console.error({ id: request.id, error });

  response.status(status).json({
    error: status >= 500 ? "internal error" : error.message,
    id: request.id,
  });
});

function findUser(id) {
  return Promise.resolve(id === "1" ? { id, name: "Ada" } : null);
}
```

The same stack in NestJS is not written as an ordered array. Auth becomes a guard that runs before the handler, and the error layer becomes an exception filter that catches throws from anywhere in the request.

```js tab="Express" group="guard" groupTitle="An auth gate in both frameworks"
// Runs before the handlers registered after it. Mount it on the router
// that needs protection, not on the whole app, so ordering is local.
export function requireRole(role) {
  return function requireRoleMiddleware(request, response, next) {
    const user = request.user;
    if (!user) return next(Object.assign(new Error("unauthorized"), { status: 401 }));
    if (user.role !== role) {
      return next(Object.assign(new Error("forbidden"), { status: 403 }));
    }
    next();
  };
}

// app.use("/admin", requireRole("admin"), adminRouter);
```

```ts tab="NestJS" group="guard"
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly role: string) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    if (!request.user) throw new UnauthorizedException();
    if (request.user.role !== this.role) throw new ForbiddenException();
    return true;
  }
}

// @UseGuards(new RolesGuard("admin")) on the controller or handler.
```

One important difference: an Express guard that calls `next(error)` continues down the chain to the error handler only if one is registered **after** the mount. A NestJS guard that throws is caught by the framework's exception layer regardless of registration order, which removes the ordering hazard but also removes the ability to place a specialized handler between the guard and the global filter.

## Async errors

Express 5 automatically forwards rejected promises from route handlers and middleware to the error handler. If you are on Express 4, rejected promises are **not** caught; you must either:

```js
app.get("/users", async (request, response, next) => {
  try {
    const users = await listUsers();
    response.json(users);
  } catch (error) {
    next(error);
  }
});
```

or wrap handlers in an `asyncHandler` helper that calls `next(error)` for you. Callback-style APIs also need explicit error forwarding; an error passed as the first callback argument does not reach Express unless you call `next(error)`.

```js tab="Express 4" group="async" groupTitle="Forwarding an async failure, three ways"
// An explicit wrapper: the handler's rejection becomes next(error).
export const asyncHandler = (handler) => (request, response, next) =>
  Promise.resolve(handler(request, response, next)).catch(next);

app.get("/orders/:id", asyncHandler(async (request, response) => {
  const order = await ordersService.find(request.params.id);
  response.json(order); // a rejection here lands in the error middleware
}));
```

```ts tab="Express 5" group="async"
// Same handler, no wrapper: Express 5 attaches a rejection handler itself.
app.get("/orders/:id", async (request, response) => {
  const order = await ordersService.find(request.params.id);
  if (!order) throw Object.assign(new Error("order_not_found"), { status: 404 });
  response.json(order);
});
```

```ts tab="NestJS" group="async"
// The framework catches thrown and rejected errors from handlers already;
// only the mapping to a client shape is left, in a filter.
@Get(":id")
async findOne(@Param("id") id: string) {
  const order = await this.ordersService.find(id);
  if (!order) throw new NotFoundException("order_not_found");
  return order;
}
```

> [!WARNING]
> In Express 4 a rejected promise is invisible to the router, so the request stays open with no response and no log line. If your reverse proxy times out before your own error middleware runs, you get edge 504s that the application never records. Either wrap every async handler or upgrade to Express 5 — and never assume "the process would have logged it".

## Error middleware rules

- Keep the four-argument signature. Express uses arity to detect error handlers.
- Check `response.headersSent` before writing. If headers are already sent, delegate to the default handler.
- Do not leak stack traces or database errors to clients. Log them with a request id and return a stable shape.
- Map domain errors to HTTP status codes in one place.
- End the chain after sending an error response; do not call `next()` unless you want another handler to run.

The status mapping is the part worth centralizing first. A single table of "domain error to status and client code" is the difference between an API contract and a pile of ad hoc strings.

| Error class | Status | Client body |
| --- | --- | --- |
| `ValidationError` | 422 | `{"error":"validation_failed","fields":{...}}` |
| `NotFoundError` | 404 | `{"error":"not_found"}` |
| `ConflictError` | 409 | `{"error":"email_already_registered"}` |
| `ForbiddenError` | 403 | `{"error":"forbidden"}` |
| `UpstreamError` | 502 or 503 | `{"error":"payment_unavailable","id":"..."}` |
| Anything unrecognized | 500 | `{"error":"internal_error","id":"..."}` |

Both frameworks let you own that mapping. In Express it is the last layer in the stack; in NestJS it is a filter that replaces the framework's default one.

```js tab="Express" group="errorlayer" groupTitle="Mapping domain errors to responses"
// Last registered layer. Shape is stable, details are logged, never returned.
app.use((error, request, response, next) => {
  if (response.headersSent) return next(error);

  const mapped = mapError(error); // { status, code, fields? }
  if (mapped.status >= 500) {
    console.error({ requestId: request.id, code: mapped.code, error });
  }

  response.status(mapped.status).json({
    error: mapped.code,
    ...(mapped.fields ? { fields: mapped.fields } : {}),
    requestId: request.id,
  });
});
```

```ts tab="NestJS" group="errorlayer"
import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from "@nestjs/common";
import type { Request, Response } from "express";

@Catch()
export class DomainExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();

    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) console.error({ requestId: request.id, exception });

    response.status(status).json({
      error: status >= 500 ? "internal_error" : "request_failed",
      requestId: request.id,
    });
  }
}

// app.useGlobalFilters(new DomainExceptionFilter());
```

## Production notes

- Put request-id and logging middleware before everything that can fail.
- Apply authentication globally, then authorization per resource. Hiding a button in the frontend is not authorization.
- Set body limits and reject malformed JSON with a 400, not a 500.
- Use `helmet()`, explicit CORS origins, and rate limiting on public endpoints.
- For streaming responses, error handling changes: you may only be able to destroy the stream and log.
- Test error paths, not just happy paths. Most middleware bugs appear only on failure.

More rules that came from incidents rather than from documentation:

- A body parser that throws on malformed JSON produces an error with `status` 400 and `type` `entity.parse.failed`. Map it explicitly instead of returning 500.
- When `headersSent` is true, call `response.destroy()` or `next(error)` and let the default handler close the socket. Writing JSON at that point appends garbage to the body.
- Log the error once, in the error middleware, not in both the handler and the middleware. Duplicate lines make incident timelines unreadable.
- Register `process.on("unhandledRejection")` and `process.on("uncaughtException")` handlers that log and exit. Continuing after an uncaught exception leaves the process in an unknown state.
- If a route streams, register a `response.on("error")` handler too. A client that disconnects mid-stream produces a socket error that is not an Express error.
- Order the app as: security headers, body limits, request id, logging, parsers, auth, routers, 404, error handler. Write that order down in the file so a refactor cannot quietly move it.

## Bottlenecks

- **Layer count on a hot path.** Each layer costs a path match and a function call. Forty global middleware functions is measurable at 10k requests per second; per-router mounting keeps the walk short.
- **Body parsing CPU.** `express.json()` parses synchronously on the event loop. A 512 KB limit is a latency and memory boundary, not just a security one.
- **Synchronous logging.** Writing a log line per request to stdout behind a pipe can block when the collector stalls. Use a buffered asynchronous logger and a bounded queue.
- **In-memory rate limiters.** A `Map` keyed by IP grows without bound and is per process, so the effective limit multiplies by the number of processes behind the proxy.
- **Auth work per request.** Verifying a JWT with a remote JWKS endpoint on every request adds a network hop; cache the keys and respect their `cache-control`.
- **Compression on the loop.** `compression()` spends CPU per response and competes with request handling. Text assets are usually cheaper to compress at the edge.
- **Error-storm amplification.** A broken dependency makes every request log a stack trace, which turns a latency incident into a disk or collector incident.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Many small middleware functions | Reusable and testable in isolation | Order becomes an implicit dependency graph |
| One large handler | Everything visible in one place | Hard to reuse and test |
| Central error handler | Consistent responses and one log line | Risk of masking domain-specific messages |
| Async wrapper (Express 4) | Safe async errors with one helper | Extra indirection in every route |
| Express 5 promise forwarding | No wrapper needed | Requires the upgrade and its routing changes |
| Per-router auth | Ordering hazard stays local to a module | Easy to forget on a newly added router |
| Throwing in handlers | Framework-agnostic domain code | Only safe where the framework catches rejections |

## Common mistakes

- `app.use(express.json())` after routes.
- Forgetting `next()` in a middleware that does not respond, which hangs the request.
- Calling `next()` after sending a response.
- Using a three-argument error handler and wondering why it never runs.
- Returning `500` for validation errors that should be `400` or `422`.
- Trusting `request.body` before a parser has run.
- Using `await` inside `forEach` and believing the outer handler waits.
- Mounting a route above the middleware that protects it, which is the ordering bug from the overview.
- Logging with `request.url` only, which merges `/users/42` and `/users/43` into two different metric series instead of one route.
- Swallowing an error with an empty `catch` block, so the request hangs instead of failing.
- Sending a custom error response and then calling `next(error)`, which produces a second write attempt.

## Metrics to watch

- Requests per second and error rate per route and status class.
- Middleware duration for the expensive layers: body parse, auth, and rate limit.
- Error middleware invocation rate split by mapped status, with a separate alert on 500s.
- Count of `ERR_HTTP_HEADERS_SENT` and `unhandledRejection` events; both should be zero.
- Event loop lag and p99 handler latency, since middleware runs on the same loop.
- Rate-limit 429 rate per IP and route, to catch a bad limit before users do.
- Requests without a response, measured as `started - finished` in your instrumentation.
- Log volume per minute, which spikes during error storms.

## Key takeaways

- Middleware is an ordered pipeline; registration order is behavior.
- Error handlers are identified by four parameters.
- Async errors must be forwarded explicitly on Express 4; Express 5 forwards them for you.
- `next()` advances the layer scan; a sent response ends it, and `headersSent` is the point of no return.
- Centralize error shapes and log with a request id.
- Scope auth and limits to the router that needs them so ordering stays local.

## Next

Continue with [project structure and validation](/topics/how-do-you-implement-api-validation) to turn this pipeline into a maintainable API.
