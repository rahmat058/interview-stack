---
title: Design an e-commerce product search system
summary: Catalog ingestion, an inverted index, faceted filtering, ranking, freshness, and PostgreSQL plus MongoDB data models for search.
difficulty: advanced
topic: design-an-e-commerce-product-search-system
catalogTracks: [backend-system-design]
tags: [system-design, hld, search, ecommerce, indexing, ranking, postgresql, mongodb]
objectives:
  - Separate the catalog source of truth from the search index
  - Model facets, ranking signals, and freshness
  - Design a write path that keeps the index current
  - Identify the bottlenecks in deep pagination and hot queries
---

## Overview

Product search accepts a query plus filters and returns ranked products. The hard parts are relevance, freshness, and faceting at scale. The catalog database should not answer full-text queries directly; it feeds a dedicated index.

This design uses PostgreSQL as the catalog source of truth and a MongoDB search-document collection as the queryable index. In production you may swap the index for OpenSearch, but the architecture is the same.

## Requirements

- Keyword search across title, description, brand, and category.
- Faceted filters for category, brand, price, rating, and availability.
- Ranking by relevance, popularity, price, and stock.
- New or updated products searchable within a few minutes.
- Autocomplete suggestions.
- Pagination that stays stable under writes.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Products | 100M | Index size and sharding matter |
| Queries | 1B/day, ~50k/s peak | Cache and read replicas |
| Updates | 1M/day | Near-real-time indexing, not rebuilds |
| Facets | 5–10 per query | Precompute aggregations where possible |
| p99 latency | < 200 ms | Avoid deep offsets and cross-shard joins |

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

## Data model

### PostgreSQL

```sql title="postgres/catalog.sql"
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

PostgreSQL owns prices, stock, and relationships. The outbox guarantees that every catalog change is eventually indexed.

### MongoDB

```ts title="mongo/product-search.model.ts"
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

A production search engine would use BM25 and precomputed facets. MongoDB text indexes are a reasonable smaller-scale equivalent and keep the example runnable.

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

Indexing is idempotent: upsert by `productId`. A failed index update is retried from the outbox. Never publish before the catalog transaction commits.

## Ranking and facets

Signals: text relevance, popularity, rating, price competitiveness, stock availability, and personalization. Blend them with weights you can tune per category. Facets should be computed from the filtered result set; at scale, precompute common facets and cap the number of facet values.

```ts title="search/ranking.ts"
export function score(hit: SearchHit, query: string) {
  const text = hit.title.toLowerCase().includes(query.toLowerCase()) ? 1 : 0;
  const availability = hit.stock > 0 ? 1 : 0;
  return text * 3 + hit.popularity / 1000 + hit.rating + availability;
}
```

## Bottlenecks and trade-offs

| Bottleneck | Mitigation |
| --- | --- |
| Deep pagination | Cursor pagination by score and id |
| Index lag | Outbox + near-real-time indexer, freshness SLO |
| Hot queries | Redis cache and request coalescing |
| Facet explosion | Precompute facets, cap values |
| Index cost | Shard the index by category or region |

| Decision | Strength | Cost |
| --- | --- | --- |
| Separate index | Fast full-text and facets | Another system to operate |
| PostgreSQL source of truth | Strong invariants | Must sync the index |
| MongoDB text index | Simple to start | Weaker relevance than a search engine |
| Query cache | Low latency | Staleness and invalidation |

## Code example

```ts title="express/search.routes.ts"
router.get("/search", async (req, res, next) => {
  try {
    const { q, category, brand, cursor } = req.query as Record<string, string>;
    const filter: Record<string, unknown> = {};
    if (category) filter.category = category;
    if (brand) filter.brand = brand;
    if (q) filter.$text = { $search: q };

    const items = await ProductSearch.find(filter)
      .sort({ popularity: -1, productId: 1 })
      .limit(20)
      .lean();

    res.json({ items, nextCursor: items.at(-1)?.productId ?? null });
  } catch (error) {
    next(error);
  }
});
```

## Common mistakes

- Running full-text queries against the transactional catalog.
- Rebuilding the whole index for every change.
- Using offsets for deep pagination.
- Letting indexing lag without a freshness SLO.
- Returning stale stock without a fallback check.

## Key takeaways

- The catalog is the source of truth; the index is a derived read model.
- Use an outbox or CDC to keep the index current.
- Cursor pagination and query caching protect latency.
- Relevance is a product decision, not only a database feature.

## Next

Read [Design a ticket booking system for flash sales](/topics/design-a-ticket-booking-system-for-flash-sales) for another high-concurrency read/write problem.
