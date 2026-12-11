---
lesson: express-fundamentals
---

## What happens between an HTTP request and an Express handler?

**Difficulty:** beginner
**Tags:** express, lifecycle, middleware

**Options**
- [x] Node.js accepts the socket and parses HTTP, then Express builds `req`/`res`, runs middleware in registration order, and calls the matching route handler.
- [ ] Express opens the TCP socket and parses HTTP before Node.js hands off the request.
- [ ] Express runs the route handler first, then middleware in reverse registration order.
- [ ] Node.js selects the route handler; Express only serializes the response.

**Short answer**
Node.js accepts the socket and parses the HTTP message. Express creates `req` and `res`, runs middleware in registration order, then invokes the matching route handler.

**Detailed answer**
The HTTP server belongs to Node.js. Express wraps the request and response objects, applies global and router-level middleware, and matches the method plus path to a handler. The handler can send a response or call `next()` to continue.

If no handler responds, the chain reaches the 404 middleware registered after the routes. Errors passed to `next(error)` skip normal middleware and go to the error handler.

**Follow-up questions**
1. Where does body parsing happen in this flow?
2. What happens if a middleware neither responds nor calls `next()`?
3. How does Express choose between two matching routes?

**Common mistakes**
- Thinking Express parses the socket itself.
- Registering the 404 handler before the routes.
- Forgetting that middleware order is registration order.

## What is the difference between app.use() and app.get()?

**Difficulty:** beginner
**Tags:** express, routing, middleware

**Options**
- [x] `app.use()` matches path prefixes for every HTTP method; `app.get()` matches GET requests and the exact route pattern.
- [ ] `app.use()` only matches GET requests; `app.get()` matches every HTTP method.
- [ ] `app.use()` matches exact paths; `app.get()` matches path prefixes.
- [ ] They are aliases; `app.get()` is just a shorter name for `app.use()`.

**Short answer**
`app.use()` mounts middleware for all HTTP methods and matches path prefixes. `app.get()` registers a handler for GET requests and matches the exact route pattern.

**Detailed answer**
`app.use("/users", fn)` runs for any method whose path starts with `/users`, including `/users/42`. It is the right tool for routers and cross-cutting middleware. `app.get("/users/:id", fn)` runs only for GET and only when the route pattern matches, with parameters parsed into `req.params`.

A common bug is using `app.use` when a specific method is intended, which makes the handler run for POST and DELETE as well.

**Follow-up questions**
1. How does `router.use` differ from `app.use`?
2. Does `app.use("/users")` match `/users-admin`?
3. Where should a 404 handler be registered?

**Common mistakes**
- Using `app.use` for method-specific logic.
- Expecting `req.params` from `app.use` path prefixes.
- Mounting a router after the 404 handler.

## Why does express.json() need to be registered before routes?

**Difficulty:** beginner
**Tags:** express, body-parser, middleware

**Options**
- [x] Middleware runs in registration order, so a route registered before the JSON parser sees `req.body` as undefined.
- [ ] Express always parses the body before routing, regardless of where the parser is registered.
- [ ] `express.json()` rewrites route handlers so they run only after parsing completes.
- [ ] `express.json()` should be registered last; Express parses lazily when `req.body` is accessed.

**Short answer**
It is middleware that reads the request stream and assigns `req.body`. Routes registered earlier run before it, so they see `req.body` as undefined.

**Detailed answer**
Express processes middleware in registration order. `express.json()` consumes the JSON body, handles parse errors, and sets `req.body`. A route that runs earlier never benefits from that work.

The same logic applies to URL-encoded parsers, cookies, and authentication middleware: anything a handler depends on must be registered before it.

**Follow-up questions**
1. What happens when the JSON body is malformed?
2. How would you set a request body size limit?
3. Can body parsing run twice?

**Common mistakes**
- Registering the parser after the router.
- Reading `req.body` in a GET handler without a parser.
- Forgetting that a parse error is handled by error middleware, not the route.
