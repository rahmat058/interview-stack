---
title: Embedding vs referencing in MongoDB
summary: A decision framework for bounded aggregates, populate and $lookup patterns, consistency costs, and implementation in Express and NestJS.
difficulty: intermediate
topic: what-is-the-difference-between-embedding-and-referencing
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [mongodb, mongoose, embedding, referencing, lookup, express, nestjs]
objectives:
  - Decide between embedding and referencing using access patterns
  - Recognize when an embedded array is dangerously unbounded
  - Implement both approaches with Mongoose
  - Use populate and $lookup without creating N+1 queries
---

## Overview

MongoDB gives you two ways to model a relationship:

- **Embed** the child document inside the parent.
- **Reference** the child by id and resolve it later.

The choice is driven by how the data is read and updated, not by a normalization rule. Embed when the child is bounded and always read with the parent. Reference when the child is large, shared, independently queried, or updated frequently.

## The decision matrix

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

## populate

Mongoose `populate` replaces a referenced id with the referenced document. It is convenient, but it issues additional queries.

```ts title="mongo/populate.ts"
const order = await Order.findById(orderId)
  .populate("userId", "email displayName")
  .lean();
```

Under the hood, `populate` is an extra query per reference path, not a join. For a list of 100 orders, populate across `userId` is one extra query, not 100, because Mongoose batches by default. Still, be explicit about the fields you need.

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

## Consistency and duplication

Embedding duplicates data. If the duplicated value changes, you must update every copy.

- **Immutable snapshots** — an order line stores `unitPriceMinor` at purchase time. Duplication is intentional and correct.
- **Mutable shared data** — a user's display name embedded in every comment must be updated everywhere, or you accept stale display names. Referencing avoids the fan-out.

State the policy explicitly: which duplicated fields are snapshots, and which are denormalized caches with a refresh job.

## Express integration

```ts title="express/orders.routes.ts"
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

## NestJS integration

```ts title="nestjs/orders/orders.service.ts"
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
}
```

## Production notes

- Never embed an unbounded array. The 16 MB document limit is a hard ceiling, and large arrays make updates expensive.
- Index the reference field (`userId`) and the sort field together.
- Use projection to avoid returning large embedded subtrees you do not need.
- Prefer `$lookup` only after filtering; joining the whole collection first is slow.
- Use transactions when an invariant spans multiple documents and the deployment is a replica set.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Embed bounded children | One read, atomic updates | Duplication, growth risk |
| Reference children | Flexible, independently queryable | Extra query or `$lookup` |
| populate | Convenient | Hidden extra queries |
| $lookup | Real join in one pipeline | Can be expensive without early filters |
| Snapshot fields | Stable history | Duplicated data |
| Denormalized cache | Fast reads | Refresh logic |

## Key takeaways

- Embed bounded aggregates that are read with the parent.
- Reference unbounded or independently queried collections.
- `populate` and `$lookup` are not free; filter and project early.
- Decide which duplicated fields are immutable snapshots and which are caches.
- The 16 MB document limit is a design constraint, not an edge case.

## Next

Read [Aggregation pipelines and index strategy](/topics/what-is-the-aggregation-pipeline) to query these documents efficiently, and [Documents and collections](/topics/what-is-mongodb-and-how-is-it-different-from-sql) for the schema fundamentals.
