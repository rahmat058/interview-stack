---
title: Documents, collections, and schema design in MongoDB
summary: BSON documents, collections, the 16 MB ceiling, why a document is the unit of atomicity, application validation with Mongoose versus server-side $jsonSchema, the document model next to a relational one, atomicity and index rules, and production concerns for Express and NestJS.
difficulty: intermediate
topic: what-is-mongodb-and-how-is-it-different-from-sql
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [mongodb, mongoose, schema-design, documents, validation, express, nestjs]
objectives:
  - Explain documents, collections, BSON identifiers, and what a document write guarantees
  - Design a schema around access patterns rather than normalized tables
  - Validate documents with Mongoose in Express and NestJS, and with $jsonSchema on the server
  - Know when MongoDB is a worse fit than PostgreSQL
  - Diagnose document growth, collection scans, and write-concern mistakes
---

## Overview

MongoDB stores BSON documents in collections. A document is a JSON-like object with fields and nested objects or arrays. There is no fixed table schema at the database level, but production applications still need a schema: validation, indexes, and a deliberate shape.

The important difference from SQL is not "no schema." It is that **the document is the unit of atomicity and usually the unit of retrieval**. If two pieces of data are always read together, embedding them is often the right design.

The real life example in this lesson is the reviews service of a commerce platform at `shop.example.com`. MongoDB 7 runs as a three-node replica set, with about 40 million review documents and 8 million product documents. The product team originally stored reviews inside the product document:

```json
{ "_id": "SKU-1", "title": "Keyboard", "reviews": [ /* ... */ ] }
```

That worked until the best-selling SKU collected 12,400 reviews. Three things broke at once:

- The document reached 13 MB, so every product page fetch transferred 13 MB over the network and Mongo's own cache filled with a handful of giant records.
- Every `$push` of a new review rewrote the whole document, so a single review took tens of milliseconds and wrote far more I/O than the review's 400 bytes.
- The remaining headroom to the hard 16 MB limit was three months of traffic away.

The fix was to move reviews into their own collection with `productId` as a reference and a compound index on `(productId, createdAt)`, keeping only a bounded `ratingSummary` on the product document. The lesson generalizes: **the document boundary is a data-modeling decision with a hard physical limit attached**, and it is much cheaper to get it right before the data exists.

## What a document database does — and what it does not do

| MongoDB does | Why it is a good fit |
| --- | --- |
| Store a nested, self-contained aggregate as one record | A product with its attributes, variants, and price tiers is one read |
| Guarantee atomicity for a single-document write | A review and its rating summary update together, no transaction needed |
| Accept documents with different shapes in one collection | Versioned content, imports, and gradual rollouts without a migration |
| Enforce a validator on write | `$jsonSchema` rejects malformed documents server-side |
| Index nested fields and array elements | `reviews.rating` and `tags` are first-class index targets |
| Scale writes horizontally with sharding | A shard key distributes a large write volume |
| Run multi-document transactions on a replica set | Cross-collection invariants when you genuinely need them |
| Expire documents with a TTL index | Sessions, OTP codes, and short-lived events clean themselves up |
| Change-stream a collection | React to inserts and updates without polling |

| MongoDB does not do by itself | What to use instead |
| --- | --- |
| Enforce a schema without a validator | `$jsonSchema` or an application layer such as Mongoose |
| Join cheaply at read time | Embed deliberately, or `$lookup` with an early `$match` |
| Uniqueness across documents | A unique index; `unique: true` alone in a schema file does nothing |
| Atomicity across multiple documents | A transaction, or a redesign that keeps the invariant in one document |
| Store a document larger than 16 MB | GridFS, or split the document |
| Referential integrity | Application checks, or a background consistency job |
| Efficient ad-hoc reporting over many collections | A warehouse or a materialized summary collection |
| Cross-shard transactions at low latency | A shard key that colocates related documents |
| Prevent a collection scan | An index matched to the query, verified with `explain` |
| A stable, cheap `count` on a large collection | `estimatedDocumentCount`, or a maintained counter |

## How documents are stored

A collection is a set of BSON documents. The storage engine (WiredTiger by default) writes each document as a record in a file, with indexes as separate B-trees pointing at record ids. There is no fixed row width, so a document can grow in place and, when it can no longer fit, must be rewritten elsewhere.

```mermaid title="One document write through the storage engine"
flowchart LR
  Driver[Node.js driver] --> Primary[Primary node]
  Primary --> Parse[Parse BSON and run the validator]
  Parse --> Plan[Choose IXSCAN or COLLSCAN]
  Plan --> Fetch[Fetch the document from WiredTiger]
  Fetch --> Write{Write operation}
  Write -->|small change| InPlace[Update fields in the existing record]
  Write -->|document grows| Relocate[Rewrite the record elsewhere]
  InPlace --> Idx[Update every affected index entry]
  Relocate --> Idx
  Idx --> Journal[Append to the on-disk journal]
  Journal --> Ack[Acknowledge according to write concern]
  Ack --> Oplog[Replicate to secondaries through the oplog]
```

Four facts follow from that picture and account for most production surprises:

- **The 16 MB document limit is per document, not per collection.** A document that approaches it becomes slow to read, slow to write, and impossible to grow.
- **A growing document may be relocated.** MongoDB handles this, but relocation rewrites bytes and fragments the collection over time.
- **Every index on a field is updated on every write to that field.** Indexes are cheap to add and permanently expensive to keep.
- **Write concern decides when the driver hears "ok".** `w: 1` acknowledges from the primary; `w: "majority"` waits until a majority of voting members have applied the change.

> [!INFO]
> `ObjectId` is 12 bytes: a 4-byte creation timestamp, a 5-byte per-process random value, and a 3-byte counter. That makes it roughly time-ordered, which is why it is a reasonable default `_id` for append-heavy collections — but it is not a UUID replacement when an id must be unguessable or generated outside the database.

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

Three more properties of documents are worth naming because they change how you write queries:

- **Field order is preserved** and, in older comparison rules, significant for equality matching on whole sub-documents. Query on fields, not on the shape of an embedded object.
- **A missing field and a `null` field are not the same document, but many queries treat them alike.** `{ "preferences.theme": null }` matches both a document without `preferences` and one where `theme` is explicitly `null`. If the difference matters, use `$exists`.
- **Arrays are indexed per element.** A multikey index on `roles` has one entry per role, which makes `{ roles: "author" }` fast and makes the index larger than the field suggests.

## The document model versus the relational model

| Concern | PostgreSQL | MongoDB |
| --- | --- | --- |
| Unit of storage | Row in a table | Document in a collection |
| Schema | Enforced by the database | Enforced by application or validator |
| Relationships | Foreign keys and joins | Embedding or references plus `$lookup` |
| Transactions | Multi-statement by default | Multi-document on replica sets |
| Best fit | Strong invariants, joins, reporting | Bounded aggregates, flexible documents, high write volume |
| Scaling | Vertical, read replicas, sharding | Sharding built in |
| Atomicity boundary | The transaction | The document |
| Schema change | `ALTER TABLE` migration | Write a new shape, read both |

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

The relational side pays for a join on every read and gets referential integrity and a single source of truth for `products.price`. The document side pays for duplicated data and gets one read per screen.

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

The two validation layers are not interchangeable, and the difference shows up the first time a script, a migration, or a second service writes to the collection.

```ts tab="Mongoose" group="validation" groupTitle="Where the schema actually lives"
// Runs only in this process. `unique: true` merely declares an index;
// Mongoose never checks it before the write.
const ReviewSchema = new Schema(
  {
    productId: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    body: { type: String, required: true, maxlength: 4000 },
    helpfulVotes: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

ReviewSchema.index({ productId: 1, createdAt: -1 });

// Throws mongoose.Error.ValidationError before the driver is called.
await Review.create({ productId: "SKU-1", rating: 9, body: "great" });
```

```js tab="$jsonSchema" group="validation"
// Runs in the server, so every client is subject to it: scripts, other
// services, the shell, and the migration tool.
db.createCollection("reviews", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["productId", "userId", "rating", "body", "createdAt"],
      additionalProperties: false,
      properties: {
        _id: { bsonType: "objectId" },
        productId: { bsonType: "string", maxLength: 64 },
        userId: { bsonType: "objectId" },
        rating: { bsonType: "int", minimum: 1, maximum: 5 },
        body: { bsonType: "string", maxLength: 4000 },
        helpfulVotes: { bsonType: "int", minimum: 0 },
        createdAt: { bsonType: "date" },
      },
    },
  },
  validationLevel: "strict",
  validationAction: "error",
});

db.reviews.createIndex({ productId: 1, createdAt: -1 });

// Rejections surface as a write error, not an exception type you can catch
// by name, so match on the code: 121 means DocumentValidationFailure.
try {
  db.reviews.insertOne({ productId: "SKU-1", rating: 9 });
} catch (error) {
  print(error.code); // 121
}
```

`validationLevel: "moderate"` skips validation for documents that were already invalid, which is useful during a rollout and dangerous as a permanent setting. `additionalProperties: false` is the strongest form and the most expensive to evolve: every new field becomes a two-step deploy, so most teams leave it off and validate only the fields they care about.

> [!WARNING]
> `unique: true` in a Mongoose schema is not a validator. It creates an index once, at startup, and if the collection already contains duplicates the index build fails silently from the application's point of view — `autoIndex` logs and continues in some configurations. Always build the unique index explicitly in a migration and check that it exists, or the same email can be registered twice under load.

## The same entity in both databases

The clearest way to see the modeling difference is to build the same thing twice.

```sql tab="PostgreSQL" group="compare" groupTitle="A product with reviews, two ways"
CREATE TABLE products (
  id    TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  meta  JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE reviews (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id    TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  rating        SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body          TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX reviews_product_recent_idx
  ON reviews (product_id, created_at DESC);

-- Referential integrity and the rating range are enforced for every writer.
```

```js tab="MongoDB" group="compare"
// The aggregate is one document: the product carries a bounded summary,
// and reviews are a separate collection referenced by productId.
db.products.insertOne({
  _id: "SKU-1",
  title: "Keyboard",
  meta: { level: "advanced", warrantyMonths: 24 },
  ratingSummary: { count: 0, averageTimesTen: 0 },
});

db.reviews.createIndex({ productId: 1, createdAt: -1 });

// Users are not validated by a foreign key; the service checks on read
// and a nightly job reconciles orphans.
```

The trade is explicit. PostgreSQL makes an orphan review impossible. MongoDB makes the product page one read, and makes an orphan review possible — which is why the reviews service validates `userId` at write time and runs a reconciliation count as a health metric.

## Express integration

```ts tab="Express" group="app" groupTitle="Reviews API in both frameworks"
import { Router } from "express";
import { User } from "./user.model";
import { Review } from "./review.model";

export const users = Router();
export const reviews = Router();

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

reviews.get("/products/:productId/reviews", async (req, res, next) => {
  try {
    const rows = await Review.find({ productId: req.params.productId })
      .sort({ createdAt: -1 })
      .limit(50)
      .select({ body: 1, rating: 1, createdAt: 1 })
      .lean();
    res.json(rows);
  } catch (error) {
    next(error);
  }
});
```

```ts tab="NestJS" group="app"
// users/users.module.ts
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

// users/users.service.ts
import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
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

The `unique` index on `email` is what makes duplicate rejection safe. Mongoose's `unique: true` only creates the index; it does not validate before the write.

Register `MongooseModule.forRoot(process.env.MONGODB_URI!)` in the root module. Keep schema definitions in dedicated files and inject models by name.

## Atomicity and indexes

- A single-document write is atomic. Embedding a bounded child array means the parent and children change atomically.
- Multi-document transactions require a replica set. Use them when an invariant spans documents.
- Create indexes for every query shape: equality first, then sort. A collection scan in MongoDB is just as expensive as a sequential scan in SQL.
- Use `lean()` for read-only queries to skip Mongoose document hydration.
- Use projection to return only the fields the client needs.

MongoDB's own guidance for compound indexes is **ESR: Equality, Sort, Range**. Put the fields you match exactly first, then the field you sort by, then the range predicate. It is the same rule as PostgreSQL, stated in a different order, and for the same reason: a range predicate prevents the index from also providing the sort.

## Operations

- Enable authentication and TLS; do not expose MongoDB directly to the internet.
- Monitor slow queries with the database profiler and `explain("executionStats")`.
- Watch document growth. Unbounded arrays eventually hit the 16 MB document limit.
- Use write concern `majority` for data you cannot lose.
- Back up with consistent snapshots and test restores.

```js tab="Profiler" group="ops" groupTitle="Finding slow operations and index problems"
// Log every operation slower than 100 ms into system.profile.
db.setProfilingLevel(1, { slowms: 100 });

db.system.profile
  .find({ millis: { $gt: 200 } })
  .sort({ ts: -1 })
  .limit(20)
  .forEach((op) => print(op.op, op.ns, op.millis, JSON.stringify(op.command)));

db.setProfilingLevel(0);
```

```js tab="Index usage" group="ops"
// Which indexes are actually serving queries?
db.reviews.aggregate([{ $indexStats: {} }]).forEach((s) =>
  print(s.name, s.accesses.ops, s.since)
);

// An index with zero ops after a full traffic cycle is write cost only.
db.reviews.getIndexes();

// Collection and index sizes, plus document count.
const stats = db.reviews.stats();
print(stats.size, stats.storageSize, stats.totalIndexSize, stats.count);
```

```js tab="Live operations" group="ops"
// What is running right now, and why is it slow?
db.currentOp({
  active: true,
  secs_running: { $gte: 1 },
  "command.aggregate": { $exists: true },
});

// Kill a runaway operation by its opid rather than waiting for it.
db.killOp(opId);

// Replica set health and replication lag.
rs.status().members.forEach((m) =>
  print(m.name, m.stateStr, m.optimeDate ? m.optimeDate.toISOString() : "n/a")
);
```

Write concern is not a performance footnote; it is the durability contract. `w: 1` can lose a write if the primary dies before replication, and `j: true` decides whether the journal flush happens before the driver is told "ok". Choose per collection, not per server: reviews can tolerate `w: 1`, an order or a payment cannot.

> [!WARNING]
> `maxTimeMS` is not set by default on most driver operations. A single slow aggregation or an unindexed `find` on a large collection can occupy a connection and a queue slot indefinitely. Set `maxTimeMS` on every read path that a user is waiting on, and set the server-side `operationProfiling.slowOpThresholdMs` so the next one is visible before it becomes an incident.

## Bottlenecks

- **Unbounded arrays.** A `$push` into a growing array rewrites the document, and the document eventually approaches the 16 MB ceiling.
- **Collection scans.** A `find` without a matching index reads every document; on a 40 million document collection that is seconds, not milliseconds.
- **Index count on write-heavy collections.** Each indexed field costs an index update per write, and a multikey index costs one entry per array element.
- **WiredTiger cache pressure.** The cache defaults to a share of RAM; when the working set exceeds it, reads become disk reads.
- **Document size.** A large document is slower to read, slower to replicate, and occupies more cache for the same logical content.
- **Write conflicts.** Two concurrent updates to the same document cause a `WriteConflict` and a retry at the server.
- **Unacknowledged writes followed by a read.** Reading from a secondary with `readPreference: "secondary"` and `w: 1` writes gives you a stale page nobody can explain.
- **Arbiters and failover.** A replica set with an arbiter has no data-bearing majority; failover behaviour differs from what the diagram suggests.
- **Orphaned references.** Without foreign keys, a deleted user leaves reviews that break the page or silently disappear.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Embedded documents | Atomic, one read | Document growth and duplication |
| References | Flexible, normalized | Extra reads or `$lookup` |
| Application validation | Flexible and fast | Must be consistent across services |
| `$jsonSchema` validation | Enforced for every writer | Schema evolution becomes a deploy step |
| MongoDB transactions | Multi-document correctness | Replica set required; slower than one document |
| Flexible schema | Easy evolution | Accidental inconsistency |
| `w: "majority"` | Survives a primary failure | Higher write latency |
| `w: 1` | Fast acknowledgement | Can lose the last writes on failover |
| Sharding | Write and storage scale out | Shard key choice is hard to reverse |

## Common mistakes

- Treating "schemaless" as "no schema", then discovering that three services write three different shapes into one collection.
- Believing `unique: true` in a Mongoose schema validates, and shipping a duplicate-email bug.
- Embedding a growing array — reviews, events, messages — and calling the resulting 16 MB ceiling "an edge case".
- Indexing every field defensively and paying for it on every write.
- Using `find()` and filtering in JavaScript because the query was easier to write.
- Reading a value, changing it in the application, and writing it back, then expecting the same atomicity a conditional `updateOne` gives you.
- Running a multi-document transaction when a single-document redesign would have been atomic for free.
- Leaving `_id` as a raw `ObjectId` in a public API and letting clients enumerate creation order.
- Deploying with `w: 1` for data the finance team reconciles.
- Adding a `$jsonSchema` validator with `additionalProperties: false` to a live collection without first checking how many documents violate it.

## Metrics to watch

- Operations per second by type, and p99 latency per operation from `serverStatus().opcounters` and the profiler.
- `totalDocsExamined` versus `nReturned` from `explain("executionStats")` on the top queries.
- Collection scan count, which should trend to zero on user-facing collections.
- `$indexStats` ops per index; anything at zero after a traffic cycle is a candidate for removal.
- Document size distribution and the largest documents in each collection.
- Replica set lag in seconds, and the oplog window in hours.
- Write concern errors, `WriteConflict` rates, and primary failover events.
- WiredTiger cache used versus configured, and pages read from disk.
- Orphan count from the reconciliation job, which should stay at zero.
- Connections per node versus `maxIncomingConnections`.

## Key takeaways

- MongoDB is schemaless at the database level, not in your application.
- Design documents around access patterns and bounded aggregates.
- A single document is the atomic unit; use transactions only when an invariant spans documents.
- Indexes and validation are still required for production, and `unique: true` is an index, not a validator.
- The 16 MB document limit is a design constraint, not an edge case.
- Choose write concern per collection, because it is the durability contract.

## Next

Read [Embedding vs referencing](/topics/what-is-the-difference-between-embedding-and-referencing) for the core MongoDB modeling decision, and [Aggregation pipelines](/topics/what-is-the-aggregation-pipeline) for querying documents at scale. For the relational side of the same decisions, read [Relational modeling and schema design in PostgreSQL](/topics/relational-modeling-and-schema-design).
