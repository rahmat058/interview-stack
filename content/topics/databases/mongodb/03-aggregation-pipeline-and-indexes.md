---
title: Aggregation pipelines and index strategy in MongoDB
summary: Build reporting pipelines with $match, $group, $facet, and $lookup, design supporting indexes, and read explain executionStats.
difficulty: advanced
topic: what-is-the-aggregation-pipeline
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [mongodb, mongoose, aggregation, indexing, performance, express, nestjs]
objectives:
  - Explain the aggregation pipeline as a sequence of transformations
  - Use $match, $group, $facet, and $lookup without scanning everything
  - Design compound, multikey, TTL, and partial indexes for pipelines
  - Read explain executionStats and spot a collection scan
---

## Overview

An aggregation pipeline is an array of stages. Each stage transforms the stream of documents produced by the previous stage. Unlike a single `find`, the pipeline can group, reshape, join, and compute.

The performance rules are the same as SQL: filter early, sort with an index, project only what you need, and use `explain` to prove the plan. A pipeline that starts with `$group` over a million documents is a design smell.

## Pipeline mental model

```mermaid title="Aggregation pipeline stages"
flowchart LR
  Input[Collection] --> Match[$match filters]
  Match --> Lookup[$lookup joins]
  Lookup --> Unwind[$unwind flattens]
  Unwind --> Group[$group aggregates]
  Group --> Project[$project shapes]
  Project --> Sort[$sort orders]
  Sort --> Limit[$limit cuts]
  Limit --> Output[Result documents]
```

Stages can also fan out (`$facet`) or write (`$merge`). Keep the early stages selective.

## Core stages

| Stage | Purpose | Performance note |
| --- | --- | --- |
| `$match` | Filter documents | Put it first; it can use an index |
| `$project` | Include, exclude, or compute fields | Reduce document size early |
| `$group` | Aggregate by key | Use an index to reduce input |
| `$sort` | Order results | Can use an index only if it is first |
| `$limit` | Cut the stream | Combine with `$sort` for top-N |
| `$lookup` | Join another collection | Match before joining |
| `$unwind` | Flatten arrays | Increases document count |
| `$facet` | Run multiple sub-pipelines | Useful for counts plus page data |
| `$merge` | Write results to a collection | Use for materialized reports |

## Example: sales report

```js title="mongo/sales-report.js"
db.orders.aggregate([
  { $match: { status: "paid", createdAt: { $gte: ISODate("2026-01-01") } } },
  { $unwind: "$lines" },
  {
    $group: {
      _id: { sku: "$lines.sku", month: { $dateToString: { format: "%Y-%m", date: "$createdAt" } } },
      units: { $sum: "$lines.quantity" },
      revenueMinor: { $sum: { $multiply: ["$lines.quantity", "$lines.unitPriceMinor"] } },
    },
  },
  { $sort: { "_id.month": 1, revenueMinor: -1 } },
  {
    $project: {
      _id: 0,
      sku: "$_id.sku",
      month: "$_id.month",
      units: 1,
      revenueMinor: 1,
    },
  },
]);
```

`$match` first reduces the input. `$unwind` then expands line items. `$group` computes per-SKU, per-month totals. `$project` shapes the output.

## $facet and pagination

`$facet` lets one pass produce both a page of results and the total count:

```js title="mongo/faceted-search.js"
db.products.aggregate([
  { $match: { category: "keyboards", inStock: true } },
  {
    $facet: {
      items: [
        { $sort: { popularity: -1 } },
        { $skip: 40 },
        { $limit: 20 },
        { $project: { name: 1, priceMinor: 1 } },
      ],
      total: [{ $count: "count" }],
      priceBuckets: [
        { $bucket: { groupBy: "$priceMinor", boundaries: [0, 5000, 10000, 20000], default: "other" } },
      ],
    },
  },
]);
```

`$facet` is convenient for search UIs, but each sub-pipeline still scans the matched documents. Keep the initial `$match` selective and supported by an index.

## Index strategy

```ts title="mongo/indexes.ts"
const OrderSchema = new Schema(
  {
    userId: { type: String, required: true },
    status: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    tags: [String],
  },
  { timestamps: true }
);

// Equality, then range/sort.
OrderSchema.index({ status: 1, createdAt: -1 });

// Multikey index for array membership.
OrderSchema.index({ tags: 1 });

// Partial index for the hot working set.
OrderSchema.index({ status: 1, createdAt: -1 }, { partialFilterExpression: { status: "paid" } });

// TTL index for expiring documents.
OrderSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
```

- **Compound** — equality fields first, then the sort or range field.
- **Multikey** — indexing an array creates one index entry per element. Useful for `tags`, but it multiplies write cost.
- **Partial** — index only the rows the query shape actually needs.
- **TTL** — let MongoDB delete documents after a timestamp. The TTL monitor runs about once per minute, so expiry is not exact.

## explain executionStats

```js title="mongo/explain.js"
db.orders
  .aggregate([
    { $match: { status: "paid" } },
    { $group: { _id: "$userId", total: { $sum: "$totalMinor" } } },
    { $sort: { total: -1 } },
    { $limit: 10 },
  ])
  .explain("executionStats");
```

What to look for:

- `stage: "COLLSCAN"` on a large collection means the `$match` is not indexed.
- `totalDocsExamined` close to `totalKeysExamined` means the index is doing its job; much larger means it is not.
- `executionTimeMillis` tells you the actual cost.
- `hasSortStage: true` when you expected an index-backed sort means the sort is in memory.
- `spills` or a memory-limit error means the pipeline exceeded the 100 MB in-memory stage limit; add `allowDiskUse(true)` or add an index.

## Express integration

```ts title="express/reports.routes.ts"
router.get("/reports/sales", async (req, res, next) => {
  try {
    const from = new Date(String(req.query.from ?? "2026-01-01"));
    const rows = await Order.aggregate([
      { $match: { status: "paid", createdAt: { $gte: from } } },
      { $unwind: "$lines" },
      {
        $group: {
          _id: { sku: "$lines.sku", month: { $dateToString: { format: "%Y-%m", date: "$createdAt" } } },
          units: { $sum: "$lines.quantity" },
          revenueMinor: { $sum: { $multiply: ["$lines.quantity", "$lines.unitPriceMinor"] } },
        },
      },
      { $sort: { "_id.month": 1, revenueMinor: -1 } },
    ]);
    res.json(rows);
  } catch (error) {
    next(error);
  }
});
```

Validate and clamp the date range before building the pipeline. Never interpolate raw user input into a stage object without type checks.

## NestJS integration

```ts title="nestjs/reports/reports.service.ts"
@Injectable()
export class ReportsService {
  constructor(@InjectModel(Order.name) private readonly orders: Model<OrderDocument>) {}

  async sales(from: Date) {
    return this.orders.aggregate([
      { $match: { status: "paid", createdAt: { $gte: from } } },
      { $unwind: "$lines" },
      {
        $group: {
          _id: { sku: "$lines.sku", month: { $dateToString: { format: "%Y-%m", date: "$createdAt" } } },
          units: { $sum: "$lines.quantity" },
          revenueMinor: { $sum: { $multiply: ["$lines.quantity", "$lines.unitPriceMinor"] } },
        },
      },
      { $sort: { "_id.month": 1, revenueMinor: -1 } },
    ]);
  }
}
```

## Production notes

- Put `$match` and `$sort` first when possible; they are the stages that can use an index.
- Project early to reduce memory and network payload.
- Watch the 100 MB per-stage limit and enable `allowDiskUse` only when necessary.
- Materialize expensive reports with `$merge` into a summary collection and refresh on a schedule.
- Monitor slow operations with the database profiler, not by guessing.
- Index changes affect write throughput; review index usage regularly.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Aggregation pipeline | Powerful shaping and grouping | Harder to optimize than a simple find |
| `$facet` | One request for page plus counts | Multiple sub-pipelines over the same input |
| `$lookup` | Joins without denormalizing | Expensive without early filters |
| Materialized report | Fast dashboard reads | Refresh lag and storage |
| Multikey index | Fast array queries | Larger index and slower writes |
| TTL index | Automatic cleanup | Approximate deletion timing |

## Key takeaways

- A pipeline is a sequence of transformations; filter and project as early as possible.
- The first `$match` and `$sort` are where indexes help.
- `$lookup` is a join; reduce the left side before using it.
- `explain("executionStats")` is the only reliable way to know whether an index is used.
- Materialize expensive reports instead of running them on every request.

## Next

Read [Embedding vs referencing](/topics/what-is-the-difference-between-embedding-and-referencing) for the data model behind these pipelines, and [PostgreSQL indexing and query plans](/topics/indexing) to compare how a relational planner solves the same problem.
