---
lesson: nestjs-guards-pipes-interceptors-filters
---

## What is the order of guards, pipes, interceptors, and filters?

**Difficulty:** advanced
**Tags:** nestjs, guards, pipes, interceptors, filters

**Options**
- [x] Middleware → guards → interceptors (pre) → pipes → handler → interceptors (post) → exception filters.
- [ ] Guards → middleware → pipes → interceptors → handler → filters.
- [ ] Pipes → guards → middleware → handler → interceptors → filters.
- [ ] Interceptors → pipes → guards → handler → middleware → filters.

**Short answer**
Middleware → guards → interceptors (pre) → pipes → handler → interceptors (post) → exception filters when something throws.

**Detailed answer**
Middleware runs before route resolution. Guards decide whether the request may proceed. Interceptors wrap the handler, so their pre-handler code runs before pipes and their post-handler code runs after the handler. Pipes validate and transform handler arguments. Filters catch exceptions from any of the preceding stages and shape the HTTP response.

The order is why authorization belongs in a guard and response shaping belongs in an interceptor.

**Follow-up questions**
1. Why do pipes run after guards?
2. Can an interceptor change the handler's arguments?
3. Do exception filters catch errors from middleware?

**Common mistakes**
- Doing authorization in an interceptor.
- Expecting a guard to see the handler result.
- Assuming the order is interchangeable.

## Where should authorization live: guard or service?

**Difficulty:** advanced
**Tags:** nestjs, authorization, guards

**Options**
- [x] Use a guard for authentication and coarse role checks; put object-level ownership checks in the service that loads the resource.
- [ ] Put all authorization in a guard, because it always has the loaded resource.
- [ ] Put all authorization in an interceptor so it can transform the response.
- [ ] Rely on the frontend hiding buttons and menus.

**Short answer**
Use a guard for authentication and coarse role checks. Put object-level authorization in the service that loads the resource.

**Detailed answer**
A guard runs before the handler and usually has only the route, the user, and request parameters. It is a good place to reject unauthenticated or wrong-role requests early.

But a guard rarely knows whether this user owns this order or belongs to this tenant. Loading the resource and checking ownership in the service prevents accidental cross-tenant access and keeps the rule close to the data.

**Follow-up questions**
1. Why is hiding a button in the frontend not authorization?
2. How would you implement tenant isolation?
3. What information does a guard have access to?

**Common mistakes**
- Treating role checks as complete authorization.
- Checking ownership in the controller after side effects started.
- Trusting a client-supplied user id.

## Why might a global ValidationPipe not apply to a guard?

**Difficulty:** advanced
**Tags:** nestjs, pipes, guards, dependency-injection

**Options**
- [x] Global pipes run after guards, so a guard sees raw, untransformed request data.
- [ ] Guards run after pipes, so guards always receive validated values.
- [ ] Global pipes automatically run inside every guard.
- [ ] `ValidationPipe` only applies to controllers, never to guards or routes.

**Short answer**
Global pipes run in the request pipeline after guards. A guard executes earlier, so it sees raw request data and cannot rely on pipe-transformed values.

**Detailed answer**
Guards run before pipes by design: reject unauthorized requests before spending work on validation. This means a guard that reads `request.body` or route params gets untransformed strings.

If a guard needs validated input, it must validate it itself or move the check to a place that runs after pipes. Better: guards should depend only on trusted authentication data and route identity.

**Follow-up questions**
1. What does `context.switchToHttp().getRequest()` return in a guard?
2. How would you validate a route param used by a guard?
3. Why is early rejection a security benefit?

**Common mistakes**
- Assuming `ParseIntPipe` has run before a guard.
- Validating sensitive data only after authorization.
- Using a pipe to perform authorization.

## When should you use an interceptor instead of middleware?

**Difficulty:** intermediate
**Tags:** nestjs, interceptors, middleware

**Options**
- [x] Use an interceptor when you need the handler's result or execution context; use middleware for raw request concerns before routing.
- [ ] Use an interceptor for authentication and raw request logging before routing.
- [ ] Use middleware when you need to transform the handler's return value.
- [ ] They are interchangeable; interceptors are just newer middleware.

**Short answer**
Use an interceptor when you need the handler's result or execution context, such as response mapping, timing, or caching. Use middleware for raw request concerns that run before routing.

**Detailed answer**
Middleware has no access to the selected handler's return value. An interceptor wraps the handler with an observable and can transform the response, measure duration, or catch errors.

Logging request start can be middleware; logging duration and response status often belongs in an interceptor. Authentication belongs in middleware or a guard, never an interceptor.

**Follow-up questions**
1. Can an interceptor modify the response after the handler?
2. How do you measure handler time specifically?
3. Why can interceptors be a poor place for business logic?

**Common mistakes**
- Putting authorization in an interceptor.
- Using middleware when the response value is needed.
- Overusing interceptors and hiding control flow.
