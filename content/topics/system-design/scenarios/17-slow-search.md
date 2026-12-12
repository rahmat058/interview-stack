---
title: Slow search
summary: Why LIKE scans take the whole storefront down and what replaces them — an inverted index, BM25 ranking, outbox-driven indexing, freshness SLOs, alias-based reindexes, and cursor pagination that survives deep pages.
difficulty: intermediate
topic: slow-search
catalogTracks: [backend-system-design]
tags: [scenario, search, indexing, full-text, cdc, relevance, opensearch, postgresql]
objectives:
  - Recognize when the transactional database is the wrong search engine
  - Explain how an inverted index and BM25 scoring turn text into ranked results
  - Build and refresh an index from an outbox without blocking writes
  - Design query, ranking, and pagination behaviour that holds at depth
  - Handle freshness, reindexing, and index failure with a real fallback
---

## Overview

The scenario is product search on `shop.example.com`. The catalog holds 4.2 million SKUs across 61 categories. Search was implemented the way it usually is: one endpoint, one SQL query, running against the same PostgreSQL primary that serves checkout.

```sql
SELECT id, title, price_minor
FROM products
WHERE title ILIKE '%' || $1 || '%'
ORDER BY popularity DESC
LIMIT 20;
```

For two years this was acceptable. At 60 searches per second the query took 240 ms and the primary had room. Then a marketing campaign pushed search to 420 requests per second at 07:00 UTC. A leading-wildcard `ILIKE` cannot use a B-tree index, so every one of those requests was a sequential scan over 4.2 million rows. Database CPU went to 100 percent, the pool queue grew, and checkout — which used the same pool — started returning 502s. The storefront was down for eleven minutes because of a search box, and the top query in `pg_stat_statements` was responsible for 74 percent of total database time.

The second failure was subtler. Even when search was fast enough, it was wrong: `popularity DESC` is not relevance, `%term%` cannot match a misspelling, there were no facets, and any filter added to the query made it slower rather than narrower. Search is a different workload from transactional reads. It needs tokenisation, ranking, and an index shaped like the query, not like the table.

## Symptom

| Observation | What it tells you |
| --- | --- |
| Search p99 scales linearly with row count | Sequential scan; no index matches the predicate |
| `EXPLAIN ANALYZE` shows `Seq Scan` with millions of rows removed by filter | Leading wildcard, function on the column, or a type mismatch |
| Database CPU spikes correlate with search traffic, not with writes | Search shares the OLTP primary and is consuming its capacity |
| Adding a filter makes the query slower | The plan is a scan plus filter; a real index narrows *before* fetching |
| Checkout 5xx during a search traffic spike | Shared connection pool; search is starving the transactional path |
| Zero-result rate high for obvious queries | No stemming, synonyms, or typo tolerance |
| Results feel arbitrary | Ordering by a business metric instead of a relevance score |

The tell is that the query is fast when the table is small and slow when it is large, with no knee and no cache plateau. A query with a matching index has a knee: it stays flat until the working set exceeds memory.

## Diagnose

Confirm the scan before designing anything.

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title FROM products
WHERE title ILIKE '%keyboard%'
ORDER BY popularity DESC
LIMIT 20;

-- Top offenders by total time, which is what took the primary down.
SELECT calls,
       round(mean_exec_time::numeric, 1) AS mean_ms,
       round(total_exec_time::numeric, 0) AS total_ms,
       left(query, 80)
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 10;
```

Two answers are possible, and they lead to different designs:

- **A trigram index fixes the scan.** If the search requirement is genuinely "substring match on one column", `pg_trgm` with a GIN index removes the sequential scan without adding a system. This is the right answer for an admin back office with 200k rows.
- **The requirement is search.** Relevance, typo tolerance, facets, and multi-field matching are not things a substring index does. At that point the index belongs in a search engine and the database stays transactional.

```mermaid title="Search index pipeline"
flowchart TD
  PG[(PostgreSQL products)] --> Outbox[(Outbox table)]
  Outbox --> Relay[Outbox relay worker]
  Relay --> Queue[Product changed topic]
  Queue --> Indexer[Indexer workers]
  Indexer --> Shard1[Index shard 1]
  Indexer --> Shard2[Index shard 2]
  Indexer --> Shard3[Index shard 3]
  Client[Browser] --> API[Search API]
  API --> Cache[(Query cache)]
  API --> Coord[Coordinating node]
  Coord --> Shard1
  Coord --> Shard2
  Coord --> Shard3
  API --> Hydrate[(Price and stock lookup)]
```

```mermaid title="One search request across shards"
sequenceDiagram
  participant C as Client
  participant A as Search API
  participant N as Coordinating node
  participant S as Three shards
  participant D as PostgreSQL
  C->>A: GET /api/search with q and cursor
  A->>N: search with size and search_after
  N->>S: query each shard including replicas
  S-->>N: top hits with scores
  N->>N: merge and re-sort by score
  N-->>A: page of ids plus highlights
  A->>D: SELECT price stock WHERE id IN page ids
  A-->>C: results with live price and stock
```

The second diagram is the reason shard count matters: a query touches every shard once, and every shard spends at least one round trip. Ten shards on one node is ten times the work for the same result set.

## What a search index does — and what it does not do

A search engine is a second, derived store optimised for text retrieval and ranking. It is not a database.

| A search index does | Why search needs it |
| --- | --- |
| Builds an inverted index from terms to documents | A term lookup becomes a postings-list read instead of a table scan |
| Analyses text: tokenisation, lowercasing, stemming, stop words, synonyms | `keyboards` matches `keyboard`, and `laptop` can match `notebook` |
| Scores by relevance with BM25 or similar | Results are ordered by fit, not by an unrelated column |
| Applies filters and facets cheaply inside the query | `inStock`, brand, and price range narrow the candidate set |
| Tolerates typos with fuzzy matching and prefix queries | Users type `mech` and `keybord` |
| Returns highlights and per-field boosts | The UI can explain why a result matched |
| Scales reads with replicas and shards | Search traffic stops competing with checkout |
| Supports cursor pagination over a stable sort | Deep pages stay constant cost |

| A search index does not do by itself | Use instead |
| --- | --- |
| Hold the system of record for price, stock, or orders | PostgreSQL or MongoDB, hydrated on read |
| Enforce uniqueness or referential integrity | Database constraints |
| Give read-your-writes consistency | Refresh control, or read the source for the just-written entity |
| Join across entities efficiently | Denormalise into the document at index time |
| Guarantee durability of the source data | The transactional database plus its WAL |
| Fix bad mappings after the fact | A reindex into a new index behind an alias |
| Answer "how many orders last quarter" | SQL, or a warehouse |
| Reduce storage cost | Index size is typically comparable to or larger than the source text |
| Replace relevance tuning with a default analyser | A product decision about boosting and synonyms |

> [!INFO]
> "The index is eventually consistent" is a product requirement, not an implementation detail. A seller who edits a price and immediately searches for their own listing will not find the new price unless the page reads it from the source. Decide the freshness SLO per field: title and description can lag two minutes, price and stock should be hydrated on read.

## How it works

Text analysis turns a document into a set of terms. The analyser tokenises `Mechanical Keyboards, Brown Switches` into tokens, lowercases them, removes stop words, and stems each to a root. The resulting terms are written into a postings list per term: term → documents containing it, plus term frequency and field position. That structure is why a query for `keyboard` is a lookup rather than a scan.

Ranking uses BM25, which balances three signals: term frequency (a document mentioning the term more often scores higher, with saturation so repetition cannot dominate), inverse document frequency (rare terms are more informative than common ones), and document length normalisation (short documents are not penalised for lacking space). Field boosts multiply this: `title^3` in the tabbed example says a title match counts three times as much as a description match.

A query fans out: the coordinating node sends it to one copy of every shard, each shard computes its own top 20 by score, and the coordinator merges the results into a global top 20. With `from: 100, size: 20` each shard must materialise 120 documents, which is why offset paging gets expensive quadratically-ish with depth and why `search_after` exists.

Underneath, an index is a set of immutable segments. A refresh makes buffered documents visible to search — a one-second interval by default — which is where near-real-time semantics come from. A translog records writes for durability between refreshes. Segments are merged in the background, and merges are the usual explanation for "indexing is fast but CPU is high at night".

## Fix

Index asynchronously from an outbox, then query the index.

```sql title="PostgreSQL fallback tab" tab="PostgreSQL" group="search-query" groupTitle="The same search in PostgreSQL and OpenSearch"
-- Use this for admin screens and small tables, and as the fallback when the
-- search cluster is unavailable. It is not a substitute for relevance ranking.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Trigram GIN makes ILIKE '%term%' indexable. CONCURRENTLY keeps writes alive,
-- and it must run outside a transaction block.
CREATE INDEX CONCURRENTLY products_title_trgm
  ON products USING gin (title gin_trgm_ops);

-- Lexeme search: a stored tsvector with weighted fields and a GIN index.
ALTER TABLE products ADD COLUMN search_vector tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B')
  ) STORED;

CREATE INDEX CONCURRENTLY products_search_vector_idx
  ON products USING gin (search_vector);

-- Filtering in SQL is the one real advantage: no denormalisation, no lag.
SELECT id, title,
       ts_rank(search_vector, websearch_to_tsquery('english', $1)) AS rank
FROM products
WHERE search_vector @@ websearch_to_tsquery('english', $1)
  AND stock > 0
ORDER BY rank DESC, id ASC
LIMIT 20;
```

```ts title="search/query.ts" tab="OpenSearch" group="search-query"
export async function searchProducts(
  query: string,
  searchAfter?: Array<string | number>
) {
  const result = await search.search({
    index: "products",
    body: {
      query: {
        bool: {
          must: [{ multi_match: { query, fields: ["title^3", "description", "brand"] } }],
          filter: [{ term: { inStock: true } }],
        },
      },
      // A deterministic tiebreaker is mandatory. Without it, documents with
      // equal scores can be skipped or repeated between pages.
      sort: [{ _score: "desc" }, { id: "asc" }],
      search_after: searchAfter,
      size: 20,
    },
  });

  const hits = result.hits.hits;
  // The cursor is the sort tuple of the last hit, not a document id.
  const nextCursor = hits.length ? hits[hits.length - 1].sort : undefined;
  return { hits, nextCursor };
}
```

```ts title="search/indexer.ts" tab="Indexer" group="search-indexer" groupTitle="Getting documents into the index"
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

```ts title="workers/outbox-relay.ts" tab="Outbox relay" group="search-indexer"
// Indexing inside the write request couples checkout latency to search health.
// Write an outbox row in the same transaction, then let a relay publish it.
export async function relayOnce(batchSize = 500) {
  const { rows } = await db.query(
    `SELECT id, aggregate_id, payload
       FROM outbox
      WHERE topic = 'product.changed'
      ORDER BY id
      LIMIT $1
      FOR UPDATE SKIP LOCKED`,
    [batchSize]
  );

  for (const row of rows) {
    await queue.add("product.changed", { productId: row.aggregate_id });
    await db.query("DELETE FROM outbox WHERE id = $1", [row.id]);
  }

  return rows.length;
}
```

```ts title="search/bulk-index.ts" tab="Idempotent bulk" group="search-indexer"
// A retried or replayed event must not resurrect an older document.
// version_type external_gte compares a monotonic version, here updatedAt in millis.
export async function bulkIndex(products: Product[]) {
  const body = products.flatMap((product) => [
    {
      index: {
        _index: "products",
        _id: product.id,
        version: new Date(product.updatedAt).getTime(),
        version_type: "external_gte",
      },
    },
    {
      title: product.title,
      description: product.description,
      brand: product.brand,
      category: product.category,
      priceMinor: product.priceMinor,
      inStock: product.stock > 0,
      popularity: product.popularity,
    },
  ]);

  const result = await search.bulk({ body });
  if (result.errors) {
    // Partial failure is normal: retry only the failed items, then alert.
    const failed = result.items.filter((item) => item.index?.error);
    throw new Error(`bulk indexing failed for ${failed.length} documents`);
  }
}
```

```bash title="ops/reindex.sh" tab="Alias reindex" group="search-indexer"
# Reindex into a new index, then move the alias. Readers never see a half-full index.
curl -sS -X PUT "$SEARCH/products_v2"

curl -sS -X POST "$SEARCH/_reindex?wait_for_completion=false" -H 'Content-Type: application/json' -d '{
  "source": { "index": "products_v1" },
  "dest":   { "index": "products_v2" }
}'

# Swap only after the reindex task reports completed and doc counts match.
curl -sS -X POST "$SEARCH/_aliases" -H 'Content-Type: application/json' -d '{
  "actions": [
    { "remove": { "index": "products_v1", "alias": "products" } },
    { "add":    { "index": "products_v2", "alias": "products" } }
  ]
}'
```

```ts title="Deep paging with from and size" tab="Offset" group="search-paging" groupTitle="Pagination, offset versus cursor"
// Every shard must fetch from + size documents and the coordinator throws
// most of them away. Beyond max_result_window (10,000 by default) this errors.
async function pageOne(query: string, page: number) {
  const result = await search.search({
    index: "products",
    body: {
      query: { match: { title: query } },
      from: (page - 1) * 20,
      size: 20,
    },
  });
  return result.hits.hits;
}
```

```ts title="One cursor per page" tab="Cursor" group="search-paging"
// search_after is constant cost per page: each shard returns only top size
// documents after the cursor position. Requires a unique tiebreaker.
export async function nextPage(query: string, cursor?: Array<string | number>) {
  const result = await search.search({
    index: "products",
    body: {
      query: { match: { title: query } },
      sort: [{ _score: "desc" }, { id: "asc" }],
      search_after: cursor,
      size: 20,
    },
  });

  const hits = result.hits.hits;
  return {
    hits,
    cursor: hits.length ? hits[hits.length - 1].sort : undefined,
  };
}
```

The mapping is as much a design decision as the query. `title` and `description` are `text` (analysed, searchable). `brand`, `category`, and `id` are `keyword` (exact filter and aggregation). Getting this backwards is the classic failure: aggregating on a `text` field either errors or, with fielddata enabled, consumes heap until the node falls over.

## Freshness

- Index changes through an outbox or change-data-capture stream, never synchronously inside the user's write request.
- Make indexing idempotent by document id, and monotonic by `updatedAt`, so a replayed event cannot overwrite a newer one.
- Define a freshness SLO, for example searchable within two minutes, and measure it as `now - document.updatedAt` on the documents a query actually returns.
- For critical price or stock fields, hydrate from the source database on read. The index supplies the candidate set; the database supplies the truth.
- Use `refresh=wait_for` only on paths that need read-your-writes — a seller previewing their own listing — because it converts an async write into a latency cost.
- Watch the consumer's lag, not only the index size. A stopped indexer looks healthy from the query side until the catalog drifts.

## Ranking and pagination

- Blend text relevance with popularity and availability: boost `title` above `description`, then apply a small availability or margin boost rather than replacing the score.
- Use `search_after` or cursor pagination, not deep offsets. Offset paging costs `from + size` per shard and fails past `max_result_window`.
- Cache common queries briefly — head terms are a tiny fraction of distinct queries but a large fraction of traffic.
- Cap result counts and facet values. A facet over 50,000 distinct brands is a denial-of-service you built yourself.
- Treat relevance as a product concern: gather real zero-result queries, review top queries weekly, and keep a small labelled set for regression checks.

## Production notes

- **Alias everything.** Applications write to the alias `products`, never to a concrete index. Reindexes become an alias swap instead of a maintenance window.
- **Size shards by data, not by node count.** Aim for tens of gigabytes per shard and keep the shard count a small multiple of the data nodes; every extra shard adds fan-out cost to every query.
- **Turn refresh off during bulk loads.** Set `refresh_interval: -1` for a reindex, then restore it; otherwise each bulk batch pays a refresh.
- **Bound query cost.** Set a timeout and a `terminate_after` for expensive queries, cap `track_total_hits`, and reject wildcard-only queries.
- **Keep a fallback.** When the search cluster is red, serve a degraded path from PostgreSQL with `websearch_to_tsquery`, or return cached results with a banner. Search being down should not take checkout down with it.
- **Isolate the blast radius.** Search must not share the transactional connection pool. Its own service, own credentials, own pool.
- **Rehearse a reindex.** Measure how long a full reindex takes at production size; that number is part of the recovery time objective, because an index is a rebuildable derived store.

> [!WARNING]
> Do not serve prices and stock from the index as if they were authoritative. An indexing lag of ninety seconds means a customer can add an out-of-stock item at a stale price, and a refund or a negative-inventory incident follows. Search returns candidates; the transactional database confirms price, stock, and eligibility at the moment of truth.

## Bottlenecks

- **Sequential scans on the OLTP primary.** The original incident: search competing with writes for the same CPU and connections.
- **Shard fan-out.** Every query touches one copy of every shard. Ten shards means ten times the per-query work and a coordinator that becomes CPU-bound.
- **Deep pagination.** `from + size` grows per shard; `search_after` does not.
- **Aggregations on high-cardinality fields.** Facets over `keyword` fields with millions of distinct values are memory- and CPU-heavy.
- **Refresh and merge pressure.** Frequent refreshes create many small segments; merges then consume I/O and CPU in the background.
- **Indexing bursts.** A catalog export that emits a million change events at once fills the queue and the indexer thread pool, and rejections begin.
- **Coordinator heap.** Merging large result sets, sorting, and scripted scoring all happen on the coordinating node.
- **JVM heap and garbage collection.** Long GC pauses show up as latency spikes across every query on that node.
- **Disk watermarks.** Past the low watermark, shards stop being allocated; past the high watermark, indices become read-only.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Dedicated search index | Fast relevance, facets, typo tolerance at scale | Another system to operate, monitor, and reindex |
| Database full-text with `tsvector` | No new system, transactional filters, no lag | Weaker ranking, no fuzzy match, cost on the OLTP primary |
| Trigram index only | Removes the sequential scan cheaply | Substring matching, no relevance, large index |
| Near-real-time index | Fresh results within seconds | Refresh and indexing load |
| Long refresh interval | Higher indexing throughput | Stale results for longer |
| Hydrate on read | Correct prices and stock | Extra lookup per result page |
| Denormalised documents | Fast, join-free queries | Reindexing on schema change; duplicated data |
| More shards | Parallelism for large data | Fan-out cost and cluster overhead |
| More replicas | Query throughput and availability | Storage and indexing write amplification |

## Common mistakes

- Running `LIKE '%term%'` or `ILIKE` on a large table and calling it search.
- Wrapping the indexed column in a function, which disables the index without an expression index.
- Indexing synchronously inside the write request, so a slow search cluster slows checkout.
- Shipping the index without an alias, then needing a full downtime reindex for a mapping change.
- Sorting by score without a unique tiebreaker, then losing or duplicating documents between pages.
- Using deep offset pagination and discovering `max_result_window` in production.
- Aggregating on analysed `text` fields and enabling fielddata as a "fix".
- Serving price and stock straight from the index with a two-minute lag.
- Treating a bulk indexing partial failure as a total success because the HTTP status was 200.
- Retrying a stale event without a version check and rolling a document backwards.
- No fallback path: a red cluster turns into a blank search page and a support queue.
- Load-testing with 10,000 documents and extrapolating to 4 million.

## Metrics to watch

- **Query latency:** p50, p95, and p99 end to end, plus the engine's own phase timings to separate queue, query, and fetch.
- **Query rate and error rate:** 5xx, timeouts, and rejected searches per route.
- **Index lag:** `now - newest indexed updatedAt`, and consumer lag on the change stream. Alert on minutes, not on message counts.
- **Bulk rejections:** indexer thread-pool rejections and queue depth; the first sign that indexing traffic exceeds capacity.
- **Refresh and merge time:** segment count per shard, refresh duration, and merge throttling.
- **Shard health:** unassigned shards, cluster status, disk watermark level.
- **Zero-result rate and click-through:** the only honest relevance metrics; a rising zero-result rate usually means an analyser or synonym change.
- **Cache effect:** query-cache hit rate and origin search rate.
- **Heap and GC:** old-generation usage, GC pause p99, and per-node heap pressure.

## Prevention

- Put a query budget in front of the database: search traffic gets its own service, its own pool, and its own limits.
- Keep a standing load test that replays production-sized data and a realistic query mix, including the long tail.
- Alert on index lag, bulk rejections, and zero-result rate, not only on cluster status.
- Make every mapping change go through a reindex-into-new-index behind an alias, with a documented rollback.
- Review relevance with real queries monthly; keep a labelled regression set of about a hundred queries.
- Document the fallback path and test it, so "search is down" degrades instead of failing.
- Measure reindex duration at production scale and include it in the recovery time objective.

## Key takeaways

- A leading-wildcard `LIKE` is a table scan; it is not search, and it scales with rows.
- Search is a separate workload with a separate index, service, and connection budget.
- An inverted index plus BM25 gives relevance; a `tsvector` or trigram index gives matching without ranking.
- Index asynchronously from an outbox, idempotently and monotonically, and define a freshness SLO.
- Hydrate price and stock from the source; the index is a candidate generator, not a ledger.
- `search_after` with a unique tiebreaker is the only pagination that survives depth.
- An index is rebuildable, so reindex time is part of your recovery objective, and aliases are what make it boring.

## Next

Read [Users far away](/topics/users-far-away) for latency caused by geography, then [Slow queries](/topics/slow-queries) for the transactional side of the same database.
