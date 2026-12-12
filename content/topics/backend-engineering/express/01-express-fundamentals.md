---
title: Express fundamentals and request lifecycle
summary: How an Express app receives a request, walks a stack of layers, and produces a response — the http server behind app.listen, Router composition, the req and res objects, a production bootstrap with request ids and graceful shutdown, and the same responsibilities in NestJS.
difficulty: beginner
topic: what-is-express-js-and-why-do-we-use-it
catalogTracks: [backend-system-design]
tags: [express, node, http, routing, middleware, lifecycle, nestjs]
objectives:
  - Trace an Express request from socket to route handler and back to the client
  - Explain the layer stack, path matching, and how mounted routers merge params
  - Use app, Router, req, and res without guessing
  - Build a production-shaped JSON API with 404, error handling, request ids, and graceful shutdown
  - Map each Express responsibility onto its NestJS equivalent
---

## Overview

Express is a small HTTP framework for Node.js. It adds routing, middleware composition, request parsing helpers, and response helpers on top of the built-in `http` module. It is intentionally unopinionated: you choose the structure, validation, and error strategy.

The scenario for this lesson is `api.shop.example.com`, an Express 4 orders API running as six Node processes, three per pod, behind an Nginx edge and a cloud load balancer. It handles around 180 requests per second at rest and 1,800 requests per second during a flash sale, and every request that is not static hits this process. Two incidents from its history explain why the lifecycle matters more than the syntax:

- A refactor moved `app.use(express.json())` below the router mount. `POST /orders` then read `request.body` as `undefined` and the handler threw `Cannot read properties of undefined (reading 'items')` for eight minutes. Nothing was wrong with the parser, the route, or the database; only the registration order was wrong.
- A new handler awaited a database call without `return` after `response.json(...)` and then called `next()`. The 404 layer ran after the response was already written, which produced `ERR_HTTP_HEADERS_SENT` and a truncated body that the mobile client rendered as a blank cart. The access log recorded a 200, so the dashboard was green while users were broken.

The core idea is a **stack of functions**. Every request walks through middleware in order until one function ends the response or passes control with `next()`. Everything else in Express — routers, params, error handlers, static files — is a special case of that traversal.

## What Express does — and what it does not do

Express is a thin transport and composition layer. Knowing the boundary up front prevents most of the design mistakes later in the lesson.

| Express does | Why it belongs in the framework |
| --- | --- |
| Wrap the Node HTTP server in a testable `(request, response)` function | One place to attach the app, including in tests and serverless adapters |
| Route by method and path, including parameters and mounted prefixes | Every API needs dispatch without hand-parsing `request.url` |
| Compose middleware in registration order | Cross-cutting concerns stay small and reusable |
| Provide helpers for status, JSON, redirects, files, and headers | Removes repetitive `res.writeHead` boilerplate |
| Parse JSON and URL-encoded bodies when you register a parser | Body parsing is HTTP plumbing, not business logic |
| Serve static files through `express.static` | A simple default before an edge proxy or CDN exists |
| Mount sub-applications and routers at a prefix | Large APIs split into modules without a rewrite |

| Express does not do by itself | Use instead |
| --- | --- |
| Project structure, layering, or dependency injection | Your own folders, a service container, or NestJS |
| Validation or type coercion of `params`, `query`, and `body` | Zod, Joi, `express-validator`, or NestJS pipes |
| Async error propagation on Express 4 | `try`/`catch` with `next(error)`, an async wrapper, or Express 5 |
| Security headers, CORS, and rate limiting | Helmet, the `cors` package, a rate limiter, and the edge proxy |
| Authentication and authorization | Your own middleware plus the policy checks near the data |
| Configuration and secret management | `process.env` plus a validated config module, or a secret store |
| Graceful shutdown and readiness | `server.close()`, a readiness endpoint, and orchestrator hooks |
| Structured logging, tracing, and metrics | Pino, OpenTelemetry, and a Prometheus exporter |
| Clustering, process supervision, and TLS termination | `cluster`, PM2, systemd, or the orchestrator, plus Nginx |

> [!INFO]
> `app` is itself a request handler function, `(request, response) => void`. That is why `app.listen(3000)` is a thin wrapper around `http.createServer(app).listen(3000)`, and why a `Router` can be mounted inside another app or router. Once you see the app as a function over a stack of layers, "why is my middleware not running" becomes a question about order and matching rather than about magic.

## How it works

The lifecycle has four stages, and each stage is where a different class of bug lives.

1. **Node accepts the connection.** `http.Server` parses the request line and headers into an `IncomingMessage`, then invokes the listener registered on the `request` event — the Express app.
2. **Express builds the request and response wrappers.** `app.handle(request, response, callback)` creates the final `done` callback, then delegates to the router with `router.handle`. The wrappers inherit from `http.IncomingMessage` and `http.ServerResponse`, so `request.socket`, `response.setHeader`, and `response.end` are always available underneath the Express helpers.
3. **The layer stack is walked.** Each `app.use`, `app.get`, and mounted router contributes a `Layer` with a path matcher and a handler. `next()` advances an index through that array. A layer that matches runs its handler; a layer that does not match is skipped.
4. **One function ends the response.** The first handler that calls `response.end`, `response.json`, `response.send`, or `response.sendFile` finishes the request. If no layer responds, the final handler answers 404, or the mounted error layer runs when an error reaches it.

Path matching is where most surprises come from:

| Registration | Matches | `request.params` |
| --- | --- | --- |
| `app.use("/users", router)` | Any path starting with `/users` | Whatever the router adds |
| `app.get("/users", handler)` | Exactly `/users` and `/users/` | `{}` |
| `app.get("/users/:id", handler)` | One segment, e.g. `/users/42` | `{ id: "42" }` |
| `app.get("/files/*splat", handler)` | Express 5 named wildcard | `{ splat: [...] }` |
| `app.use(handler)` | Every request regardless of path | `{}` |

Matching is case-insensitive by default and treats a trailing slash as optional unless `strict routing` is enabled. A mounted router sees a **stripped** path: inside `app.use("/users", router)`, a `router.get("/:id")` matches `GET /users/42` and receives `{ id: "42" }`.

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

Inside one app the picture is a flat array of layers. Middleware, mounted routers, and route handlers are all entries in the same walk, which is why a global parser registered after a route never runs for that route.

```mermaid title="Layers inside one Express app"
flowchart TD
  REQ[Socket request] --> HANDLE[app handle]
  HANDLE --> L1[Layer 1 helmet]
  L1 --> L2[Layer 2 express.json]
  L2 --> L3[Layer 3 request id]
  L3 --> L4[Layer 4 mounted router at users]
  L4 --> L5[Layer 5 route GET users by id]
  L5 --> RES[Handler writes response]
  L5 -->|next error| ERR[Error layer with four arguments]
  L4 -->|no route matched| NF[404 layer]
  ERR --> RES
  NF --> RES
```

The socket handling belongs to Node.js. Express receives a parsed request object, builds the middleware chain, and lets your functions decide when the response is complete.

## The four objects

### `app`

The application instance. It registers global middleware, mounts routers, and starts the server. It also holds settings that change behavior deep inside the framework:

```js
app.set("trust proxy", 1);      // honor X-Forwarded-* from one trusted hop
app.set("strict routing", true); // /users and /users/ are different routes
app.disable("x-powered-by");     // stop advertising Express
app.locals.buildVersion = "2024.11.3"; // app-wide values for views and handlers
```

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

A router is also where per-module middleware belongs. `usersRouter.use(requireAuth)` protects every route in that router and nothing else, which is usually the granularity you want in a larger API.

### `req`

The request wrapper. Useful fields:

| Field | Source | Notes |
| --- | --- | --- |
| `req.params` | Route pattern | `/:id` → `{ id: "42" }`, always strings |
| `req.query` | Query string | Values are strings or arrays; computed on access |
| `req.body` | Body parser | `undefined` until a parser middleware runs |
| `req.headers` | HTTP headers | Lowercased keys |
| `req.method` | HTTP verb | `GET`, `POST`, … |
| `req.get("authorization")` | Header lookup | Case-insensitive, returns `undefined` when absent |
| `req.ip` | Remote address | The proxy address unless `trust proxy` is set |
| `req.protocol` | `http` or `https` | Needs `trust proxy` behind TLS termination |
| `req.res` / `req.app` | Cross references | Useful in middleware that needs the app settings |

### `res`

The response wrapper. Exactly one response should be sent per request.

```js
res.status(201).json({ id: 1 });
res.sendStatus(204);
res.redirect("/login");
res.sendFile("/absolute/path/report.pdf");
```

Two helpers that carry their weight in production are `response.locals`, a per-request scratch object for values that middleware computes and handlers read (a request id, an authenticated user, a start timestamp), and `response.set`, which sets a header before the response is flushed. `res.locals` is not serialized and not sent to the client; it is request-scoped memory.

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

## Production implementation

The minimal app above is fine for a spike. The service that runs in production differs in four ways: it trusts the proxy exactly one hop, it tags every request with an id so logs and error bodies can be correlated, it registers the 404 before the error handler, and it drains connections on `SIGTERM` instead of dropping them.

```ts tab="Express" group="bootstrap" groupTitle="Bootstrapping the same API in both frameworks"
import express from "express";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { usersRouter } from "./routes/users.js";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);          // one Nginx hop in front of this process
app.use(helmet());
app.use(express.json({ limit: "512kb" }));

// In TypeScript, augment the request type once instead of casting everywhere:
// declare module "express-serve-static-core" { interface Request { id: string } }
app.use((request, response, next) => {
  request.id = request.get("x-request-id") ?? randomUUID();
  response.set("x-request-id", request.id);
  response.locals.startedAt = performance.now();
  next();
});

app.get("/health/live", (request, response) => response.json({ ok: true }));

app.use("/users", usersRouter);

app.use((request, response) => {
  response.status(404).json({ error: "not_found", requestId: request.id });
});

app.use((error, request, response, next) => {
  if (response.headersSent) return next(error);
  const status = error.status ?? 500;
  if (status >= 500) console.error({ requestId: request.id, error });
  response.status(status).json({
    error: status >= 500 ? "internal_error" : error.message,
    requestId: request.id,
  });
});

const server = app.listen(Number(process.env.PORT ?? 3000), () => {
  console.log(`listening on ${server.address()?.port}`);
});

// Drain instead of dropping: stop accepting, let in-flight work finish.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => {
      server.closeAllConnections();
      process.exit(1);
    }, 10_000).unref();
  });
}
```

```ts tab="NestJS" group="bootstrap"
import { NestFactory } from "@nestjs/core";
import { json } from "express";
import helmet from "helmet";
import { AppModule } from "./app.module";

async function bootstrap() {
  // Turn off the default parser only so the limit is explicit.
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  app.set("trust proxy", 1);        // the same single trusted hop
  app.use(helmet());
  app.use(json({ limit: "512kb" }));

  // Hooks into onModuleDestroy and onApplicationShutdown.
  app.enableShutdownHooks();

  await app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
}

bootstrap();
```

The router and the controller below are the same responsibility in two shapes: an Express `Router` maps paths to handlers, and a NestJS controller declares the same paths with decorators and delegates to an injected provider.

```ts tab="Express" group="route" groupTitle="Routing a resource in both frameworks"
import { Router } from "express";
import { getUser, listUsers } from "../controllers/users.controller.js";

export const usersRouter = Router();

usersRouter.get("/", listUsers);
usersRouter.get("/:id", getUser);
```

```ts tab="NestJS" group="route"
import { Controller, Get, Param, ParseIntPipe } from "@nestjs/common";
import { UsersService } from "./users.service";

@Controller("users")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  list() {
    return this.usersService.list();
  }

  @Get(":id")
  findOne(@Param("id", ParseIntPipe) id: number) {
    return this.usersService.findOne(id);
  }
}
```

| Concern | Express | NestJS |
| --- | --- | --- |
| Bootstrap | `app.listen()` in your own module | `NestFactory.create().listen()` |
| Routing | `Router` instances mounted with `app.use` | `@Controller` classes registered in a module |
| Global middleware | `app.use(fn)` in registration order | `app.use(fn)` or a global guard, interceptor, or pipe |
| Route middleware | Inline handlers in the route chain | Decorators on the method plus parameter pipes |
| Body limit | `express.json({ limit })` | The same `json({ limit })` from `express` |
| Shutdown | `server.close()` plus your own timer | `app.enableShutdownHooks()` |

## Production notes

- Return after sending a response. Falling through to another handler causes "headers already sent" errors.
- Register `express.json({ limit: "1mb" })` with an explicit limit; the default is small but still a boundary.
- Put authentication and authorization before the handlers they protect, and keep authorization checks close to the data access that needs them.
- Disable `x-powered-by` and set security headers (for example with Helmet).
- Log request IDs and latency, not full request bodies containing secrets.
- Treat Express as the transport layer. Business logic belongs in services that can be tested without HTTP.

Additional rules from running this API:

- Bind to `0.0.0.0` in a container, not `localhost`, or the orchestrator's health probe cannot reach the process.
- Keep `/health/live` free of dependencies. A liveness probe that opens a database connection turns a database blip into a pod restart loop. Put dependency checks in `/health/ready`.
- On `SIGTERM`, stop accepting new connections first, then let in-flight requests finish before exiting. Kubernetes sends `SIGTERM` and kills the process after `terminationGracePeriodSeconds`, so the drain deadline must be shorter than that value.
- Set `app.set("trust proxy", 1)` only if exactly one proxy sits in front. Getting it wrong makes `request.ip` spoofable or makes `request.secure` false behind TLS termination.
- Raise `server.headersTimeout` and `server.requestTimeout` deliberately. Both have Node defaults, and an edge proxy with a longer read timeout will otherwise see the app abort requests the edge still expects.

> [!WARNING]
> In Express 4, a rejected promise inside an `async` handler is **not** forwarded to the error middleware. The request hangs until a proxy or client timeout fires, which reads as a 504 at the edge and leaves no stack trace in the log. Wrap async handlers in `try`/`catch` with `next(error)`, use an async wrapper, or move to Express 5, which forwards rejected promises from handlers and middleware automatically.

## Bottlenecks

- **The single event loop.** One slow handler blocks every other request in that process. A synchronous `JSON.parse` of a 20 MB body or a tight regex over user input shows up as a sawtooth in p99, not as high CPU on its own.
- **CPU-bound middleware.** Compression, template rendering, and crypto-heavy token checks all run on the loop. Move heavy work to a worker thread or to the edge.
- **Synchronous filesystem calls.** `fs.readFileSync` inside a handler serializes the process. Use `fs/promises` or `response.sendFile`, which streams.
- **Layer stack depth.** Every request walks the whole stack. Hundreds of global middleware functions add measurable overhead on a hot path, so mount expensive middleware on the routers that need it.
- **Unbounded body size and unbounded `limit` values.** Both are memory exhaustion paths; a parser with no limit accepts whatever the client sends.
- **Too few processes.** A single Node process uses one core. Without `cluster`, PM2, or one container per core, the other cores stay idle while the loop saturates.
- **Connection keep-alive misconfiguration.** If the app's `keepAliveTimeout` is shorter than the proxy's idle timeout, the proxy reuses a socket the app is closing and the client sees sporadic 502s.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Minimal framework | Freedom, tiny surface, fast start | You own structure, validation, and error strategy |
| Global middleware | One place for cross-cutting concerns | Hidden order dependencies that break on reorder |
| Router modules | Local ownership and per-module middleware | More files and mounting decisions |
| Framework with opinions (NestJS) | Conventions, DI, built-in pipes and filters | More abstraction and a steeper learning curve |
| Inline handlers | Fewest moving parts for a small API | Controllers and business logic collapse into one file |
| `trust proxy` set | Correct client IP and protocol | One hop count to keep in sync with infrastructure |
| Graceful shutdown | Zero dropped requests on deploy | A drain timer and a slightly slower rollout |

## Common mistakes

- Registering `express.json()` after the routes that need `req.body`.
- Forgetting `return` after `response.json(...)`, then calling `next()`.
- Using `app.use("/users", ...)` when a route-specific middleware was intended.
- Assuming `req.query` numbers are numbers. Parse and validate at the boundary.
- Writing business logic directly in route handlers, which makes testing and reuse difficult.
- Mounting the error handler before the routers, so it never sees their errors.
- Relying on `request.ip` behind a proxy without `trust proxy`, then rate limiting on the proxy's address.
- Calling `app.listen` inside a module that is imported twice, which starts two servers on two ports.
- Expecting `app.use("/users", router)` to match only `/users`: any deeper path is also handed to the router.
- Leaving `x-powered-by` enabled and shipping framework fingerprints to every scanner.

## Metrics to watch

- Request rate, error rate, and p50/p95/p99 latency split by route and status.
- Event loop lag, ideally as a histogram; a p99 above a few milliseconds means handlers are blocking.
- Active handles and active requests per process, sampled every 10 seconds.
- Resident memory and heap used, plus GC pause time.
- Requests per process, to confirm the load balancer is spreading traffic evenly.
- 4xx/5xx ratio per route, with `ERR_HTTP_HEADERS_SENT` and unhandled rejections counted separately.
- `SIGTERM` to last-request-completed time, so you know the drain budget is realistic.
- Readiness probe failure rate and the number of pods removed from rotation.

## Key takeaways

- Express is a middleware pipeline with routing helpers, and `app` is itself a request handler.
- Every `use`, route, and mounted router is a layer in one flat array; order determines behavior.
- Order determines behavior: parsers first, routes next, 404 and error handlers last.
- `next()` advances; sending a response ends the chain.
- Mounted routers see a stripped path, and `request.params` from the mount point are merged in.
- `trust proxy` and a validated body limit are configuration, not afterthoughts.
- Keep transports thin and put business rules in services.

## Next

Continue with [middleware and error handling](/topics/what-is-middleware) to go deeper into ordering and failures, then [project structure and validation](/topics/how-do-you-implement-api-validation) for a production layout.
