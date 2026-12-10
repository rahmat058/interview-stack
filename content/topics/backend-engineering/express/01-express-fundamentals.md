---
title: Express fundamentals and request lifecycle
summary: How an Express app receives a request, flows through middleware, and produces a response.
difficulty: beginner
topic: what-is-express-js-and-why-do-we-use-it
catalogTracks: [backend-system-design]
tags: [express, node, http, routing]
objectives:
  - Trace an Express request from socket to route handler
  - Use app, Router, req, and res without guessing
  - Build a minimal JSON API with a 404 and error path
---

## Overview

Express is a small HTTP framework for Node.js. It adds routing, middleware composition, request parsing helpers, and response helpers on top of the built-in `http` module. It is intentionally unopinionated: you choose the structure, validation, and error strategy.

The core idea is a **stack of functions**. Every request walks through middleware in order until one function ends the response or passes control with `next()`.

## Why it matters

Express remains one of the most common Node.js backends, and its middleware model appears in other frameworks too. Understanding the lifecycle explains:

- why body parsing must be registered before routes that read `req.body`
- why an error handler needs four parameters
- why a missing `next()` silently hangs a request
- why `app.use` paths behave differently from route paths

## Request lifecycle

```mermaid title="Express request lifecycle"
sequenceDiagram
  participant C as Client
  participant E as Express app
  participant M as Middleware stack
  participant H as Route handler
  participant R as Response
  C->>E: HTTP request
  E->>M: req, res, next
  M->>M: JSON parse, logging, auth
  M->>H: next()
  H->>R: res.json(payload)
  R-->>C: HTTP response
  M-->>E: error passed to next(error)
  E->>E: error middleware
```

The socket handling belongs to Node.js. Express receives a parsed request object, builds the middleware chain, and lets your functions decide when the response is complete.

## The four objects

### `app`

The application instance. It registers global middleware, mounts routers, and starts the server.

### `Router`

A mini-application with its own middleware stack, mounted at a path:

```js title="routes/users.mjs"
import { Router } from "express";

export const usersRouter = Router();

usersRouter.get("/", (request, response) => {
  response.json([{ id: 1, name: "Ada" }]);
});

usersRouter.get("/:id", (request, response) => {
  response.json({ id: request.params.id });
});
```

```js title="server.mjs"
import express from "express";
import { usersRouter } from "./routes/users.mjs";

const app = express();

app.use(express.json());
app.use("/users", usersRouter);

app.listen(3000, () => console.log("listening on http://localhost:3000"));
```

### `req`

The request wrapper. Useful fields:

| Field | Source | Notes |
| --- | --- | --- |
| `req.params` | Route pattern | `/:id` → `{ id: "42" }` |
| `req.query` | Query string | Values are strings or arrays |
| `req.body` | Body parser | `undefined` until a parser middleware runs |
| `req.headers` | HTTP headers | Lowercased keys |
| `req.method` | HTTP verb | `GET`, `POST`, … |

### `res`

The response wrapper. Exactly one response should be sent per request.

```js
res.status(201).json({ id: 1 });
res.sendStatus(204);
res.redirect("/login");
res.sendFile("/absolute/path/report.pdf");
```

## A complete minimal API

```js title="app.mjs"
import express from "express";

const app = express();
app.use(express.json());

app.get("/health", (request, response) => {
  response.json({ ok: true });
});

app.post("/users", (request, response, next) => {
  const { email } = request.body ?? {};
  if (typeof email !== "string") {
    response.status(400).json({ error: "email is required" });
    return;
  }
  response.status(201).json({ id: crypto.randomUUID(), email });
});

// No route matched.
app.use((request, response) => {
  response.status(404).json({ error: "not found" });
});

// Error middleware: four arguments.
app.use((error, request, response, next) => {
  console.error(error);
  if (response.headersSent) return next(error);
  response.status(500).json({ error: "internal error" });
});

app.listen(3000);
```

Two important details:

- The 404 handler is registered **after** all routes, because middleware runs in registration order.
- The error handler has four parameters. Express identifies error middleware by arity; a three-argument function will not be treated as one.

## Production notes

- Return after sending a response. Falling through to another handler causes "headers already sent" errors.
- Register `express.json({ limit: "1mb" })` with an explicit limit; the default is small but still a boundary.
- Put authentication and authorization before the handlers they protect, and keep authorization checks close to the data access that needs them.
- Disable `x-powered-by` and set security headers (for example with Helmet).
- Log request IDs and latency, not full request bodies containing secrets.
- Treat Express as the transport layer. Business logic belongs in services that can be tested without HTTP.

## Trade-offs

| Choice | Benefit | Cost |
| --- | --- | --- |
| Minimal framework | Freedom, small surface | You own structure and validation |
| Global middleware | Simple cross-cutting concerns | Hidden order dependencies |
| Router modules | Local ownership | More files and mounting decisions |
| Framework with opinions (NestJS) | Conventions, DI, tooling | More abstraction and learning curve |

## Common mistakes

- Registering `express.json()` after the routes that need `req.body`.
- Forgetting `return` after `response.json(...)`, then calling `next()`.
- Using `app.use("/users", ...)` when a route-specific middleware was intended.
- Assuming `req.query` numbers are numbers. Parse and validate at the boundary.
- Writing business logic directly in route handlers, which makes testing and reuse difficult.

## Key takeaways

- Express is a middleware pipeline with routing helpers.
- Order determines behavior: parsers first, routes next, 404 and error handlers last.
- `next()` advances; sending a response ends the chain.
- Keep transports thin and put business rules in services.

## Next

Continue with [middleware and error handling](/topics/what-is-middleware) to go deeper into ordering and failures, then [project structure and validation](/topics/how-do-you-implement-api-validation) for a production layout.
