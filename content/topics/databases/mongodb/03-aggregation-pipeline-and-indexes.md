---
title: Aggregation pipelines and index strategy in MongoDB
summary: Build reporting pipelines with $match, $group, $facet, $lookup, and $merge, design the compound, multikey, partial, and TTL indexes that serve them, read explain executionStats to separate a COLLSCAN from a memory spill, and ship the same report in Express, NestJS, and PostgreSQL.
difficulty: advanced
topic: what-is-the-aggregation-pipeline
catalogTracks: [senior-frontend-databases, backend-system-design]
tags: [mongodb, mongoose, aggregation, indexing, performance, express, nestjs]
objectives:
  - Explain the aggregation pipeline as a sequence of transformations
  - Use $match, $group, $facet, and $lookup without scanning everything
  - Design compound, multikey, partial, and TTL indexes for pipelines
  - Read explain executionStats and spot a collection scan, a blocking sort, and a memory spill
  - Move work between the pipeline and the application deliberately
---

## Overview

An aggregation pipeline is an array of stages. Each stage transforms the stream of documents produced by the previous stage. Unlike a single `find`, the pipeline can group, reshape, join, and compute.

The performance rules are the same as SQL: filter early, sort with an index, project only what you need, and use `explain` to prove the plan. A pipeline that starts with `$group` over a million documents is a design smell.

The real life example in this lesson is the sales reporting endpoint of the commerce platform. `GET /admin/reports/sales?from=2026-01-01` runs over 8.4 million orders and 22 million embedded line items. The first version took 41 seconds and regularly timed out behind the admin UI.

`explain("executionStats")` said everything that mattered in four numbers:

- `winningPlan` started with `COLLSCAN` over `orders`, because the `$match` on `createdAt` had no supporting index.
- `totalDocsExamined` was 8.4 million for a range that matched 620,000 documents.
- `hasSortStage: true`, because the `$sort` came after `$unwind` and could not use an index.
- `spills: 1`, because the grouping exceeded the 100 MB per-stage memory budget and wrote to disk.

Two changes fixed it. The pipeline was reordered so `$match` and `$sort` came first and `$unwind` came after the data had been reduced to one month. And a compound index `{ status: 1, createdAt: -1 }` was added, which turned the collection scan into an `IXSCAN`. The endpoint dropped to 380 ms, and the 90-day report was materialized nightly into a summary collection with `$merge` because no index makes a nine-month scan of 8.4 million documents interactive.

## What the aggregation pipeline does — and what it does not do

| The pipeline does | Why it matters |
| --- | --- |
| Filter, reshape, group, and compute in one request | The report runs next to the data instead of moving 8 million documents to Node.js |
| Use an index for the first `$match` and `$sort` | The heavy stages stay cheap if the input is already small |
| Join collections with `$lookup` | Reports can span orders and customers without denormalizing |
| Fan out into parallel sub-pipelines with `$facet` | A page of results and its total count come from one pass |
| Write results back with `$merge` or `$out` | Materialized summaries are a first-class operation |
| Compute with typed operators such as `$dateTrunc` and `$round` | Date bucketing and currency math do not need application code |
| Explain its own plan | `explain("executionStats")` reports documents and keys examined, not just time |

| The pipeline does not do by itself | What to use instead |
| --- | --- |
| Make an unindexed `$match` fast | An index that matches the first stage exactly |
| Use an index for a `$match` that is not the first stage | Move the stage, or restructure the pipeline |
| Use an index for `$expr` or a `$regex` that is not anchored | A normal equality predicate, or a text index |
| Avoid a blocking sort | An index that provides the order, or `$sort` before the data grows |
| Stay in memory on a huge `$group` | `allowDiskUse(true)`, tighter early filters, or materialization |
| Join across databases or shards cheaply | Colocate the data, or denormalize |
| Replace a warehouse for ad-hoc analytics | An OLAP store; the aggregation framework is not a columnar engine |
| Guarantee the same plan on every version | MongoDB changes plans; re-check with `explain` after upgrades |
| Make `$lookup` operate on the whole collection efficiently | Reduce the left-hand side first |

## How a pipeline executes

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

The engine treats the pipeline as a tree, not a list. Several stages are folded into the query planner and run as one indexed access path; the rest are executed as a streaming or blocking operation on top.

```mermaid title="How the server executes a pipeline"
flowchart TD
  Submit[Pipeline submitted] --> Optimize[Planner rewrites and folds stages]
  Optimize --> First{First stage uses an index}
  First -->|yes| IX[IXSCAN with a key range]
  First -->|no| CS[COLLSCAN of the collection]
  IX --> Stream[Streaming stages run per document]
  CS --> Stream
  Stream --> Block{Blocking stage reached}
  Block -->|group or sort| Mem{Fits in the memory budget}
  Mem -->|yes| InMem[Aggregate in memory]
  Mem -->|no| Disk[Spill to disk if allowDiskUse]
  InMem --> Facet[$facet branches or merge]
  Disk --> Facet
  Facet --> Result[Return cursors or write output]
```

The distinction that governs everything else: **`$match`, `$limit`, `$skip`, and part of `$project` stream**, while **`$group`, `$sort`, `$bucket`, and `$facet` block** — they must consume their entire input before producing output. A blocking stage over 8 million documents has to either fit in memory or spill to disk.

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
| `$bucket` | Group into ranges | Good for price or latency histograms |
| `$setWindowFields` | Compute running totals and ranks | Blocking; use on reduced input only |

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

That is the correct shape for a one-month report, and the wrong shape for nine months. `$unwind` multiplies the stream: 620,000 orders become roughly 1.6 million line items, every one of which flows through `$group`. The cheapest fix is to reduce before expanding.

## Bad pipeline versus optimized pipeline

```js tab="Bad pipeline" group="plan" groupTitle="The same report before and after reordering stages"
// Problems, in order of cost:
// 1. $match on createdAt has no index -> COLLSCAN over 8.4M documents.
// 2. $unwind runs before anything reduced the stream -> 22M documents.
// 3. $sort comes after $unwind -> blocking sort, cannot use an index.
// 4. $project comes last -> every stage carries the full document.
db.orders.aggregate([
  { $match: { status: "paid" } },
  { $unwind: "$lines" },
  { $group: { _id: { sku: "$lines.sku" }, units: { $sum: "$lines.quantity" } } },
  { $sort: { units: -1 } },
  { $limit: 100 },
  { $project: { sku: "$_id.sku", units: 1 } },
]);
```

```js tab="Optimized pipeline" group="plan"
// 1. The compound index { status: 1, createdAt: -1 } serves the range and the sort.
// 2. $project first: line items carry only what $group needs.
// 3. $unwind after $match: expand one month of orders, not nine.
db.orders.aggregate(
  [
    { $match: { status: "paid", createdAt: { $gte: from, $lt: to } } },
    { $project: { createdAt: 1, lines: { sku: 1, quantity: 1, unitPriceMinor: 1 } } },
    { $unwind: "$lines" },
    {
      $group: {
        _id: {
          sku: "$lines.sku",
          month: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
        },
        units: { $sum: "$lines.quantity" },
        revenueMinor: { $sum: { $multiply: ["$lines.quantity", "$lines.unitPriceMinor"] } },
      },
    },
    { $sort: { "_id.month": 1, revenueMinor: -1 } },
    { $limit: 500 },
  ],
  { allowDiskUse: true }
);
```

```js tab="Prove it" group="plan"
const stats = db.orders
  .aggregate([{ $match: { status: "paid", createdAt: { $gte: from, $lt: to } } }], {
    explain: "executionStats",
  });

// Walk to the query planner output.
function findStages(node, seen = []) {
  if (!node) return seen;
  if (node.stage) seen.push(node.stage);
  for (const key of ["inputStage", "queryPlan"]) findStages(node[key], seen);
  for (const child of node.inputStages || []) findStages(child, seen);
  return seen;
}

print(findStages(stats.queryPlanner.winningPlan));       // expect IXSCAN
print(stats.executionStats.totalDocsExamined);           // expect ~ matched docs
print(stats.executionStats.nReturned);
```

The rule that generalizes: **the first `$match` and the first `$sort` are the only stages that can use an index**, so anything that inflates the stream — `$unwind`, `$lookup`, `$group` — should come after them.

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

Two costs are worth naming before you ship a faceted page:

- The matched set is materialized once and re-read by every branch, so a `$match` that returns 200,000 documents is 200,000 documents per facet.
- `$skip` inside a facet is still an offset. Deep pagination in a facet has the same linear cost as `skip()` outside a pipeline; use a keyset cursor on the sort key for pages that go deep.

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

```ts tab="Compound" group="index" groupTitle="Four index types and the pipeline each one serves"
// Serves the report: equality on status, range and sort on createdAt.
// MongoDB's rule is ESR: Equality, Sort, Range.
OrderSchema.index({ status: 1, createdAt: -1 });

// A report that groups by user uses a different leading field.
OrderSchema.index({ userId: 1, createdAt: -1 });
```

```ts tab="Multikey" group="index"
// One index entry per array element, so { tags: "sale" } is a single seek.
OrderSchema.index({ tags: 1 });

// Multikey plus a second field: the array field must not be first if the
// other field is an equality predicate you always use.
OrderSchema.index({ status: 1, tags: 1 });

// Cost: every $push to tags writes an index entry, and the index can grow
// far larger than the average document.
```

```ts tab="Partial" group="index"
// Most orders are archived; the admin UI only ever reads paid ones.
// The index stays small and every write to an unpaid order skips it.
OrderSchema.index(
  { createdAt: -1 },
  { partialFilterExpression: { status: "paid" } }
);

// The query must include the predicate, or the index is not eligible.
db.orders.find({ status: "paid", createdAt: { $gte: from } });
```

```ts tab="TTL" group="index"
// Sessions and short-lived exports delete themselves. The monitor runs about
// every 60 seconds, so do not treat expiry as a scheduling primitive.
db.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// TTL indexes cannot be compound, and the field must be a Date or an array
// of Dates.
```

## The pipeline versus the application

The same report can be computed in three places, and the choice is a real one rather than a matter of taste.

```js tab="Aggregation" group="engine" groupTitle="Computing a per-SKU total, three ways"
// The work runs next to the data: one round trip, no network transfer of
// 1.6 million line items, and the server can use an index for $match.
db.orders.aggregate([
  { $match: { status: "paid", createdAt: { $gte: from, $lt: to } } },
  { $unwind: "$lines" },
  { $group: { _id: "$lines.sku", units: { $sum: "$lines.quantity" } } },
  { $sort: { units: -1 } },
  { $limit: 100 },
]);
```

```js tab="Application" group="engine"
// Fetch and reduce in Node.js. Acceptable for a one-off export of a small
// range; disastrous as a request path, because the transfer dominates.
const cursor = db.collection("orders").find(
  { status: "paid", createdAt: { $gte: from, $lt: to } },
  { projection: { lines: 1 } }
);

const units = new Map();
for await (const order of cursor) {
  for (const line of order.lines) {
    units.set(line.sku, (units.get(line.sku) ?? 0) + line.quantity);
  }
}
```

```js tab="Materialized" group="engine"
// Nightly summary. Reads become a tiny lookup; the cost moves to a job that
// can fail and be retried without a user waiting.
db.orders.aggregate(
  [
    { $match: { status: "paid", createdAt: { $gte: from, $lt: to } } },
    { $unwind: "$lines" },
    {
      $group: {
        _id: {
          sku: "$lines.sku",
          day: { $dateTrunc: { date: "$createdAt", unit: "day" } },
        },
        units: { $sum: "$lines.quantity" },
        revenueMinor: { $sum: { $multiply: ["$lines.quantity", "$lines.unitPriceMinor"] } },
      },
    },
    {
      $merge: {
        into: "sales_daily",
        on: "_id",
        whenMatched: "replace",
        whenNotMatched: "insert",
      },
    },
  ],
  { allowDiskUse: true }
);
```

The trade is latency against freshness and cost. `$merge` gives the dashboard a 2 ms read and makes it wrong until the next run, which is why every materialized report needs a `lastRefreshedAt` field and a staleness alert.

## The same report in SQL

```sql tab="PostgreSQL" group="compare" groupTitle="Per-SKU monthly revenue in both engines"
SELECT l.sku,
       date_trunc('month', o.created_at) AS month,
       sum(l.quantity)                  AS units,
       sum(l.quantity * l.unit_price_minor) AS revenue_minor
  FROM orders o
  JOIN order_lines l ON l.order_id = o.id
 WHERE o.status = 'paid'
   AND o.created_at >= $1
   AND o.created_at <  $2
 GROUP BY l.sku, date_trunc('month', o.created_at)
 ORDER BY month, revenue_minor DESC
 LIMIT 500;
```

```js tab="MongoDB" group="compare"
db.orders.aggregate([
  { $match: { status: "paid", createdAt: { $gte: from, $lt: to } } },
  { $unwind: "$lines" },
  {
    $group: {
      _id: {
        sku: "$lines.sku",
        month: { $dateTrunc: { date: "$createdAt", unit: "month" } },
      },
      units: { $sum: "$lines.quantity" },
      revenueMinor: { $sum: { $multiply: ["$lines.quantity", "$lines.unitPriceMinor"] } },
    },
  },
  { $sort: { "_id.month": 1, revenueMinor: -1 } },
  { $limit: 500 },
]);
```

The two are the same computation. The differences that matter in production are that PostgreSQL has a cost-based optimizer that can reorder the join and the aggregate, while MongoDB executes the pipeline in the order you wrote it — so stage order is your responsibility, not the planner's.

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

> [!INFO]
> `totalDocsExamined` is the number to read before `executionTimeMillis`. A pipeline that examines 8.4 million documents and returns 620 is misconfigured no matter how fast the machine is, and the ratio is stable across hardware while the millisecond figure is not.

## Express and NestJS

```ts tab="Express" group="app" groupTitle="The report endpoint in both frameworks"
router.get("/reports/sales", async (req, res, next) => {
  try {
    const from = new Date(String(req.query.from ?? "2026-01-01"));
    const to = new Date(String(req.query.to ?? Date.now()));

    // Clamp the range: an unbounded pipeline is a denial-of-service vector.
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
      return res.status(400).json({ error: "invalid_range" });
    }
    if (to.getTime() - from.getTime() > 92 * 24 * 60 * 60 * 1000) {
      return res.status(400).json({ error: "range_too_large" });
    }

    const rows = await Order.aggregate([
      { $match: { status: "paid", createdAt: { $gte: from, $lt: to } } },
      { $project: { createdAt: 1, lines: { sku: 1, quantity: 1, unitPriceMinor: 1 } } },
      { $unwind: "$lines" },
      {
        $group: {
          _id: {
            sku: "$lines.sku",
            month: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          },
          units: { $sum: "$lines.quantity" },
          revenueMinor: { $sum: { $multiply: ["$lines.quantity", "$lines.unitPriceMinor"] } },
        },
      },
      { $sort: { "_id.month": 1, revenueMinor: -1 } },
      { $limit: 500 },
    ]).allowDiskUse(true);

    res.json(rows);
  } catch (error) {
    next(error);
  }
});
```

```ts tab="NestJS" group="app"
@Injectable()
export class ReportsService {
  constructor(@InjectModel(Order.name) private readonly orders: Model<OrderDocument>) {}

  async sales(from: Date, to: Date) {
    return this.orders
      .aggregate([
        { $match: { status: "paid", createdAt: { $gte: from, $lt: to } } },
        { $project: { createdAt: 1, lines: { sku: 1, quantity: 1, unitPriceMinor: 1 } } },
        { $unwind: "$lines" },
        {
          $group: {
            _id: {
              sku: "$lines.sku",
              month: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            },
            units: { $sum: "$lines.quantity" },
            revenueMinor: { $sum: { $multiply: ["$lines.quantity", "$lines.unitPriceMinor"] } },
          },
        },
        { $sort: { "_id.month": 1, revenueMinor: -1 } },
        { $limit: 500 },
      ])
      .option({ allowDiskUse: true, maxTimeMS: 10_000 });
  }
}
```

Validate and clamp the date range before building the pipeline. Never interpolate raw user input into a stage object without type checks.

`maxTimeMS` is the difference between a slow report and an outage: without it, an expensive pipeline holds a connection and a cursor until the client disconnects or the server gives up.

## Operations

- Put `$match` and `$sort` first when possible; they are the stages that can use an index.
- Project early to reduce memory and network payload.
- Watch the 100 MB per-stage limit and enable `allowDiskUse` only when necessary.
- Materialize expensive reports with `$merge` into a summary collection and refresh on a schedule.
- Monitor slow operations with the database profiler, not by guessing.
- Index changes affect write throughput; review index usage regularly.
- Set `maxTimeMS` on every user-facing pipeline and record the value next to the endpoint.
- Re-run `explain("executionStats")` after a MongoDB major-version upgrade; plans are not contractual.
- Stamp every materialized summary with `refreshedAt` and alert when it goes stale.

```js tab="Profiler" group="diagnostics" groupTitle="Diagnosing a slow pipeline in production"
db.setProfilingLevel(1, { slowms: 200 });

db.system.profile
  .find({ "command.aggregate": { $exists: true }, millis: { $gt: 500 } })
  .sort({ ts: -1 })
  .limit(10)
  .forEach((op) =>
    print(op.millis, op.ns, JSON.stringify(op.command.pipeline).slice(0, 200))
  );
```

```js tab="Index usage" group="diagnostics"
db.orders.aggregate([{ $indexStats: {} }]).forEach((s) =>
  print(s.name, "ops=", s.accesses.ops, "since=", s.since)
);

// An index the report needs but nobody uses is usually a column-order problem.
db.orders.getIndexes().forEach((i) => printjson(i.key));
```

```js tab="Current operations" group="diagnostics"
db.currentOp({ active: true, secs_running: { $gte: 5 } }).inprog.forEach((op) => {
  print(op.opid, op.secs_running, op.ns, JSON.stringify(op.command).slice(0, 160));
});

// progress fields expose the stage that is running right now.
db.currentOp({ active: true }).inprog
  .filter((op) => op.progress)
  .forEach((op) => printjson(op.progress));
```

> [!WARNING]
> `allowDiskUse(true)` makes a memory-hungry pipeline succeed instead of failing, which is exactly why it can hide a design problem. If a report needs to spill every run, it is a batch job, not an endpoint. Move it behind `$merge` and a schedule, and keep `allowDiskUse` off for anything a user is waiting on so the failure is loud.

## Bottlenecks

- **A `$match` that cannot use an index.** `COLLSCAN` cost grows linearly with the collection, and the report gets slower every month without a code change.
- **A stage order that inflates the stream.** `$unwind` followed by `$group` turns 620,000 documents into 1.6 million before any reduction happens.
- **Blocking sorts.** `$sort` after `$unwind` or `$group` cannot use an index and consumes the whole input before emitting one row.
- **Memory spills.** The 100 MB per-stage limit forces I/O for large `$group`, `$sort`, and `$bucket` operations.
- **`$lookup` on an unindexed foreign field.** One collection scan per left-hand document.
- **`$facet` fan-out.** Every branch re-reads the materialized matched set.
- **Deep `$skip`.** Offset pagination reads and discards every preceding document inside the facet too.
- **Multikey index bloat.** One index entry per array element makes writes and index size grow faster than the document count.
- **Wide documents flowing through the pipeline.** A `$project` at the end means every stage carried the full array.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Aggregation pipeline | Powerful shaping and grouping | Harder to optimize than a simple find |
| `$facet` | One request for page plus counts | Multiple sub-pipelines over the same input |
| `$lookup` | Joins without denormalizing | Expensive without early filters |
| Materialized report | Fast dashboard reads | Refresh lag and storage |
| Multikey index | Fast array queries | Larger index and slower writes |
| TTL index | Automatic cleanup | Approximate deletion timing |
| `allowDiskUse` | Large pipelines complete | Disk I/O and a hidden design smell |
| Application-side reduce | No pipeline language to learn | Network transfer dominates at volume |

## Common mistakes

- Starting a pipeline with `$group` and expecting the server to find an index for it.
- Putting `$match` after `$unwind`, so the filter cannot use any index on the collection.
- Sorting after `$lookup` and assuming the sort is index-backed.
- Leaving `$project` until the end, so every blocking stage holds full documents.
- Using `$expr` in the first `$match` and concluding the index is broken — `$expr` generally cannot use an index in a match on an existing field.
- Relying on `allowDiskUse` in a request path instead of materializing the report.
- Building a compound index without the leading equality field the query always uses.
- Adding a partial index and then omitting its predicate from the query, so the index is never eligible.
- Treating a TTL index as a scheduler; it runs about once a minute and gives no ordering guarantee.
- Interpolating `req.query` straight into a `$match` object and allowing an unbounded date range.

## Metrics to watch

- `executionTimeMillis` and `totalDocsExamined` for the top pipelines from the profiler.
- Ratio of `totalKeysExamined` to `nReturned` on the report queries.
- Count of operations exceeding `slowms`, and the share of those that are aggregations.
- `hasSortStage` and `spills` frequency across the report endpoints.
- `$indexStats` ops per index, and index size growth relative to collection size.
- Per-stage memory usage and the number of `allowDiskUse` activations per hour.
- `maxTimeMS` timeouts per endpoint, which usually indicate an unbounded range.
- Materialized summary staleness: `now - lastRefreshedAt` against the promised freshness.
- Document count scanned per pipeline versus documents returned.

## Key takeaways

- A pipeline is a sequence of transformations; filter and project as early as possible.
- The first `$match` and `$sort` are where indexes help.
- `$lookup` is a join; reduce the left side before using it.
- `explain("executionStats")` is the only reliable way to know whether an index is used.
- Materialize expensive reports instead of running them on every request.
- MongoDB executes the pipeline in the order you wrote it; the stage order is your responsibility, not the optimizer's.

## Next

Read [Embedding vs referencing](/topics/what-is-the-difference-between-embedding-and-referencing) for the data model behind these pipelines, and [PostgreSQL indexing and query plans](/topics/indexing) to compare how a relational planner solves the same problem.
