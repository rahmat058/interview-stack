---
title: Embedding vs referencing in MongoDB
summary: A decision framework for bounded aggregates, the real costs of duplication, populate and $lookup without N+1 or joined collections, snapshot versus cache fields, migrating an embedded array to a reference, and the same model in PostgreSQL.
difficulty: intermediate
topic: what-is-the-difference-between-embedding-and-referencing
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [mongodb, mongoose, embedding, referencing, lookup, denormalization, express, nestjs]
objectives:
  - Decide between embedding and referencing using access patterns and write behaviour
  - Recognize when an embedded array is dangerously unbounded
  - Implement both approaches with Mongoose without hidden N+1 queries
  - Use populate and $lookup without joining a whole collection
  - Migrate an embedded array to a reference without breaking reads
---

## Overview

MongoDB gives you two ways to model a relationship:

- **Embed** the child document inside the parent.
- **Reference** the child by id and resolve it later.

The choice is driven by how the data is read and updated, not by a normalization rule. Embed when the child is bounded and always read with the parent. Reference when the child is large, shared, independently queried, or updated frequently.

The real life example in this lesson is the order service of the commerce platform, holding 4.2 million orders. The original order document embedded a full copy of the customer profile:

```json
{
  "_id": "o_9f21",
  "customer": { "id": "u_42", "name": "Ada", "email": "ada@example.com", "tier": "gold" },
  "lines": [ { "sku": "SKU-1", "quantity": 2, "unitPriceMinor": 12900 } ],
  "totalMinor": 25800
}
```

It looked convenient — one read for the order page, no join. Then two things happened:

- A support tool changed a customer's display name. The job that fanned the change out to every order rewrote 9,400 documents for a single customer, took 40 minutes, and left a backlog that made "rename" a support escalation.
- The invoice PDF read `customer.name` from the order while the account page read it from `users`. During the 40-minute window the two screens disagreed, and finance could not say which name belonged on the invoice.

The fix was not "reference everything". It was to separate the two kinds of duplication that had been conflated:

- `customer.name` and `customer.email` on an order are **snapshots**. They must not change, because the invoice has to show the buyer as they were.
- `customer.tier` was a **cache** of live data, and nobody needed it on the order at all.

The lesson: embedding versus referencing is not one decision per relationship. It is one decision per field, and each duplicated field needs a stated policy.

## What embedding and referencing each give you — and what they cost

| Embedding gives you | Cost you accept |
| --- | --- |
| One read returns the whole aggregate | The parent document grows with every child |
| Atomic updates across parent and children | The whole document is rewritten on a growing `$push` |
| No join and no second round trip | Duplication that must be refreshed or frozen |
| Children die with the parent automatically | No independent query path without an index on the array |
| A natural fit for value objects such as order lines | A hard 16 MB ceiling per document |

| Referencing gives you | Cost you accept |
| --- | --- |
| Unbounded growth — the child count is irrelevant | A second read, `populate`, or `$lookup` per access |
| One source of truth for shared data | No referential integrity unless the application enforces it |
| Independent querying, indexing, and paging of children | Orphan risk when a parent is deleted |
| Small, stable parent documents | Consistency between two writes is now your job |

| Referencing does not give you by itself | What to do instead |
| --- | --- |
| Joins that are as cheap as embedding | Embed the bounded part; denormalize the fields you always need |
| Cascade delete | Delete children in the same transaction, or accept orphans and reconcile |
| Atomic cross-document writes | A transaction on a replica set, or a redesign |
| Cheap aggregation across collections | `$lookup` with an early `$match`, or a materialized summary |

## How the decision is made

The decision matrix below is the mechanism: every question is a property of the access pattern, and a single "no" on a bounded aggregate is enough to switch from embedding to referencing.

| Question | Embed | Reference |
| --- | --- | --- |
| Is the child always read with the parent? | Yes | No |
| Is the child array bounded? | Yes | No |
| Is the child shared by many parents? | No | Yes |
| Is the child updated independently and often? | No | Yes |
| Do you need atomic updates across both? | Yes | Use a transaction |
| Is the child large or binary? | No | Yes |

An order with a handful of line items is a classic embed. A user's order history is a classic reference: orders grow without bound and are queried on their own.

```mermaid title="Embedding versus referencing"
flowchart LR
  Order["Order document"] --> Items["items[] embedded"]
  Order --> UserRef["customerId reference"]
  UserRef --> User["User document"]
  Items --> ProductRef["productId reference"]
  ProductRef --> Product["Product document"]
```

Three additions to the matrix that the table cannot express:

- **Bounded means bounded by the domain, not by today's data.** A conference talk has a handful of speakers; a product has an unknown number of reviews. If you cannot write down the maximum, reference it.
- **The read pattern decides, and the read pattern changes.** Reviews were read with the product until the product page started paging them. The model had to change with the product, not with the data volume.
- **"Updated often" is about contention, not frequency.** A field updated once a day is fine to duplicate if it never conflicts; a counter updated by every request is not, even if the document is small.

## Embedding example

```ts title="mongo/order.model.ts"
import { Schema, model } from "mongoose";

const OrderLineSchema = new Schema(
  {
    sku: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPriceMinor: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const OrderSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: { type: String, enum: ["pending", "paid", "shipped"], default: "pending" },
    lines: { type: [OrderLineSchema], required: true },
    totalMinor: { type: Number, required: true },
  },
  { timestamps: true }
);

export const Order = model("Order", OrderSchema);
```

Reading an order returns its lines in one query. Updating a line is a single-document update, which is atomic:

```ts title="mongo/order.repository.ts"
export async function addLine(orderId: string, line: OrderLineInput) {
  return Order.findByIdAndUpdate(
    orderId,
    {
      $push: { lines: line },
      $inc: { totalMinor: line.unitPriceMinor * line.quantity },
    },
    { new: true }
  ).lean();
}
```

Embedding is safe here because the number of lines per order is bounded and the lines have no independent identity outside the order.

`_id: false` on the line sub-schema is a deliberate choice: order lines are values, not entities. If a line ever needs to be addressed on its own — refunded individually, tracked in a separate fulfilment system — then it needs a stable id, and at that point the reference conversation has already started.

## Referencing example

A user's orders should not be embedded in the user document. The array grows forever, and orders are queried independently.

```ts title="mongo/user-order.model.ts"
const OrderSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: String,
    totalMinor: Number,
  },
  { timestamps: true }
);

OrderSchema.index({ userId: 1, createdAt: -1 });
```

Now each order is its own document. Reading a user's recent orders is a single indexed query:

```ts title="mongo/order.repository.ts"
export async function recentOrders(userId: string) {
  return Order.find({ userId }).sort({ createdAt: -1 }).limit(20).lean();
}
```

## Resolving the same read three ways

The order page needs the customer's name next to the order total. There are exactly three ways to produce that page, and they differ in round trips and in what happens when a name changes.

```ts tab="Embedded" group="resolve" groupTitle="The customer name next to the order: three implementations"
// One read, zero extra round trips, and the name is frozen at order time.
// Correct for an invoice; wrong for a "current profile" widget.
const order = await Order.findById(orderId).lean();
// order.customerSnapshot.name is whatever it was when the order was placed
```

```ts tab="populate" group="resolve"
// Two round trips: the order, then one $in query for the referenced user.
const order = await Order.findById(orderId)
  .populate("userId", "displayName email")
  .lean();

// order.userId is now the user document. Mongoose batches across the result
// set, so a list of 100 orders is still one extra query per populate path.
```

```ts tab="$lookup" group="resolve"
// One round trip, and the join happens inside the server.
const [order] = await Order.aggregate([
  { $match: { _id: orderId } },
  {
    $lookup: {
      from: "users",
      localField: "userId",
      foreignField: "_id",
      as: "customer",
      pipeline: [{ $project: { displayName: 1, email: 1 } }],
    },
  },
  { $unwind: { path: "$customer", preserveNullAndEmptyArrays: true } },
]);
```

The choice is not stylistic:

| Approach | Round trips | Freshness | Works across a shard boundary |
| --- | --- | --- | --- |
| Embedded snapshot | 0 | Frozen at write time | Yes |
| `populate` | 2 | Current | Yes, two queries |
| `$lookup` | 1 | Current | Yes, but the join is per shard |

`preserveNullAndEmptyArrays: true` matters more than it looks: a plain `$unwind` silently drops orders whose customer was deleted, and the page then shows fewer orders than the user placed.

## populate

Mongoose `populate` replaces a referenced id with the referenced document. It is convenient, but it issues additional queries.

```ts title="mongo/populate.ts"
const order = await Order.findById(orderId)
  .populate("userId", "email displayName")
  .lean();
```

Under the hood, `populate` is an extra query per reference path, not a join. For a list of 100 orders, populate across `userId` is one extra query, not 100, because Mongoose batches by default. Still, be explicit about the fields you need.

Two `populate` behaviours cause real incidents:

- **Nested populate multiplies.** `.populate({ path: "lines.product" })` over 100 orders each with 8 lines can issue a `$in` query with hundreds of ids, and a second level adds another query. The first time it is fine; the time the review list grows to 5,000 documents it is a timeout.
- **Populate against a missing reference returns `null`, not an error.** Code that reads `order.userId.displayName` then throws a `TypeError`, which is reported as a 500 rather than as the referential-integrity problem it is.

> [!INFO]
> `populate` issues its extra query only when the field is actually selected. If you `.select()` the order without `userId`, populate cannot resolve anything and silently returns nothing for that path. That is why `populate` bugs so often look like "the field is sometimes missing" rather than like an error.

## $lookup and $unwind

When you need a real join, use the aggregation pipeline:

```ts title="mongo/aggregation-lookup.js"
db.orders.aggregate([
  { $match: { status: "paid" } },
  {
    $lookup: {
      from: "users",
      localField: "userId",
      foreignField: "_id",
      as: "user",
    },
  },
  { $unwind: "$user" },
  { $project: { totalMinor: 1, "user.email": 1, createdAt: 1 } },
  { $sort: { createdAt: -1 } },
  { $limit: 20 },
]);
```

`$lookup` is a left outer join. `$unwind` flattens the array into one document per match. Put `$match` and `$sort` before `$lookup` whenever possible so you join fewer documents.

The stage order in that snippet is not ideal, and it is worth saying why. `$sort` and `$limit` after the join cannot use the index on `orders`, so the pipeline sorts every paid order and then joins all of them. Moving `$sort` and `$limit` before `$lookup` makes the join run 20 times instead of a hundred thousand:

```js title="mongo/aggregation-lookup-fixed.js"
db.orders.aggregate([
  { $match: { status: "paid" } },
  { $sort: { createdAt: -1 } },   // served by { status: 1, createdAt: -1 }
  { $limit: 20 },                 // join 20 documents, not the whole collection
  {
    $lookup: {
      from: "users",
      localField: "userId",
      foreignField: "_id",
      as: "user",
      pipeline: [{ $project: { email: 1, displayName: 1 } }],
    },
  },
  { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
]);
```

A pipeline-form `$lookup` with its own `$project` also avoids fetching the entire user document just to print an email address.

## Consistency and duplication

Embedding duplicates data. If the duplicated value changes, you must update every copy.

- **Immutable snapshots** — an order line stores `unitPriceMinor` at purchase time. Duplication is intentional and correct.
- **Mutable shared data** — a user's display name embedded in every comment must be updated everywhere, or you accept stale display names. Referencing avoids the fan-out.

State the policy explicitly: which duplicated fields are snapshots, and which are denormalized caches with a refresh job.

| Duplicated field | Kind | Policy |
| --- | --- | --- |
| `lines[].unitPriceMinor` | Snapshot | Never updated; the price at purchase is the truth |
| `customerSnapshot.name` | Snapshot | Written once at order creation, printed on invoices |
| `ratingSummary.count` | Cache | Maintained by the review write path, reconciled nightly |
| `lastCommentPreview` on a post | Cache | Refreshed on comment insert, allowed to be stale by minutes |
| `user.displayName` in comments | Should be a reference | Read through `populate` or denormalized with a fan-out job |

The distinction has an operational consequence. A snapshot needs no job and no monitoring: it is correct by construction. A cache needs a refresh path, an owner, a staleness bound, and an alert when the reconciliation count drifts. If you cannot name the owner, the field should be a reference.

> [!WARNING]
> Migrating an embedded array to a reference is a two-phase operation, not a single deploy. Write both shapes during the transition and read the new one only after the backfill has caught up. A cutover that reads the new collection before the backfill finishes shows users an empty history — and the bug is invisible in staging, where the backfill always finishes instantly.

## The same model in PostgreSQL

```sql tab="PostgreSQL" group="compare" groupTitle="Orders and customers, both engines"
-- The customer is a row, and the order points at it. The invoice-time values
-- are copied into the order because they must not change later.
CREATE TABLE orders (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  customer_name      TEXT NOT NULL,   -- snapshot at order time
  customer_email     TEXT NOT NULL,   -- snapshot at order time
  total_minor        BIGINT NOT NULL CHECK (total_minor >= 0),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_lines (
  order_id        UUID NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  sku             TEXT NOT NULL,
  quantity        INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_minor BIGINT NOT NULL,
  PRIMARY KEY (order_id, sku)
);

CREATE INDEX orders_user_recent_idx ON orders (user_id, created_at DESC);
```

```ts tab="MongoDB" group="compare"
// The same shape: a reference for identity, a snapshot for history, and an
// embedded bounded array for the lines.
const OrderSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    customerSnapshot: {
      name: { type: String, required: true },
      email: { type: String, required: true },
    },
    lines: { type: [OrderLineSchema], required: true },
    totalMinor: { type: Number, required: true, min: 0 },
  },
  { timestamps: true }
);

OrderSchema.index({ userId: 1, createdAt: -1 });
```

The two models agree on the important part: identity is a reference, history is a snapshot, and the bounded child collection is either an embedded array or a child table with a foreign key. The difference is who enforces it — `REFERENCES` and `CHECK` in PostgreSQL, the write path and validators in MongoDB.

## Express and NestJS

```ts tab="Express" group="app" groupTitle="Order endpoints in both frameworks"
router.get("/users/:userId/orders", async (req, res, next) => {
  try {
    const orders = await Order.find({ userId: req.params.userId })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();
    res.json(orders);
  } catch (error) {
    next(error);
  }
});

router.post("/orders/:orderId/lines", async (req, res, next) => {
  try {
    const order = await addLine(req.params.orderId, req.body);
    if (!order) return res.status(404).json({ error: "order_not_found" });
    res.status(201).json(order);
  } catch (error) {
    next(error);
  }
});
```

```ts tab="NestJS" group="app"
@Injectable()
export class OrdersService {
  constructor(@InjectModel(Order.name) private readonly orders: Model<OrderDocument>) {}

  recent(userId: string) {
    return this.orders.find({ userId }).sort({ createdAt: -1 }).limit(20).lean();
  }

  addLine(orderId: string, line: OrderLineInput) {
    return this.orders
      .findByIdAndUpdate(
        orderId,
        {
          $push: { lines: line },
          $inc: { totalMinor: line.unitPriceMinor * line.quantity },
        },
        { new: true }
      )
      .lean();
  }

  // A read that needs live profile data: populate one path, projection limited.
  orderWithCustomer(orderId: string) {
    return this.orders
      .findById(orderId)
      .populate("userId", "displayName email")
      .lean();
  }
}
```

Keep the model decision visible at the service boundary. A controller that calls `populate` does not look expensive; a repository method named `orderWithCustomer` does, and a reviewer will ask whether the extra round trip is worth it.

## Operations

- Never embed an unbounded array. The 16 MB document limit is a hard ceiling, and large arrays make updates expensive.
- Index the reference field (`userId`) and the sort field together.
- Use projection to avoid returning large embedded subtrees you do not need.
- Prefer `$lookup` only after filtering; joining the whole collection first is slow.
- Use transactions when an invariant spans multiple documents and the deployment is a replica set.
- Run a periodic reconciliation for orphaned references, and alert when the count is non-zero.
- Track the p99 document size per collection; a rising trend is the earliest warning of an embedding problem.
- Give every duplicated field a named policy in the schema comment, and delete the ones nobody can justify.

## Bottlenecks

- **Unbounded `$push`.** The document rewrite cost grows with the array, so the slowest writes are on the most popular parent.
- **Fan-out updates.** An embedded field that changes forces one write per parent document; the job's duration scales with popularity.
- **`$lookup` over an unindexed `foreignField`.** The join degrades to a scan of the foreign collection per left-hand document.
- **`populate` over a large result set.** The `$in` query grows with the page size and can exceed the 16 MB BSON command limit at extreme sizes.
- **Missing index on the reference field.** `find({ userId })` becomes a collection scan once the collection is large.
- **Nested populate chains.** Three levels deep is three extra queries per request, and each one is invisible in the route code.
- **Sort after a join.** `$sort` following `$lookup` cannot use an index, so the pipeline sorts in memory and can hit the 100 MB stage limit.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Embed bounded children | One read, atomic updates | Duplication, growth risk |
| Reference children | Flexible, independently queryable | Extra query or `$lookup` |
| populate | Convenient | Hidden extra queries |
| $lookup | Real join in one pipeline | Can be expensive without early filters |
| Snapshot fields | Stable history | Duplicated data |
| Denormalized cache | Fast reads | Refresh logic and an owner |
| Embedded summary | One read for the list page | Must be maintained on every child write |
| Application-side join | Works across databases and shards | Extra round trips and more code |

## Common mistakes

- Embedding a growing array because the first version of the page read it, without a bound on the child count.
- Referencing everything and then paying for three `populate` calls on every request.
- Treating a snapshot like a cache — updating `customer.name` on historical orders — and destroying the invoice's accuracy.
- Treating a cache like a snapshot and never refreshing it, so the summary count is permanently wrong.
- Putting `$lookup` first in a pipeline and joining the entire foreign collection.
- Using `$unwind` without `preserveNullAndEmptyArrays` and silently dropping documents with a missing reference.
- Relying on a reference for integrity while deleting parents with no cleanup, then emailing users about orders that no longer have a customer.
- Adding `populate` inside a loop over an array of documents, which is the Mongo version of N+1.
- Assuming `populate` joins across databases; it queries the same database only.
- Choosing the model from a diagram instead of from the read pattern and the write contention.

## Metrics to watch

- Average and p99 document size per collection, plus the largest document.
- `$push` and update latency on collections with embedded arrays, split by array size bucket.
- `explain("executionStats")` on the top reads: `totalDocsExamined` versus `nReturned`.
- `$indexStats` ops for the reference-field index, which should dominate its collection.
- Round trips per request for endpoints that use `populate` or `$lookup`.
- Orphaned-reference count from the reconciliation job.
- Drift between a denormalized summary and the value computed from the child collection.
- `$lookup` cost from `executionTimeMillis` on the slowest aggregation pipelines.
- Fan-out job duration for any field that is duplicated across documents.

## Key takeaways

- Embed bounded aggregates that are read with the parent.
- Reference unbounded or independently queried collections.
- `populate` and `$lookup` are not free; filter and project early.
- Decide per field: snapshots never change, caches need an owner and a refresh job.
- The 16 MB document limit is a design constraint, not an edge case.
- Migrate from embedded to referenced with a dual-write window and a backfill, not a single deploy.

## Next

Read [Aggregation pipelines and index strategy](/topics/what-is-the-aggregation-pipeline) to query these documents efficiently, and [Documents and collections](/topics/what-is-mongodb-and-how-is-it-different-from-sql) for the schema fundamentals. For the relational treatment of the same order, see [Relational modeling and schema design in PostgreSQL](/topics/relational-modeling-and-schema-design).
