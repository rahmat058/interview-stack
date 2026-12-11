---
lesson: nestjs-dependency-injection
---

## How does Nest resolve constructor dependencies?

**Difficulty:** intermediate
**Tags:** nestjs, dependency-injection

**Options**
- [x] It reads constructor parameter types and explicit tokens, builds a dependency graph, and instantiates providers in dependency order.
- [ ] It reads JSON config files and injects dependencies by variable name.
- [ ] It resolves dependencies lazily on the first method call.
- [ ] It requires every dependency to be a string token.

**Short answer**
It reads constructor parameter types and explicit tokens, builds a dependency graph from module metadata, and instantiates providers in dependency order.

**Detailed answer**
At bootstrap, Nest scans each module's controllers and providers. Class parameters are resolved using emitted design metadata. Interface parameters need an explicit `@Inject("TOKEN")` because interfaces disappear at runtime.

If a dependency is missing or circular, bootstrap fails with a resolution error. That is a wiring problem, and it is better to see it at startup than during a request.

**Follow-up questions**
1. Why do interfaces need explicit tokens?
2. What causes a circular dependency?
3. Does Nest resolve dependencies lazily?

**Common mistakes**
- Injecting an interface without a token.
- Forgetting to register a provider in any module.
- Using `forwardRef` instead of fixing a module boundary.

## When should a provider be request-scoped?

**Difficulty:** advanced
**Tags:** nestjs, scopes, request

**Options**
- [x] Only when the provider itself must hold data tied to one request; prefer explicit context or `AsyncLocalStorage`.
- [ ] For every provider that reads the current user, to avoid race conditions.
- [ ] Whenever a provider logs a request, because logging is request-specific.
- [ ] Only for controllers, never for services.

**Short answer**
Only when the provider itself must hold data tied to one request, such as a request-specific client or tenant context. Prefer passing context explicitly or using `AsyncLocalStorage`.

**Detailed answer**
Request scope creates a new instance per request, and the scope propagates to every provider that injects it. A deep chain of request-scoped providers increases allocations and makes performance less predictable.

Most logging and tracing needs are better served by `AsyncLocalStorage`. Most tenant-aware clients can accept a tenant id as an argument. Use request scope when the object identity itself must be per request.

**Follow-up questions**
1. What happens to a singleton that injects a request-scoped provider?
2. How does `AsyncLocalStorage` solve request context?
3. Does request scope affect controllers?

**Common mistakes**
- Using request scope for a simple user id field.
- Not realizing the scope propagates upward.
- Sharing request-scoped data between concurrent requests.

## What is the difference between useClass, useValue, useFactory, and useExisting?

**Difficulty:** intermediate
**Tags:** nestjs, providers, custom-providers

**Options**
- [x] `useClass` instantiates a class, `useValue` supplies a ready value, `useFactory` computes it, and `useExisting` aliases another token.
- [ ] `useClass` supplies a value, `useValue` instantiates a class, `useFactory` aliases a token, and `useExisting` computes a value.
- [ ] All four create a new instance and ignore the token.
- [ ] `useFactory` is only for synchronous configuration and cannot inject dependencies.

**Short answer**
`useClass` instantiates a class, `useValue` provides a ready value, `useFactory` computes it (optionally async), and `useExisting` aliases another token.

**Detailed answer**
Custom providers decouple the token from construction. `useClass` is useful for swapping implementations, `useValue` for configuration and test mocks, `useFactory` for objects that need setup or secrets, and `useExisting` when two tokens should resolve to the same instance.

Factories can inject dependencies through the `inject` array and can be async, allowing database connections and secret loading during bootstrap.

**Follow-up questions**
1. How does an async factory affect startup?
2. When would you use a string token instead of a class?
3. How do you override a provider in a test?

**Common mistakes**
- Using `useValue` for an object that needs injected dependencies.
- Forgetting the `inject` array for a factory.
- Creating duplicate instances with two `useClass` entries instead of `useExisting`.

## How do you test a provider with a mock dependency?

**Difficulty:** beginner
**Tags:** nestjs, testing, dependency-injection

**Options**
- [x] Build a testing module with the provider under test and mocks for its dependencies, compile it, and resolve the provider from the module.
- [ ] Instantiate the provider with `new` and pass mocks manually.
- [ ] Mock the provider under test and assert that the mock was called.
- [ ] Import the production module without replacing any dependencies.

**Short answer**
Create a testing module, register the provider under test and a mock for each dependency, compile it, and resolve the provider from the module.

**Detailed answer**
`Test.createTestingModule({ providers: [...] })` builds a real injector. Replacing a repository or HTTP client with `useValue` exercises the same constructor injection as production without touching external systems.

Resolve the provider with `moduleRef.get(Provider)` and assert behavior. This keeps the test focused on logic while still validating the wiring.

**Follow-up questions**
1. How do you test a request-scoped provider?
2. When should you use the real provider instead of a mock?
3. How do you avoid leaking resources between tests?

**Common mistakes**
- Instantiating the provider with `new` instead of the testing module.
- Mocking the provider under test.
- Forgetting to close the module after the test.
