---
lesson: nestjs-modules-controllers-providers
---

## What is the difference between providers, controllers, and imports?

**Difficulty:** beginner
**Tags:** nestjs, modules, providers

**Short answer**
Controllers declare routes, providers contain injectable logic, and imports bring other modules' exported providers into the current module.

**Detailed answer**
A controller is the HTTP boundary and is registered in the `controllers` array of a module. A provider is anything the injector can create, usually a service, and is registered in `providers`. `imports` pulls in modules whose exported providers this module needs.

A module is a boundary: declaring a provider makes it visible inside that module; exporting it makes it visible to importers.

**Follow-up questions**
1. Can a controller be injected into another controller?
2. What happens if a provider is declared twice in different modules?
3. Why are modules described as the unit of encapsulation?

**Common mistakes**
- Putting services in `controllers`.
- Importing a provider class directly instead of importing its module.
- Expecting a module's non-exported providers to be globally available.

## Why can't another module inject a provider that isn't exported?

**Difficulty:** intermediate
**Tags:** nestjs, modules, encapsulation

**Short answer**
The injector only exposes providers listed in a module's `exports` array. Declaring a provider makes it available inside its own module, not outside it.

**Detailed answer**
Module encapsulation is deliberate. If every provider were globally visible, module boundaries would be meaningless and dependencies would become impossible to trace. To share a service, export it from the owning module and import that module where it is needed.

`@Global()` modules are the exception, but they should be reserved for truly application-wide concerns such as configuration.

**Follow-up questions**
1. What error does Nest throw when a provider is not available?
2. How do re-exports work?
3. When is `@Global()` justified?

**Common mistakes**
- Adding the provider to the consumer module instead of importing the owner.
- Exporting every provider by default.
- Using `@Global()` to avoid designing boundaries.

## Are NestJS providers singletons?

**Difficulty:** intermediate
**Tags:** nestjs, providers, scopes

**Short answer**
Yes, by default. Each provider has one instance per application unless you declare request or transient scope.

**Detailed answer**
Singleton scope is efficient and predictable, but it also means shared mutable state persists across requests. Storing a user id or a request object on a singleton service leaks data between users.

Request-scoped providers get a new instance per request, but the scope propagates to every provider that injects them. Transient providers create a new instance per consumer. Both increase allocation and tracing complexity.

**Follow-up questions**
1. What happens to a singleton that injects a request-scoped provider?
2. How would you store request context instead of using request scope?
3. Why does scope propagation surprise teams?

**Common mistakes**
- Storing request state on a singleton.
- Making an entire service request-scoped for one field.
- Assuming transient means per request.

## How do you bootstrap a NestJS application?

**Difficulty:** beginner
**Tags:** nestjs, bootstrap, modules

**Short answer**
Create the application from the root module with `NestFactory.create(AppModule)`, configure global components, then call `app.listen(port)`.

**Detailed answer**
The root module imports feature modules and declares global providers. Bootstrap is the place for global pipes, filters, interceptors, CORS, shutdown hooks, and the listening port.

Keeping configuration out of controllers makes behavior consistent across every route.

**Follow-up questions**
1. Where would you register a global validation pipe?
2. How do you enable graceful shutdown?
3. What is the difference between `app.useGlobalPipes` and an `APP_PIPE` provider?

**Common mistakes**
- Forgetting to import a feature module in the root module.
- Registering global pipes inside a feature module.
- Calling `listen` before configuring global middleware.
