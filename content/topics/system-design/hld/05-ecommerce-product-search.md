---
title: Design an e-commerce product search system
summary: Catalog ingestion, an inverted index, faceted filtering, cursor pagination, ranking with tunable signals, freshness through an outbox, Express and NestJS query paths, and PostgreSQL plus MongoDB models for search.
difficulty: advanced
topic: design-an-e-commerce-product-search-system
catalogTracks: [backend-system-design]
tags: [system-design, hld, search, ecommerce, indexing, ranking, postgresql, mongodb, express, nestjs]
objectives:
  - Separate the catalog source of truth from the search index
  - Model facets, ranking signals, and freshness
  - Design a write path that keeps the index current
  - Identify the bottlenecks in deep pagination and hot queries
  - Page results with a stable keyset cursor
  - Measure relevance and freshness with signals you can defend
---

## Overview

Product search accepts a query plus filters and returns ranked products. The hard parts are relevance, freshness, and faceting at scale. The catalog database should not answer full-text queries directly; it feeds a dedicated index.

This design uses PostgreSQL as the catalog source of truth and a MongoDB search-document collection as the queryable index. In production you may swap the index for OpenSearch, but the architecture is the same.

The production scenario in this lesson is a marketplace with 100 million listings, about 1 billion searches a day, and a peak of 50,000 queries per second during a seasonal sale. Two failures define the design. First, a seller changes a price at 09:00 and the search page still shows the old price at 09:20, so customers add an item to the cart at a price that no longer exists. Second, a shopper pages to result 500, and each page costs the index a full scan of the previous 10,000 documents, so one crawler turns the top query into a latency spike for everyone.

## What a product search system does — and what it does not do

Search is a derived read model. It is allowed to be a few seconds stale; it is not allowed to silently show a price or a stock level that checkout will reject.

| Product search does | Why it matters in production |
| --- | --- |
| Tokenize text and match with relevance | Users type partial, misspelled, and multi-word queries |
| Apply structured filters before ranking | Category, brand, price, and availability narrow the candidate set |
| Return facet counts for the filtered set | Without counts, users cannot tell what a filter will do |
| Rank by a blend of signals | Relevance alone buries popular, in-stock, competitively priced items |
| Keep the index near the catalog | A stale price is a support ticket and a refund |
| Page with a stable cursor | Offset pagination drifts under concurrent writes |
| Absorb hot queries with caching | The same 1,000 queries are most of the traffic |
| Hydrate volatile fields from the catalog | Price and stock change far faster than text |

| Product search does not do by itself | Use instead |
| --- | --- |
| Own price, stock, or promotion rules | The catalog and pricing services |
| Guarantee the item is purchasable | A stock check at cart and checkout time |
| Provide personalized ranking | A separate ranker with user features and offline training |
| Replace merchandising rules | A rules layer evaluated after retrieval |
| Store the full product record | The catalog; the index stores a search projection |
| Handle spell correction and synonyms without configuration | Analyzers, synonym lists, and query relaxation |
| Serve as a system of record for anything | The catalog, with the index rebuildable from it |
| Make an out-of-stock item disappear instantly | Accept a freshness SLO, or gate availability at render time |

> [!INFO]
> The index is a cache with a schema. It is rebuildable from the catalog at any time, and that is the property that makes it safe to operate: when relevance tuning goes wrong, or a mapping change requires a reindex, you build a new index beside the old one and flip an alias.

## Requirements

- Keyword search across title, description, brand, and category.
- Faceted filters for category, brand, price, rating, and availability.
- Ranking by relevance, popularity, price, and stock.
- New or updated products searchable within a few minutes.
- Autocomplete suggestions.
- Pagination that stays stable under writes.

Two requirements that the first list omits but the incident review added: search must not show a price that checkout will refuse, and one abusive client must not be able to make a hot query slow for everyone else.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Products | 100M | Index size and sharding matter |
| Queries | 1B/day, ~50k/s peak | Cache and read replicas |
| Updates | 1M/day | Near-real-time indexing, not rebuilds |
| Facets | 5–10 per query | Precompute aggregations where possible |
| p99 latency | < 200 ms | Avoid deep offsets and cross-shard joins |

A 100M-document index with five indexed facet fields is tens of gigabytes of index data, which fits a small cluster but not one node with comfortable headroom. The update rate — about 12 per second on average — is small enough that a batched indexer is simpler and cheaper than a streaming pipeline.

## API design

```http title="Search API"
GET /api/v1/search?q=wireless+keyboard&category=electronics&brand=acme&minPrice=2000&maxPrice=8000&cursor=...

200 OK
{
  "items": [{ "id": "p_123", "title": "Acme Wireless Keyboard", "priceMinor": 4999, "score": 0.92 }],
  "facets": {
    "brand": [{ "value": "acme", "count": 42 }, { "value": "other", "count": 18 }],
    "price": [{ "value": "0-5000", "count": 31 }, { "value": "5000-10000", "count": 29 }]
  },
  "nextCursor": "eyJzY29yZSI6MC45MiwiaWQiOiJwXzEyMyJ9"
}
```

The cursor is opaque to the client and encodes the sort position, not a page number. `nextCursor: null` is the only correct way to say "no more results"; returning an empty page with a cursor invites infinite client loops.

## How it works

The system is two paths that meet at the index:

**Write path.** A catalog change commits in PostgreSQL with an outbox row in the same transaction. A relay publishes the change, and an indexer upserts a search document keyed by `productId`. Upserts are idempotent, so a redelivered event is harmless, and the event carries the catalog version so an out-of-order update can be ignored.

**Read path.** A query is parsed into (a) text terms, (b) structured filters, and (c) a sort. The index returns a candidate set with facet counts, the API hydrates volatile fields from the catalog, drops unavailable items, and returns a cursor for the next page.

```mermaid title="Query path for one search request"
flowchart TD
  Q[Incoming search query] --> P[Parse terms and filters]
  P --> C{Cache hit for normalized query}
  C -->|hit| R[Return cached page]
  C -->|miss| I[(Search index)]
  I --> T[Top ranked candidates]
  T --> F[Facet counts for the filtered set]
  F --> H[Hydrate price and stock from catalog]
  H --> S[Drop unavailable items]
  S --> K[Build cursor from last item]
  K --> R
```

The hydration step is the honest answer to the freshness problem. Text fields can be minutes stale; price and stock must be checked close to render time, because a sold-out item in position one is a worse experience than a slightly older title.

## Architecture

```mermaid title="Catalog to search index"
flowchart TD
  Admin[Seller admin] --> Catalog[(PostgreSQL catalog)]
  Catalog --> Outbox[Outbox table]
  Outbox --> Relay[Outbox relay]
  Relay --> Indexer[Indexer service]
  Indexer --> Search[(MongoDB search index)]
  Client[Client] --> API[Search API]
  API --> Cache[(Redis query cache)]
  API --> Search
  API --> Catalog
```

The search API reads from the index, hydrates price and stock from the catalog when freshness matters, and caches popular queries briefly.

## Write path

```mermaid title="Product update propagation"
sequenceDiagram
  participant S as Seller
  participant C as Catalog
  participant O as Outbox
  participant R as Relay
  participant I as Indexer
  participant M as Mongo index
  S->>C: update product
  C->>O: insert event in same transaction
  R->>O: poll unpublished rows
  R->>I: publish product.updated
  I->>M: upsert search document
  I->>O: mark published
```

The outbox row and the catalog update commit together, which is what makes "eventually indexed" a promise instead of a hope. The relay can publish the same event twice without harm because the indexer upserts by `productId`.

## Data model

The catalog is relational because prices, stock, and category trees are relational. The index is a document collection because it is a denormalized projection built for one query shape.

```sql tab="PostgreSQL" group="search-model" groupTitle="Catalog source of truth and search projection"
CREATE TABLE products (
  id              UUID PRIMARY KEY,
  sku             TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  description     TEXT NOT NULL,
  brand           TEXT NOT NULL,
  category_id     UUID NOT NULL REFERENCES categories (id),
  price_minor     BIGINT NOT NULL,
  rating          NUMERIC(3, 2) NOT NULL DEFAULT 0,
  stock           INTEGER NOT NULL DEFAULT 0,
  popularity      INTEGER NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX products_category_brand_idx ON products (category_id, brand);
CREATE INDEX products_updated_idx ON products (updated_at);

CREATE TABLE outbox (
  id           BIGSERIAL PRIMARY KEY,
  aggregate_id UUID NOT NULL,
  event_type   TEXT NOT NULL,
  payload      JSONB NOT NULL,
  published_at TIMESTAMPTZ
);

CREATE INDEX outbox_pending_idx ON outbox (id) WHERE published_at IS NULL;
```

```ts tab="MongoDB" group="search-model"
import { Schema, model } from "mongoose";

const ProductSearchSchema = new Schema(
  {
    productId: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    description: String,
    brand: { type: String, index: true },
    category: { type: String, index: true },
    priceMinor: { type: Number, index: true },
    rating: Number,
    stock: Number,
    popularity: Number,
    tokens: [String],
    updatedAt: { type: Date, index: true },
  },
  { collection: "product_search" }
);

ProductSearchSchema.index({ title: "text", description: "text", brand: "text" });
ProductSearchSchema.index({ category: 1, brand: 1, priceMinor: 1 });

export const ProductSearch = model("ProductSearch", ProductSearchSchema);
```

PostgreSQL owns prices, stock, and relationships. The outbox guarantees that every catalog change is eventually indexed.

A production search engine would use BM25 and precomputed facets. MongoDB text indexes are a reasonable smaller-scale equivalent and keep the example runnable.

| Concern | PostgreSQL catalog | MongoDB index |
| --- | --- | --- |
| Authority | Source of truth | Derived projection, rebuildable |
| Text search | `tsvector` with GIN if you must, but not at this scale | Text index with weights per field |
| Facet counts | `GROUP BY` on the filtered set | `$facet` aggregation or precomputed buckets |
| Write amplification | One row, one outbox row | One upsert per changed product |
| Volatile fields | Always current | Hydrated at read time for price and stock |
| Rebuild | Not applicable | Drop the collection and replay the catalog |

> [!WARNING]
> Do not put `stock` in the index and treat it as truth. Stock changes on every order, so indexing it guarantees a stale availability filter and impatient customers. Use the index for a coarse `inStock` flag refreshed on a schedule, and verify the exact quantity at cart and checkout.

## Query implementation

The endpoint does three things a naive version gets wrong: it validates the input, it pages with a keyset cursor instead of an offset, and it hydrates the volatile fields in one batched query.

```ts tab="Express" group="search-endpoint" groupTitle="Search endpoint with keyset pagination"
import { Router } from "express";
import { ProductSearch } from "../mongo/product-search.model";
import { catalog } from "../catalog";

const router = Router();
const PAGE_SIZE = 20;

type Cursor = { popularity: number; id: string };

function decodeCursor(raw?: string): Cursor | null {
  if (!raw) return null;
  try {
    return JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null; // an invalid cursor is a client bug, not a 500
  }
}

router.get("/api/v1/search", async (request, response, next) => {
  try {
    const { q, category, brand, minPrice, maxPrice, cursor } = request.query as
      Record<string, string | undefined>;

    const filter: Record<string, unknown> = {};

    if (q) filter.$text = { $search: q }; // text relevance path
    if (category) filter.category = category;
    if (brand) filter.brand = { $in: brand.split(",") };
    if (minPrice || maxPrice) {
      filter.priceMinor = {
        ...(minPrice ? { $gte: Number(minPrice) } : {}),
        ...(maxPrice ? { $lte: Number(maxPrice) } : {}),
      };
    }

    // Keyset, not offset: the cursor names the last row's sort position, so
    // inserts and deletes never shift the window and cost stays flat.
    const after = decodeCursor(cursor);
    if (after) {
      filter.$or = [
        { popularity: { $lt: after.popularity } },
        { popularity: after.popularity, _id: { $gt: after.id } },
      ];
    }

    const rows = await ProductSearch.find(filter)
      .sort({ popularity: -1, _id: 1 })
      .limit(PAGE_SIZE + 1) // one extra row tells you whether more exist
      .lean();

    const hasMore = rows.length > PAGE_SIZE;
    const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;

    // Hydrate price and stock in one catalog query, keyed by product id.
    const live = await catalog.lookupMany(page.map((row) => row.productId));
    const items = page
      .map((row) => {
        const current = live.get(row.productId);
        if (!current || current.stock <= 0) return null; // do not rank a sold-out item
        return {
          id: row.productId,
          title: row.title,
          priceMinor: current.priceMinor,
          score: row.popularity / 1000,
        };
      })
      .filter((item) => item !== null);

    const last = page.at(-1);
    return response.json({
      items,
      nextCursor: hasMore && last
        ? Buffer.from(
            JSON.stringify({ popularity: last.popularity, id: last._id }),
            "utf8"
          ).toString("base64url")
        : null,
    });
  } catch (error) {
    next(error);
  }
});
```

```ts tab="NestJS" group="search-endpoint"
import { Controller, Get, Query } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsInt, IsOptional, IsString, Max, Min } from "class-validator";

export class SearchQueryDto {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() brand?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) minPrice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) maxPrice?: number;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

@Controller("api/v1/search")
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  async find(@Query() query: SearchQueryDto) {
    // The service owns cursor decoding, hydration, and facet shaping.
    return this.search.find(query);
  }
}
```

Validation is not ceremony here. An unbounded `limit` or a negative `minPrice` reaches the index and either errors or scans, and a public search endpoint with no input bounds is a free denial-of-service surface.

## Indexer worker

The indexer is where freshness is bought. It must be idempotent, ordered enough to avoid regressions, and safe to run several times at once.

```ts tab="Express" group="indexer-worker" groupTitle="Consuming the outbox and upserting the index"
import { Worker } from "bullmq";

const worker = new Worker(
  "search.index",
  async (job) => {
    const event = job.data as {
      productId: string;
      catalogVersion: string;
      op: "upsert" | "delete";
    };

    if (event.op === "delete") {
      await ProductSearch.deleteOne({ productId: event.productId });
      return;
    }

    const product = await catalog.findForIndex(event.productId);
    if (!product) return; // deleted between the event and the read

    // Upsert keyed by productId makes replay harmless, and the version guard
    // stops an older event from overwriting a newer document.
    await ProductSearch.updateOne(
      { productId: event.productId, catalogVersion: { $ne: event.catalogVersion } },
      {
        $set: {
          title: product.title,
          description: product.description,
          brand: product.brand,
          category: product.categorySlug,
          priceMinor: product.priceMinor,
          rating: product.rating,
          inStock: product.stock > 0,
          tokens: tokenize(`${product.title} ${product.brand} ${product.keywords}`),
          catalogVersion: event.catalogVersion,
          updatedAt: new Date(),
        },
      },
      { upsert: true }
    );
  },
  { connection: redis, concurrency: 8 }
);
```

```ts tab="NestJS" group="indexer-worker"
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Job } from "bullmq";

@Processor("search.index", { concurrency: 8 })
export class SearchIndexProcessor extends WorkerHost {
  constructor(
    private readonly searchIndex: SearchIndexService,
    private readonly catalog: CatalogService
  ) {
    super();
  }

  async process(job: Job<IndexEvent>): Promise<void> {
    const event = job.data;

    if (event.op === "delete") {
      await this.searchIndex.remove(event.productId);
      return;
    }

    const product = await this.catalog.findForIndex(event.productId);
    if (!product) return;

    // Batch writes are the difference between 12 events per second and a
    // rebuild: the service groups upserts per shard inside a 200 ms window.
    await this.searchIndex.upsert({
      productId: event.productId,
      catalogVersion: event.catalogVersion,
      document: this.searchIndex.toDocument(product),
    });
  }
}
```

Indexing is idempotent: upsert by `productId`. A failed index update is retried from the outbox. Never publish before the catalog transaction commits.

Index lag is a number you publish, not a feeling. Emit the difference between the catalog `updated_at` and the index `updatedAt` for the 95th percentile, and alert when it exceeds the freshness SLO of a few minutes.

## Ranking and facets

Signals: text relevance, popularity, rating, price competitiveness, stock availability, and personalization. Blend them with weights you can tune per category. Facets should be computed from the filtered result set; at scale, precompute common facets and cap the number of facet values.

```ts tab="Naive" group="ranking" groupTitle="Ranking signals, naive versus tunable"
// Substring match plus an unbounded popularity term. A bestseller with a
// misspelled query beats an exact match, and nothing stops a sold-out or
// overpriced item from ranking first.
export function score(hit: SearchHit, query: string) {
  const text = hit.title.toLowerCase().includes(query.toLowerCase()) ? 1 : 0;
  const availability = hit.stock > 0 ? 1 : 0;
  return text * 3 + hit.popularity / 1000 + hit.rating + availability;
}
```

```ts tab="Production" group="ranking"
type Weights = {
  text: number;
  popularity: number;
  rating: number;
  price: number;
  margin: number;
};

// Per-category weights: electronics cares about text match, fashion cares more
// about popularity and imagery, clearance cares about price.
const WEIGHTS: Record<string, Weights> = {
  electronics: { text: 5, popularity: 2, rating: 1.5, price: 1, margin: 0.5 },
  fashion: { text: 3, popularity: 3, rating: 1, price: 1, margin: 0.5 },
};

export function rank(hits: RankedHit[], query: string, category: string) {
  const weights = WEIGHTS[category] ?? WEIGHTS.fashion;
  const maxPopularity = Math.max(1, ...hits.map((hit) => hit.popularity));

  return hits
    .map((hit) => {
      // Every signal is normalized to 0..1, so weights are comparable and
      // a single raw counter cannot dominate the score.
      const text = hit.textScore; // already normalized by the engine
      const popularity = hit.popularity / maxPopularity;
      const rating = hit.rating / 5;
      const price = hit.pricePercentile; // 1 means cheapest in the category
      const margin = hit.marginBand;

      const score =
        text * weights.text +
        popularity * weights.popularity +
        rating * weights.rating +
        price * weights.price +
        margin * weights.margin;

      return { ...hit, score };
    })
    .filter((hit) => hit.inStock) // sold-out items never rank
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)) // stable ties
    .map((hit, index) => ({ ...hit, position: index + 1 }));
}
```

Three ranking rules earn their keep in review. Normalize every signal before weighting, or one raw counter wins by accident. Break ties deterministically, or pagination repeats and skips items. And evaluate a cheaper, smaller candidate set first — retrieve 200, rank those, return 20 — instead of scoring everything.

Facets have their own scaling problem. Computing counts for every brand in a category means touching every matching document; at 50k queries per second that is the most expensive part of the request. The usual answer is a two-tier design: precomputed counts for the top filters refreshed on a schedule, exact counts only when the candidate set is below a threshold, and a hard cap of about 20 facet values with an "other" bucket.

## Bottlenecks

- **Deep pagination.** Offsets make the index walk and discard every preceding document. Recognize it as latency growing linearly with `page × size`; fix it with a keyset cursor and a maximum page depth.
- **Index lag.** The gap between a catalog write and a searchable document. Recognize it from the freshness histogram, not from user reports; fix it by increasing indexer concurrency or batching.
- **Hot queries.** A handful of head terms take most of the traffic. A cache keyed by the normalized query and filter set absorbs them; a per-query in-flight map prevents a stampede on expiry.
- **Facet explosion.** High-cardinality fields such as brand or seller produce thousands of buckets. Cap the values, precompute the common ones, and avoid faceting unbounded fields.
- **Hydration fan-out.** One catalog query per result item turns a 20-item page into 20 lookups. Batch by id and cache the result for a few seconds.
- **Index write amplification.** Every indexed field costs disk and update time. Do not index descriptions you never filter on.
- **Shard skew.** Sharding by category concentrates the largest category on one shard. Shard by a hash and route the query, or split the big category.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Separate index | Fast full-text and facets | Another system to operate |
| PostgreSQL source of truth | Strong invariants | Must sync the index |
| MongoDB text index | Simple to start | Weaker relevance than a search engine |
| Query cache | Low latency | Staleness and invalidation |
| Hydrate at read time | Correct price and stock | Extra catalog calls per page |
| Index the price | No hydration needed | Stale prices and wrong filters |
| Facets from the filtered set | Correct counts | Expensive at high query rates |
| Precomputed facets | Cheap and fast | Approximate after rare filter combinations |

## Common mistakes

- Running full-text queries against the transactional catalog.
- Rebuilding the whole index for every change.
- Using offsets for deep pagination.
- Letting indexing lag without a freshness SLO.
- Returning stale stock without a fallback check.
- Publishing the index event before the catalog transaction commits.
- Sorting by popularity but paginating by `_id`, so pages overlap or skip items.
- Caching a query result without the filters in the cache key, so a filtered page leaks into an unfiltered one.
- Scoring every matching document instead of ranking a bounded candidate set.
- Capping facet values without an "other" bucket, so the counts no longer add up.

## Metrics to watch

| Metric | Why it matters |
| --- | --- |
| Query p50, p95, p99 by route | The latency budget for search and autocomplete |
| Index lag p95 | The freshness SLO; a rising lag explains stale prices |
| Cache hit ratio by query family | Head queries should hit; tail queries will not |
| Zero-result rate | The best single measure of relevance quality |
| Click-through and add-to-cart rate by position | Whether ranking changes helped or hurt |
| Facet computation time | Usually the largest slice of query latency |
| Hydration fallback rate and errors | Catalog availability leaking into search |
| Deep-page request share | Crawlers and infinite scroll patterns |
| Index size and document count drift | Deletes that were never indexed |

Alert on query p99, index lag above the SLO, and a spike in zero-result rate after a deploy. Track click-through as a release metric, not an operational one: it moves slowly and is noisy at short intervals.

## Production notes

- **Build beside, then flip.** Every mapping or analyzer change goes to a new index built from the catalog, verified against a query sample, then promoted by alias switch. Never reindex in place on a live index.
- **Replay from the catalog.** Keep the catalog change log long enough to replay a day of updates into a rebuilt index. A rebuild that needs a full table scan takes hours; a replay takes minutes.
- **Version the document.** Store `catalogVersion` and ignore older events. Out-of-order delivery is normal with at-least-once queues.
- **Cache with the filter set in the key.** Normalize the query (lowercase, trimmed, sorted filters) before you hash it, or `?brand=acme&category=x` and `?category=x&brand=acme` become two entries.
- **Bound the public surface.** Cap `limit`, cap the number of filter values, reject unknown filter fields, and rate limit by client. Search is the easiest endpoint in the product to abuse.
- **Shadow-test ranking.** Run a candidate ranker on a slice of traffic, log both positions, and compare click-through before changing the default.

## Key takeaways

- The catalog is the source of truth; the index is a derived read model.
- Use an outbox or CDC to keep the index current, and publish index lag as an SLO.
- Cursor pagination and query caching protect latency.
- Hydrate volatile fields at read time; do not trust the index for price or stock.
- Relevance is a product decision, not only a database feature.
- Every ranking change needs a measurement plan, or you are guessing with other people's revenue.

## Next

Read [Design a ticket booking system for flash sales](/topics/design-a-ticket-booking-system-for-flash-sales) for another high-concurrency read/write problem. For the query mechanics behind the catalog, read [Indexing and query plans](/topics/indexing), and for the incident side of a stale or slow index, read [Slow search](/topics/slow-search).
