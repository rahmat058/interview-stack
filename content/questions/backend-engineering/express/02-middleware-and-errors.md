---
lesson: middleware-and-errors
---

## How does Express decide whether a function is error middleware?

**Difficulty:** beginner
**Tags:** express, errors, middleware

**Options**
- [x] By arity: a function with four parameters `(error, request, response, next)` is treated as error middleware.
- [ ] By the function name containing the word `error`.
- [ ] By registering it with `app.error()` instead of `app.use()`.
- [ ] By checking at runtime whether the first argument is an `Error` instance.

**Short answer**
By arity. A function with four parameters `(error, request, response, next)` is treated as error middleware; three-parameter functions are normal middleware.

**Detailed answer**
Express inspects the function's `length` property. Error middleware is registered with `app.use` after the normal stack and is skipped unless an error is passed with `next(error)` or thrown synchronously.

Because arity is the signal, default parameters or rest parameters can break detection. Always declare all four parameters explicitly, even if `next` is unused.

**Follow-up questions**
1. What happens if you omit the unused `next` parameter?
2. Can an error handler call `next()` to delegate?
3. Why check `response.headersSent` inside an error handler?

**Common mistakes**
- Declaring three parameters and wondering why errors are not caught.
- Calling `next()` after sending an error response.
- Leaking internal error messages to clients.

## What happens if middleware neither responds nor calls next()?

**Difficulty:** beginner
**Tags:** express, middleware, debugging

**Options**
- [x] The request hangs until a client or server timeout because the middleware chain never advances.
- [ ] Express skips that middleware and continues to the next matching route.
- [ ] Express automatically sends a `204 No Content` response.
- [ ] The error handler runs with a "next was not called" error.

**Short answer**
The request hangs until the client or server times out, because the middleware chain never advances.

**Detailed answer**
Express is a callback chain, not a scheduler. A middleware that returns without sending a response or calling `next()` leaves the request open. No later handler runs.

This is common in async middleware where an early return hides a missing `next()`, or when a conditional branch forgets to respond. Request timeouts and logs are the practical detection mechanism.

**Follow-up questions**
1. How would you add a request timeout?
2. Why is `return next()` sometimes used instead of an if/else?
3. What does the client see while the request hangs?

**Common mistakes**
- Returning early without a response.
- Calling `next()` twice, which can run downstream handlers twice.
- Mixing `return response.json()` and a following `next()`.

## How do async errors reach the Express error handler?

**Difficulty:** intermediate
**Tags:** express, async, errors

**Options**
- [x] Express 5 forwards rejected promises automatically; on Express 4, catch the error and call `next(error)` or use an async wrapper.
- [ ] Every Express version forwards rejected promises automatically.
- [ ] Express inspects the response body and routes it to the error handler.
- [ ] Async errors can only be handled with a process-level `unhandledRejection` listener.

**Short answer**
Express 5 forwards rejected promises automatically. On Express 4, you must catch and call `next(error)` or use an async wrapper.

**Detailed answer**
A synchronous `throw` inside a route handler is caught by Express. A rejected promise is a different mechanism. Express 4 does not observe the returned promise, so the rejection becomes an unhandled rejection and the request hangs or crashes depending on process settings.

Express 5 adds promise support. If you are unsure of the version, use an explicit `try/catch` or an `asyncHandler` helper. Both are safe and make the error path visible.

**Follow-up questions**
1. What is an unhandled rejection policy in your production process?
2. How would you write an `asyncHandler` wrapper?
3. Do callback-style APIs forward errors automatically?

**Common mistakes**
- Assuming `async` alone forwards errors.
- Forgetting to `next(error)` in a `catch` block.
- Letting an unhandled rejection terminate the process.

## Why does middleware order matter?

**Difficulty:** beginner
**Tags:** express, middleware, order

**Options**
- [x] Each middleware sees the request as modified by earlier middleware, so parsers, auth, routes, 404s, and error handlers must be registered in dependency order.
- [ ] Order matters only for error middleware; normal middleware always runs in parallel.
- [ ] Express sorts middleware alphabetically before running it.
- [ ] Order matters only when two routes share the same path.

**Short answer**
Middleware runs in registration order, so parsers, authentication, routes, 404s, and error handlers must be added in dependency order.

**Detailed answer**
Each middleware sees the request as modified by everything registered before it. A parser added late does not populate earlier handlers. An auth guard added after a route does not protect that route. A 404 handler added early hides every route below it.

Error middleware is a special layer: it runs when errors occur, regardless of where it sits relative to normal middleware, but it still only catches errors from layers registered before it.

**Follow-up questions**
1. Where should request logging be registered?
2. Can route-level middleware run before app-level middleware?
3. How do Router mounts affect order?

**Common mistakes**
- Registering authentication after public routes.
- Putting the 404 handler above the routers.
- Assuming error middleware placement does not matter.
