---
title: Middleware and error handling
summary: Control the middleware order, propagate failures with next(error), and centralize error responses.
difficulty: intermediate
topic: what-is-middleware
catalogTracks: [backend-system-design]
tags: [express, middleware, errors, api]
objectives:
  - Explain the middleware signature and ordering rules
  - Distinguish application, router, route, and error middleware
  - Avoid async error handling traps
---

## Overview

Middleware is any function with the signature `(request, response, next)`. It can read the request, modify it, send a response, or pass control. Express composes these functions into a chain that is evaluated in registration order.

Error middleware uses `(error, request, response, next)` and is invoked when a previous middleware calls `next(error)` or throws synchronously.

## Why it matters

Most Express incidents are ordering incidents:

- a body parser registered after the route
- an auth middleware mounted after a public handler
- an error thrown inside an async function that never reaches `next`
- an error handler that forgets to send a response

Middleware is also where cross-cutting concerns live: logging, request IDs, authentication, rate limiting, compression, and CORS.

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

## Types of middleware

| Type | Registration | Scope |
| --- | --- | --- |
| Application | `app.use(fn)` | Every request |
| Router | `router.use(fn)` | Requests mounted at that router |
| Route | `app.get("/path", fn)` | That method and path only |
| Error | `app.use((err, req, res, next) => {})` | Errors from earlier layers |
| Built-in | `express.json()`, `express.static()` | Wherever registered |
| Third-party | Helmet, CORS, rate limiters | Wherever registered |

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

## Error middleware rules

- Keep the four-argument signature. Express uses arity to detect error handlers.
- Check `response.headersSent` before writing. If headers are already sent, delegate to the default handler.
- Do not leak stack traces or database errors to clients. Log them with a request id and return a stable shape.
- Map domain errors to HTTP status codes in one place.
- End the chain after sending an error response; do not call `next()` unless you want another handler to run.

## Production notes

- Put request-id and logging middleware before everything that can fail.
- Apply authentication globally, then authorization per resource. Hiding a button in the frontend is not authorization.
- Set body limits and reject malformed JSON with a 400, not a 500.
- Use `helmet()`, explicit CORS origins, and rate limiting on public endpoints.
- For streaming responses, error handling changes: you may only be able to destroy the stream and log.
- Test error paths, not just happy paths. Most middleware bugs appear only on failure.

## Trade-offs

| Decision | Benefit | Cost |
| --- | --- | --- |
| Many small middleware functions | Reusable and testable | Order becomes a dependency graph |
| One large handler | Everything visible | Hard to reuse and test |
| Central error handler | Consistent responses | Risk of masking domain-specific messages |
| Async wrapper (Express 4) | Safe async errors | Extra indirection |

## Common mistakes

- `app.use(express.json())` after routes.
- Forgetting `next()` in a middleware that does not respond, which hangs the request.
- Calling `next()` after sending a response.
- Using a three-argument error handler and wondering why it never runs.
- Returning `500` for validation errors that should be `400` or `422`.
- Trusting `request.body` before a parser has run.

## Key takeaways

- Middleware is an ordered pipeline; registration order is behavior.
- Error handlers are identified by four parameters.
- Async errors must be forwarded explicitly on Express 4.
- Centralize error shapes and log with a request id.

## Next

Continue with [project structure and validation](/topics/how-do-you-implement-api-validation) to turn this pipeline into a maintainable API.
