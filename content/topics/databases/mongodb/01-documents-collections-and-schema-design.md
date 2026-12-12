---
title: Documents, collections, and schema design in MongoDB
summary: BSON documents, collections, validation, Mongoose in Express and NestJS, atomicity, indexes, and how the document model differs from SQL.
difficulty: intermediate
topic: what-is-mongodb-and-how-is-it-different-from-sql
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [mongodb, mongoose, schema-design, documents, express, nestjs]
objectives:
  - Explain documents, collections, and BSON identifiers
  - Design a schema around access patterns rather than normalized tables
  - Validate documents with Mongoose in Express and NestJS
  - Know when MongoDB is a worse fit than PostgreSQL
---

## Overview

MongoDB stores BSON documents in collections. A document is a JSON-like object with fields and nested objects or arrays. There is no fixed table schema at the database level, but production applications still need a schema: validation, indexes, and a deliberate shape.

The important difference from SQL is not "no schema." It is that **the document is the unit of atomicity and usually the unit of retrieval**. If two pieces of data are always read together, embedding them is often the right design.

## Documents and collections

A user document:

```json title="users collection"
{
  "_id": { "$oid": "66f1c2a3b4d5e6f7a8b9c0d1" },
  "email": "ada@example.com",
  "displayName": "Ada",
  "preferences": {
    "theme": "dark",
    "emailOptIn": true
  },
  "roles": ["author", "reviewer"],
  "createdAt": { "$date": "2026-01-01T00:00:00Z" }
}
```

- `_id` is unique per collection and indexed by default. Let MongoDB generate `ObjectId`s, or supply a stable UUID.
- Fields can differ between documents. That flexibility is useful for evolving data, but it shifts validation responsibility to the application or to schema validation rules.
- Arrays and embedded objects are first-class. Use them when the child data is bounded and read with the parent.

## Relational vs document model

| Concern | PostgreSQL | MongoDB |
| --- | --- | --- |
| Unit of storage | Row in a table | Document in a collection |
| Schema | Enforced by the database | Enforced by application or validator |
| Relationships | Foreign keys and joins | Embedding or references plus `$lookup` |
| Transactions | Multi-statement by default | Multi-document on replica sets |
| Best fit | Strong invariants, joins, reporting | Bounded aggregates, flexible documents, high write volume |
| Scaling | Vertical, read replicas, sharding | Sharding built in |

The question in an interview is not "which is better." It is "which shape fits these access patterns and invariants."

```mermaid title="Row versus document shape"
flowchart LR
  subgraph Relational
    O[(orders)] --> OI[(order_items)]
    O --> C[(customers)]
    OI --> P[(products)]
  end
  subgraph Document
    D["order document"] --> Lines["items[] embedded"]
    D --> Cust["customer snapshot"]
  end
```

## Schema design and validation

```ts title="express/user.model.ts"
import { Schema, model } from "mongoose";

const PreferencesSchema = new Schema(
  {
    theme: { type: String, enum: ["light", "dark"], default: "light" },
    emailOptIn: { type: Boolean, default: true },
  },
  { _id: false }
);

const UserSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    displayName: { type: String, required: true, maxlength: 80 },
    preferences: { type: PreferencesSchema, default: () => ({}) },
    roles: { type: [String], default: ["reader"] },
  },
  { timestamps: true }
);

UserSchema.index({ "preferences.emailOptIn": 1 });

export const User = model("User", UserSchema);
```

Mongoose validation runs in the application before the write. It is not a substitute for database constraints under concurrent writes, but it catches most malformed input early. For stricter server-side validation, use MongoDB schema validators with `$jsonSchema`.

## Express integration

```ts title="express/users.routes.ts"
import { Router } from "express";
import { User } from "./user.model";

export const users = Router();

users.post("/users", async (req, res, next) => {
  try {
    const user = await User.create({
      email: req.body.email,
      displayName: req.body.displayName,
    });
    res.status(201).json(user);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      return res.status(409).json({ error: "email_taken" });
    }
    next(error);
  }
});

users.get("/users/:id", async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).lean();
    if (!user) return res.status(404).json({ error: "not_found" });
    res.json(user);
  } catch (error) {
    next(error);
  }
});
```

The `unique` index on `email` is what makes duplicate rejection safe. Mongoose's `unique: true` only creates the index; it does not validate before the write.

## NestJS integration

```ts title="nestjs/users/users.module.ts"
import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { User, UserSchema } from "./user.schema";
import { UsersService } from "./users.service";
import { UsersController } from "./users.controller";

@Module({
  imports: [MongooseModule.forFeature([{ name: User.name, schema: UserSchema }])],
  providers: [UsersService],
  controllers: [UsersController],
})
export class UsersModule {}
```

```ts title="nestjs/users/users.service.ts"
import { Injectable, ConflictException, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { User, UserDocument } from "./user.schema";

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private readonly users: Model<UserDocument>) {}

  async create(input: { email: string; displayName: string }) {
    try {
      return await this.users.create(input);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new ConflictException("email_taken");
      }
      throw error;
    }
  }

  async findById(id: string) {
    const user = await this.users.findById(id).lean();
    if (!user) throw new NotFoundException("not_found");
    return user;
  }
}
```

Register `MongooseModule.forRoot(process.env.MONGODB_URI!)` in the root module. Keep schema definitions in dedicated files and inject models by name.

## Atomicity and indexes

- A single-document write is atomic. Embedding a bounded child array means the parent and children change atomically.
- Multi-document transactions require a replica set. Use them when an invariant spans documents.
- Create indexes for every query shape: equality first, then sort. A collection scan in MongoDB is just as expensive as a sequential scan in SQL.
- Use `lean()` for read-only queries to skip Mongoose document hydration.
- Use projection to return only the fields the client needs.

## Production notes

- Enable authentication and TLS; do not expose MongoDB directly to the internet.
- Monitor slow queries with the database profiler and `explain("executionStats")`.
- Watch document growth. Unbounded arrays eventually hit the 16 MB document limit.
- Use write concern `majority` for data you cannot lose.
- Back up with consistent snapshots and test restores.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Embedded documents | Atomic, one read | Document growth |
| References | Flexible, normalized | Extra reads or `$lookup` |
| Application validation | Flexible and fast | Must be consistent across services |
| MongoDB transactions | Multi-document correctness | Replica set required |
| Flexible schema | Easy evolution | Accidental inconsistency |

## Key takeaways

- MongoDB is schemaless at the database level, not in your application.
- Design documents around access patterns and bounded aggregates.
- A single document is the atomic unit; use transactions only when an invariant spans documents.
- Indexes and validation are still required for production.

## Next

Read [Embedding vs referencing](/topics/what-is-the-difference-between-embedding-and-referencing) for the core MongoDB modeling decision, and [Aggregation pipelines](/topics/what-is-the-aggregation-pipeline) for querying documents at scale.
