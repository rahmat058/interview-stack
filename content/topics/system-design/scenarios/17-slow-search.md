---
title: Slow search
summary: Move full-text search to an inverted index, keep it fresh with CDC, and stop running LIKE scans against the transactional database.
difficulty: intermediate
topic: slow-search
catalogTracks: [backend-system-design]
tags: [scenario, search, indexing, full-text, cdc, relevance]
objectives:
  - Recognize when the transactional database is the wrong search engine
  - Build and refresh an inverted index
  - Design query and ranking behavior
  - Handle freshness and deep pagination
---

## Overview

Search is different from transactional reads. It needs tokenization, relevance, facets, and prefix matching. Running `LIKE '%term%'` against a large table forces scans and cannot rank results.

## Symptom

Search queries take seconds and scale linearly with table size. Database CPU spikes during search. Results are hard to rank, and adding filters makes the query worse.

## Diagnose first

```mermaid title="Search index architecture"
flowchart TD
  Catalog[(Source database)] --> CDC[Outbox or CDC]
  CDC --> Indexer[Indexer]
  Indexer --> Search[(Search index)]
  Client[Client] --> API[Search API]
  API --> Cache[(Query cache)]
  API --> Search
```

## Fix

Use a dedicated search index such as OpenSearch, Elasticsearch, or a MongoDB text index for smaller scale. Keep the source database transactional.

```ts title="search/indexer.ts"
export async function indexProduct(product: Product) {
  await search.index({
    index: "products",
    id: product.id,
    document: {
      title: product.title,
      description: product.description,
      brand: product.brand,
      category: product.category,
      priceMinor: product.priceMinor,
      inStock: product.stock > 0,
      popularity: product.popularity,
    },
  });
}
```

```ts title="search/query.ts"
export async function searchProducts(query: string, cursor?: string) {
  const result = await search.search({
    index: "products",
    body: {
      query: {
        bool: {
          must: [{ multi_match: { query, fields: ["title^3", "description", "brand"] } }],
          filter: [{ term: { inStock: true } }],
        },
      },
      sort: [{ _score: "desc" }, { id: "asc" }],
      search_after: cursor ? [cursor] : undefined,
      size: 20,
    },
  });
  return result.hits.hits;
}
```

## Freshness

- Index changes through an outbox or change-data-capture stream.
- Make indexing idempotent by document id.
- Define a freshness SLO, for example searchable within two minutes.
- For critical price or stock fields, hydrate from the source database on read.

## Ranking and pagination

- Blend text relevance with popularity and availability.
- Use `search_after` or cursor pagination, not deep offsets.
- Cache common queries briefly.
- Cap result counts and facet values.

## Prevention

- Monitor index lag and query latency.
- Alert on indexing failures.
- Reindex from the source of truth when mappings change.
- Load-test with production-sized data.
- Review relevance with real queries.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Dedicated index | Fast relevance and facets | Another system to operate |
| Database full-text | Fewer moving parts | Weaker scale and ranking |
| Near-real-time index | Fresh results | Indexing load |
| Hydrate on read | Accurate prices | Extra lookup |

## Key takeaways

- Do not use `LIKE '%term%'` for search at scale.
- Index asynchronously and define a freshness SLO.
- Use cursor pagination and query caching.
- Treat relevance as a product concern.

## Next

Read [Users far away](/topics/users-far-away) for latency caused by geography.
