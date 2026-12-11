---
title: Design a URL shortener
summary: Requirements, capacity math, API contract, PostgreSQL and MongoDB data models, cache-aside redirects, and a sharded short-code generator.
difficulty: advanced
topic: design-a-url-shortener
catalogTracks: [backend-system-design]
tags: [system-design, hld, url-shortener, caching, sharding, postgresql, mongodb]
objectives:
  - Turn vague requirements into measurable capacity targets
  - Choose a short-code generation strategy and defend it
  - Model links and click analytics in both PostgreSQL and MongoDB
  - Keep the redirect path fast with caching, replicas, and sensible failure behavior
---

## Overview

A URL shortener maps a long URL to a short code and redirects readers from that code to the destination. The write path is small; the read path is enormous. Most interview signal comes from how you handle the read-heavy tail: cache hits, hot keys, expiring links, abuse, and analytics without slowing down redirects.

This walkthrough designs a system that creates links, redirects them, expires them, and records click events, while keeping p99 redirect latency under 100 ms.

## Functional requirements

- Create a short link from a long URL.
- Support an optional custom alias.
- Support an optional expiration time.
- Redirect a short code to the destination.
- Track click counts and basic analytics.
- Allow the owner to list and delete their links.

Out of scope for the first pass: rich dashboards, per-click user identity, and malware scanning pipelines. Mention them as extensions.

## Non-functional targets

| Property | Target | Consequence |
| --- | --- | --- |
| Redirect latency | p99 < 100 ms | Cache the code-to-URL mapping close to the edge |
| Availability | 99.99% redirects | Redirects must survive database incidents |
| Write latency | p99 < 300 ms | Collision checks and inserts must stay indexed |
| Durability | No lost links | Writes go to durable storage before returning success |
| Scale | 100M links, 10B redirects/month | Shard reads and partition analytics |

## Capacity estimates

Assume 100M new links per year and a 10:1 read-to-write ratio.

| Metric | Estimate | Reasoning |
| --- | --- | --- |
| Writes | ~3.2 writes/s average, ~50/s peak | 100M / 31.5M seconds |
| Reads | ~32 reads/s average, ~500/s peak | 10× writes |
| Storage | ~20 GB/year for links | 100M × ~200 bytes |
| Click events | ~10B/month | 10× link volume |
| Cache footprint | ~5 GB for 20M hot links | 80/20 rule, 250 bytes per entry |

These numbers are rough, but they change the design: the read tier needs a cache and replicas; analytics needs a queue and a columnar or partitioned store, not the primary links table.

## API design

```http title="Public API"
POST /api/v1/links
Content-Type: application/json
Idempotency-Key: 7c1b0e2a-...

{ "longUrl": "https://example.com/a/very/long/path", "alias": "launch", "expiresAt": "2027-01-01T00:00:00Z" }

201 Created
{ "code": "launch", "shortUrl": "https://sho.rt/launch", "expiresAt": "2027-01-01T00:00:00Z" }

GET /:code
301 Moved Permanently
Location: https://example.com/a/very/long/path

DELETE /api/v1/links/:code
204 No Content
```

Use `302 Found` when you need to count every click or change destinations later. Use `301 Moved Permanently` when the destination is immutable and you want browsers to cache the redirect. State the trade-off explicitly.

## Data model

### PostgreSQL

```sql title="postgres/links.sql"
CREATE TABLE links (
  id           BIGSERIAL PRIMARY KEY,
  code         TEXT NOT NULL UNIQUE,
  long_url     TEXT NOT NULL,
  owner_id     UUID NOT NULL,
  expires_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ
);

CREATE INDEX links_owner_created_idx ON links (owner_id, created_at DESC);
CREATE INDEX links_expiry_idx ON links (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE link_clicks (
  id          BIGSERIAL PRIMARY KEY,
  link_id     BIGINT NOT NULL REFERENCES links (id),
  clicked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  country     TEXT,
  referrer    TEXT,
  user_agent  TEXT
) PARTITION BY RANGE (clicked_at);
```

The unique index on `code` gives collision detection for free: insert and let the database reject duplicates, then retry with a new code. Partition `link_clicks` monthly so analytics writes never bloat the redirect table.

### MongoDB

```ts title="mongo/link.model.ts"
import { Schema, model } from "mongoose";

const LinkSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, index: true },
    longUrl: { type: String, required: true },
    ownerId: { type: String, required: true, index: true },
    expiresAt: { type: Date, index: true },
  },
  { timestamps: true }
);

export const Link = model("Link", LinkSchema);

export const ClickSchema = new Schema(
  {
    code: { type: String, required: true, index: true },
    clickedAt: { type: Date, default: Date.now },
    country: String,
    referrer: String,
    userAgent: String,
  },
  { collection: "link_clicks" }
);

// TTL index keeps analytics bounded.
ClickSchema.index({ clickedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 });
export const Click = model("Click", ClickSchema);
```

MongoDB is a reasonable fit when analytics documents arrive faster than a relational schema wants to absorb them, or when the team already operates Mongo. The unique `code` index still protects uniqueness.

## Short-code generation

Three viable strategies:

1. **Random base62** — generate 7 characters from `[0-9A-Za-z]`, insert, and retry on a unique violation. At 62^7 ≈ 3.5 trillion values, collisions are rare and retries are cheap.
2. **Counter ranges** — a coordination service hands each API node a block of integers; each node encodes its integers in base62. No collisions, predictable length, but requires a range allocator.
3. **Hash of the URL** — take the first N base62 characters of a hash. Deterministic, but collisions need probing and the same URL can map to different codes unless you canonicalize.

For interviews, random base62 with a unique index and a small retry loop is the simplest defensible answer. A counter range allocator is stronger when write throughput is high.

```ts title="express/base62.ts"
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export function encodeBase62(value: number): string {
  if (value === 0) return ALPHABET[0];
  let out = "";
  let n = value;
  while (n > 0) {
    out = ALPHABET[n % 62] + out;
    n = Math.floor(n / 62);
  }
  return out;
}
```

## Read and write paths

```mermaid title="URL shortener architecture"
flowchart TD
  Client[Browser or app] --> Edge[CDN and edge cache]
  Edge -->|cache miss| LB[Load balancer]
  LB --> API[Link API]
  API --> Cache[Redis cache]
  Cache -->|miss| Primary[(PostgreSQL primary)]
  API -->|write| Primary
  Primary --> Replica[(Read replicas)]
  Cache -->|hit| Edge
  API --> Queue[Analytics queue]
  Queue --> Store[(Click store)]
```

Read path: check the edge cache, then Redis, then a read replica. Cache the code-to-URL mapping with a TTL derived from the link expiration. Negative-cache missing codes briefly so abusive traffic cannot hammer the database.

Write path: validate and normalize the URL, check the custom alias, insert into the primary, then update the cache. Return only after the durable insert commits.

## Request flow

```mermaid title="Create then redirect"
sequenceDiagram
  participant U as User
  participant A as Link API
  participant D as PostgreSQL
  participant C as Redis
  participant B as Browser
  U->>A: POST /links with long URL
  A->>D: INSERT link code and URL
  D-->>A: row committed
  A->>C: SET code to URL
  A-->>U: 201 with short URL
  B->>A: GET /code
  A->>C: GET code
  alt cache hit
    C-->>A: long URL
  else cache miss
    A->>D: SELECT long URL by code
    D-->>A: long URL
    A->>C: SET code to URL
  end
  A-->>B: 301 Location long URL
```

## Caching and consistency

- **Cache-aside** is the default. The API owns reads and writes to Redis; the database remains the source of truth.
- **Expiration must be enforced on read.** A cached entry can outlive its database row, so cache TTLs must never exceed the link expiration. If `expiresAt` is in the past, return `410 Gone` and delete the cache entry.
- **Negative caching** reduces database load for random codes. Keep the negative TTL short, for example 30 seconds.
- **Hot keys** are unavoidable when one link goes viral. Replicate the hot entry across edge nodes, or serve it from a read-through cache with request coalescing.
- **Deletes** should write a tombstone to the cache instead of deleting the key, so concurrent readers do not repopulate stale data.

## Scaling and failure handling

- Add read replicas before sharding. Most shortener traffic is reads.
- Shard by `code` when the primary write volume or storage no longer fits one node. Sharding by `code` keeps redirect lookups single-shard.
- Route analytics writes through a queue. Losing a click event is acceptable; slowing a redirect is not.
- If Redis is unavailable, fall back to the database with a circuit breaker and a concurrency limit. The system degrades in latency, not correctness.
- If the primary is unavailable, continue serving cached redirects and reject new link creation with `503`.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| 301 redirect | Browser caching, less traffic | Hard to change destination or count clicks |
| 302 redirect | Countable, flexible | Every click reaches your servers |
| Random base62 | Simple, no coordination | Rare collision retries |
| Counter ranges | No collisions, short codes | Range allocator is extra infrastructure |
| PostgreSQL | Strong constraints, familiar analytics | Partitioning and sharding work |
| MongoDB | Flexible click documents, TTL indexes | Weaker relational guarantees |

## Common mistakes

- Designing the write path first and ignoring the read-heavy tail.
- Forgetting that cached links can outlive their expiration.
- Counting clicks synchronously inside the redirect handler.
- Using a hash-only code without a collision strategy.
- Sharding before exhausting replicas and caching.

## Key takeaways

- The redirect path should be a cache lookup with a durable fallback, not a join.
- A unique index turns collision handling into a retry, not a correctness problem.
- Analytics belongs on a queue and a partitioned store.
- Expiration, negative caching, and tombstones are part of the cache design, not afterthoughts.

## Next

Continue with [Design a distributed rate limiter](/topics/design-a-distributed-rate-limiter) to protect the create endpoint, and [Design a notification platform](/topics/design-a-scalable-notification-platform) for another queue-heavy read/write system.
