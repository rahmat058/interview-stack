---
title: Modules, controllers, and providers
summary: The three building blocks of a NestJS application and how they compose into a module graph.
difficulty: beginner
catalogTracks: [backend-system-design]
tags: [nestjs, modules, controllers, providers]
objectives:
  - Explain what each of the three core NestJS building blocks does
  - Register and export providers through modules
  - Trace an HTTP request from controller to service
---

## Overview

NestJS organizes a backend around three concepts:

- **Modules** define boundaries and wire dependencies.
- **Controllers** declare HTTP routes and translate request data.
- **Providers** (usually services) contain the application logic and are managed by the dependency-injection container.

A root module boots the application. Feature modules group related controllers and providers. The framework handles instantiation, routing, and request plumbing.

## Why it matters

NestJS is opinionated on purpose. If you understand modules and providers, the rest of the framework becomes predictable:

- why a service is unavailable in a controller until it is provided or imported
- why providers are singletons by default
- why exporting a provider is different from declaring it
- why circular module imports need explicit handling

These are the questions that separate "I used Nest once" from "I can structure a Nest service."

## The module graph

```mermaid title="A small feature module graph"
flowchart TD
  APP[AppModule] --> CATS[CatsModule]
  APP --> CONFIG[ConfigModule]
  CATS --> CC[CatsController]
  CATS --> CS[CatsService]
  CS --> CR[CatsRepository]
  CR --> DB[(Database)]
  CATS -. exports .-> OTHER[OtherModule that imports CatsModule]
```

Modules are the unit of encapsulation. A provider declared in `CatsModule` is visible inside that module. To use it from another module, `CatsModule` must export it and the other module must import `CatsModule`.

## A complete feature

```ts title="cats/cats.service.ts"
import { Injectable, NotFoundException } from "@nestjs/common";

export interface Cat {
  id: number;
  name: string;
  age: number;
}

@Injectable()
export class CatsService {
  private readonly cats: Cat[] = [];
  private nextId = 1;

  findAll(): Cat[] {
    return this.cats;
  }

  findOne(id: number): Cat {
    const cat = this.cats.find((item) => item.id === id);
    if (!cat) throw new NotFoundException(`Cat ${id} not found`);
    return cat;
  }

  create(name: string, age: number): Cat {
    const cat = { id: this.nextId++, name, age };
    this.cats.push(cat);
    return cat;
  }
}
```

```ts title="cats/cats.controller.ts"
import { Body, Controller, Get, Param, ParseIntPipe, Post } from "@nestjs/common";
import { CatsService } from "./cats.service.js";

@Controller("cats")
export class CatsController {
  constructor(private readonly catsService: CatsService) {}

  @Get()
  findAll() {
    return this.catsService.findAll();
  }

  @Get(":id")
  findOne(@Param("id", ParseIntPipe) id: number) {
    return this.catsService.findOne(id);
  }

  @Post()
  create(@Body() body: { name: string; age: number }) {
    return this.catsService.create(body.name, body.age);
  }
}
```

```ts title="cats/cats.module.ts"
import { Module } from "@nestjs/common";
import { CatsController } from "./cats.controller.js";
import { CatsService } from "./cats.service.js";

@Module({
  controllers: [CatsController],
  providers: [CatsService],
  exports: [CatsService],
})
export class CatsModule {}
```

```ts title="app.module.ts"
import { Module } from "@nestjs/common";
import { CatsModule } from "./cats/cats.module.js";

@Module({
  imports: [CatsModule],
})
export class AppModule {}
```

```ts title="main.ts"
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

void bootstrap();
```

## Providers are not just services

A provider is anything the injector can create and inject. It can be a service, a repository, a factory result, a configuration object, or a strategy. The `@Injectable()` decorator marks a class as a candidate for injection. Custom provider syntax lets you choose how it is created:

```ts title="database.module.ts"
@Module({
  providers: [
    {
      provide: "DATABASE_CONNECTION",
      useFactory: async (config: ConfigService) => createPool(config.get("DATABASE_URL")),
      inject: [ConfigService],
    },
  ],
  exports: ["DATABASE_CONNECTION"],
})
export class DatabaseModule {}
```

## Request flow inside a module

1. Nest receives the HTTP request.
2. Global and module middleware run.
3. The router selects the controller method by path and verb.
4. Guards, pipes, and interceptors run around the handler (covered in a later lesson).
5. The controller calls providers and returns a value.
6. Nest serializes the returned object as JSON by default.

Controllers should stay thin. A controller that formats responses, queries the database, and sends emails is a controller that cannot be reused or tested easily.

## Production notes

- Organize by feature, not by technical type. `users/`, `orders/`, and `billing/` age better than a global `controllers/` folder.
- Keep modules cohesive. If a module needs half of another module's providers, the boundary is probably wrong.
- Export only what other modules genuinely need. Everything exported becomes part of the module's public surface.
- Prefer constructor injection over property injection; dependencies become explicit and testable.
- Use `@Global()` sparingly. Global modules hide dependencies and make unit tests harder.
- Register global concerns (validation pipe, exception filter, logging interceptor) once in the bootstrap or app module.

## Trade-offs

| Choice | Benefit | Cost |
| --- | --- | --- |
| Feature modules | Encapsulation and discoverability | More files than a flat Express app |
| DI container | Testability and lifecycle management | Indirection and learning curve |
| Singleton providers | Efficient and predictable | Shared mutable state is dangerous |
| Global modules | Convenience | Hidden coupling |

## Common mistakes

- Declaring a provider but not exporting it, then importing the module elsewhere and wondering why injection fails.
- Treating `imports` and `providers` as interchangeable.
- Storing request-specific state in a singleton service.
- Putting database queries directly in controllers.
- Creating circular module dependencies without `forwardRef` or a shared module.

## Key takeaways

- Modules declare boundaries; controllers define transport; providers hold logic.
- A provider is module-scoped unless exported and imported.
- DI is constructor-based and singleton by default.
- Keep feature modules cohesive and controllers thin.

## Next

Continue with [dependency injection and providers](/topics/nestjs-dependency-injection) to control how those objects are created and scoped.
