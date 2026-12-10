---
lesson: project-structure-and-validation
---

## Where should request validation happen in an Express app?

**Difficulty:** intermediate
**Tags:** express, validation, architecture

**Short answer**
At the boundary, before the controller calls a service. Validate `params`, `query`, and `body` with schemas, then pass typed data inward.

**Detailed answer**
Validation is an HTTP concern because it deals with untrusted strings, missing fields, and transport formats. Once data reaches a service, it should be typed and trusted. Validating inside the service is too late: side effects may already have started, and non-HTTP callers would need to duplicate the rules.

A middleware or a per-route schema keeps the boundary explicit. The service can then focus on business rules and invariants.

**Follow-up questions**
1. Why is validation in the service layer harder to reuse?
2. How do you validate environment variables separately?
3. What should happen to unknown fields in a request body?

**Common mistakes**
- Validating only the body and trusting `params` and `query`.
- Validating after a database write has begun.
- Duplicating schemas in controller and service.

## How do you validate params and query, not just the body?

**Difficulty:** intermediate
**Tags:** express, validation, zod

**Short answer**
Define schemas for each input source and run them separately. Coerce query and param strings to numbers or booleans explicitly.

**Detailed answer**
`req.params` and `req.query` are always strings or arrays of strings. A route like `/users/abc` will otherwise pass `"abc"` to the database. Use a schema with `z.coerce.number().int().positive()` for identifiers and pagination, then replace the request field with the parsed result.

Query parameters can repeat (`?tag=a&tag=b`), so schemas should model arrays when the API allows them. Reject unexpected shapes rather than silently choosing the first value.

**Follow-up questions**
1. Why is `parseInt` alone insufficient?
2. How do you validate an optional boolean query flag?
3. What status code should invalid params return?

**Common mistakes**
- Assuming query values are numbers.
- Forgetting array-valued query parameters.
- Allowing an unbounded `limit`.

## How should validation errors be shaped?

**Difficulty:** beginner
**Tags:** express, validation, api-design

**Short answer**
Return a stable error code and field-level details, usually with 400 or 422, and never expose internal stack traces or database errors.

**Detailed answer**
A consistent shape lets clients display errors and lets tests assert behavior. A common format is `{ error: "validation_failed", fields: { email: ["Invalid email"] } }`. Use 422 when the syntax is valid but the content fails validation, or 400 consistently if that matches your API conventions.

The response should identify the field and the reason without echoing sensitive input. Log the request id for correlation.

**Follow-up questions**
1. When would you choose 400 over 422?
2. Should validation errors include the rejected value?
3. How do you localize messages?

**Common mistakes**
- Returning a bare string for every validation failure.
- Leaking ORM errors as validation errors.
- Having different error shapes per endpoint.

## What belongs in a controller versus a service?

**Difficulty:** intermediate
**Tags:** express, architecture, testing

**Short answer**
Controllers translate HTTP input and output; services implement business rules and transactions. Controllers should be thin and replaceable.

**Detailed answer**
A controller reads validated input, calls a service, and maps the result to a status code and response body. A service enforces invariants, coordinates repositories, and decides domain errors. A repository handles persistence details.

This separation makes services testable without an HTTP server and lets the same logic serve a CLI, a queue consumer, or a different transport.

**Follow-up questions**
1. Where should authorization checks live?
2. How do you map domain errors to status codes?
3. When is a repository abstraction worth it?

**Common mistakes**
- Putting SQL in controllers.
- Returning database records directly without a response contract.
- Making services depend on `req` or `res`.
