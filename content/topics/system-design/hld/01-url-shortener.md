---
title: Design a URL shortener
summary: Requirements, capacity math, API contract, PostgreSQL and MongoDB models in tabs, cache-aside redirects, a sharded short-code generator, collision retries, click analytics on a queue, and the metrics that explain a redirect incident.
difficulty: advanced
topic: design-a-url-shortener
catalogTracks: [backend-system-design]
tags: [system-design, hld, url-shortener, caching, sharding, postgresql, mongodb, redis, analytics]
objectives:
  - Turn vague requirements into measurable capacity targets
  - Choose a short-code generation strategy and defend it
  - Model links and click analytics in both PostgreSQL and MongoDB
  - Keep the redirect path fast with caching, replicas, and sensible failure behavior
  - Explain redirect status codes, expiration, negative caching, and hot-key handling
  - Instrument the read path so latency and cache incidents are diagnosable
---

## Overview

A URL shortener maps a long URL to a short code and redirects readers from that code to the destination. The write path is small; the read path is enormous. Most interview signal comes from how you handle the read-heavy tail: cache hits, hot keys, expiring links, abuse, and analytics without slowing down redirects.

The production scenario in this lesson is `sho.rt`, the link service behind a retail brand's marketing. The team creates roughly 100 million links a year, but the redirect tier serves about 10 billion redirects a month because every printed coupon, packaging insert, and SMS campaign funnels through a short code. Traffic is not smooth: a television spot during a live event can push 40,000 redirects per second onto a single code for six minutes, then drop to almost nothing. Edge nodes terminate TLS, the link API runs as Express or NestJS, PostgreSQL stores links, Redis fronts the code-to-URL mapping, and click events go to a queue instead of the request path.

The design goal is concrete: p99 redirect latency under 100 ms at 99.99% availability, while one code is viral, one Redis shard is failing over, and the primary database is running a schema migration.

## What a URL shortener does — and what it does not do

A shortener is a tiny key-value write path in front of a very large key-value read path, plus an analytics side channel. It is authoritative for the mapping and the expiration. It is not an access-control system.

| A URL shortener does | Why it matters in production |
| --- | --- |
| Map a code to a destination URL | The only durable fact the whole system depends on |
| Choose redirect status and caching semantics | `301` lets browsers cache; `302` keeps clicks visible |
| Enforce alias uniqueness | Two campaigns must never share a code |
| Enforce expiration on read | A cached entry outlives its row unless the read path re-checks |
| Accept idempotent create requests | Marketing tools retry on timeout and must not create duplicates |
| Serve redirects while the database is degraded | Cache and replicas absorb the read path |
| Emit click events asynchronously | Analytics is load, not correctness |

| A URL shortener does not do by itself | Use instead |
| --- | --- |
| Hide the destination from a determined reader | Anyone with the code can resolve it; use signed, short-lived tokens for private links |
| Detect phishing or malware | A scanning service plus a blocklist checked at create time and re-scanned later |
| Serve as an access-control mechanism | Authorization at the destination, or a signed redirect |
| Store the full analytics history cheaply | A columnar warehouse or object storage fed from the click stream |
| Absorb a DDoS | CDN, WAF, and edge rate limiting in front of the redirect route |
| Guarantee click counts are exact | Clicks are a sampled, retried, at-least-once stream |
| Rotate a destination automatically | Explicit owner action, or an auth-aware redirect at the destination |
| Provide per-click user identity | Server-side events on the destination site, not the shortener |

> [!INFO]
> A short code is public data, not a secret. Treating `sho.rt/launch` as an unguessable capability URL is a common design error: codes are printed, shared, and scraped. If the link must be private, sign it and expire it rather than relying on length.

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

The average hides the incident. One viral code can be a fifth of all redirect traffic for a few minutes, which turns a single Redis key into a hot shard and a single row into a traffic magnet. Size the cache for the peak working set, not the average.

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

Two contract details matter in production:

- `POST /api/v1/links` is idempotent on `Idempotency-Key`, scoped to the owner. A retried request returns the original code, not a second link.
- The redirect route is the root path, so reserved words (`api`, `health`, `admin`, `static`, `assets`, `favicon.ico`) must be rejected as aliases at create time. A reserved-word collision is a self-inflicted outage.

## How it works

The write path is a small transaction: validate and normalize the URL, resolve the custom alias, insert behind a unique index on `code`, then return. The unique index is the collision detector, so two concurrent creates for the same alias resolve deterministically instead of racing.

The read path is a lookup chain with two independent cache layers:

1. The CDN or edge node answers if a previous reader warmed it. A `301` is edge-cacheable; a `302` usually is not.
2. Redis answers the code-to-URL mapping with a TTL capped by the link's expiration.
3. A read replica answers the miss, and the API warms Redis.
4. A miss everywhere becomes a short negative entry, so random codes cannot hammer the primary.

Clicks are recorded out of band. The handler pushes a compact event onto a stream and returns immediately; a consumer batches it into the partitioned click store. Losing one click during a queue outage is acceptable. Adding 50 ms to every redirect is not.

```mermaid title="Redirect decision path"
flowchart TD
  R[Redirect request] --> E{Edge cache hit}
  E -->|hit| L[Respond with Location]
  E -->|miss| RC{Redis hit}
  RC -->|hit| L
  RC -->|miss| RR[(PostgreSQL read replica)]
  RR -->|row valid| W[Warm Redis with capped TTL]
  W --> L
  RR -->|no row| N[Write short negative entry]
  N --> G[410 Gone]
  RR -->|row expired| X[Tombstone and 410 Gone]
```

> [!WARNING]
> A `301` response is cached by the browser, not just by the CDN. If a campaign ships a `301` and the destination later changes, you cannot recall it for clients that already stored it. Default to `302` for anything marketing might edit and reserve `301` for immutable destinations you control.

## Short-code generation

Three viable strategies:

1. **Random base62** — generate 7 characters from `[0-9A-Za-z]`, insert, and retry on a unique violation. At 62^7 ≈ 3.5 trillion values, collisions are rare and retries are cheap.
2. **Counter ranges** — a coordination service hands each API node a block of integers; each node encodes its integers in base62. No collisions, predictable length, but requires a range allocator.
3. **Hash of the URL** — take the first N base62 characters of a hash. Deterministic, but collisions need probing and the same URL can map to different codes unless you canonicalize.

For interviews, random base62 with a unique index and a small retry loop is the simplest defensible answer. A counter range allocator is stronger when write throughput is high.

```ts title="express/base62.ts"
import { randomInt } from "node:crypto";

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

// randomInt is cryptographically strong and avoids the modulo bias of
// Math.floor(Math.random() * 62) at the edge of the range.
export function randomBase62(length = 7): string {
  let code = "";
  for (let index = 0; index < length; index += 1) {
    code += ALPHABET[randomInt(62)];
  }
  return code;
}
```

The birthday bound, not intuition, tells you when random codes stop being safe. With 100M live 7-character links, the collision probability per insert is about `100M / 3.5T ≈ 0.003%`. That is small but not zero, so the retry loop is mandatory rather than defensive coding.

| Strategy | Coordination | Collision handling | Failure mode |
| --- | --- | --- | --- |
| Random base62, 7 chars | None | Retry on unique violation | Retry storm when the code space gets crowded |
| Counter ranges | Range allocator | None needed | Allocator outage blocks writes |
| Hash prefix | None | Probe or lengthen | Same URL maps to multiple codes without canonicalization |

## Architecture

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

## Data model

The mapping is a narrow table: code, destination, owner, expiration. Everything else, such as clicks and referrers, is a partitioned table or a document collection. Both models below express the same design; the relational one comes first because its constraints are what make collisions and expiration correct.

```sql tab="PostgreSQL" group="link-model" groupTitle="The link model in PostgreSQL and MongoDB"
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

```ts tab="MongoDB" group="link-model"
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

The unique index on `code` gives collision detection for free: insert and let the database reject duplicates, then retry with a new code. Partition `link_clicks` monthly so analytics writes never bloat the redirect table.

MongoDB is a reasonable fit when analytics documents arrive faster than a relational schema wants to absorb them, or when the team already operates Mongo. The unique `code` index still protects uniqueness.

| Concern | PostgreSQL | MongoDB |
| --- | --- | --- |
| Code uniqueness | `UNIQUE (code)` constraint | Unique index on `code` |
| Expiration sweep | Partial index on `expires_at` plus a scheduled job | TTL index on `clickedAt` only |
| Click retention | Monthly partitions, detach and archive | `expireAfterSeconds` handles it |
| Owner listing | Composite index on `owner_id, created_at` | Compound index on `ownerId, createdAt` |
| Referential integrity | Foreign key from clicks to links | Application-enforced `code` reference |

> [!WARNING]
> Do not put a TTL index on `expiresAt` in MongoDB and call it expiration. The TTL monitor deletes documents in a background pass about once a minute, and the deleted link is then indistinguishable from a code that never existed. Enforce expiration on read and keep the row as the audit trail for "why did this 404".

## Write path implementation

The create endpoint has three jobs that are easy to get wrong: normalize the URL before storing it, separate a random-code collision (retry) from an alias collision (`409`), and stay idempotent when the client retries.

```ts tab="Express" group="create-endpoint" groupTitle="Create a link with collision retry and idempotency"
import { Router } from "express";
import { Pool } from "pg";

const router = Router();
const db = new Pool({ connectionString: process.env.DATABASE_URL });

// Only http and https are valid destinations. A javascript: or data: URL
// stored here becomes an open redirect and an XSS vector.
function normalizeUrl(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    url.hash = ""; // fragments never reach the server; drop them
    return url.toString();
  } catch {
    return null;
  }
}

router.post("/api/v1/links", async (request, response) => {
  const { longUrl, alias, expiresAt } = request.body as {
    longUrl: string;
    alias?: string;
    expiresAt?: string;
  };

  const destination = normalizeUrl(longUrl);
  if (!destination) {
    return response.status(400).json({ error: "invalid_url" });
  }

  // A random code can collide; the unique index turns that into a retry.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = alias ?? randomBase62(7);

    try {
      const { rows } = await db.query(
        `INSERT INTO links (code, long_url, owner_id, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING code, expires_at`,
        [code, destination, request.user.id, expiresAt ?? null]
      );

      return response.status(201).json({
        code: rows[0].code,
        shortUrl: `https://sho.rt/${rows[0].code}`,
        expiresAt: rows[0].expires_at,
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // A taken alias is a client error; a taken random code is our problem.
      if (alias) return response.status(409).json({ error: "alias_taken" });
    }
  }

  return response.status(503).json({ error: "no_code_available" });
});
```

```ts tab="NestJS" group="create-endpoint"
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Post,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";

@Controller("api/v1/links")
export class LinksController {
  constructor(private readonly prisma: PrismaClient) {}

  @Post()
  async create(
    @Body() body: { longUrl: string; alias?: string; expiresAt?: string }
  ) {
    const destination = normalizeUrl(body.longUrl);
    if (!destination) throw new BadRequestException("invalid_url");

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = body.alias ?? randomBase62(7);

      try {
        // The Prisma model mirrors the SQL table, including the unique code.
        const link = await this.prisma.link.create({
          data: {
            code,
            longUrl: destination,
            ownerId: body.ownerId,
            expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
          },
        });

        return { code: link.code, shortUrl: `https://sho.rt/${link.code}` };
      } catch (error) {
        // Prisma reports a unique violation as P2002; the rejected target names the column.
        const unique =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002";

        if (unique && body.alias) throw new ConflictException("alias_taken");
        if (!unique) throw error;
      }
    }

    throw new ServiceUnavailableException("no_code_available");
  }
}
```

Idempotency belongs above that loop, not inside it: store the `Idempotency-Key` with the request hash and the response, and replay the stored `201` body on retry. Reusing a key with a different `longUrl` is a `422`, not a second link.

## Redirect path implementation

The redirect handler is the only code that runs at 40,000 requests per second, so it must do the least possible work: one cache read, one fallback, one `Location` header, and a fire-and-forget click event.

```ts tab="Express" group="redirect-path" groupTitle="The redirect handler with expiration and click capture"
const MAX_TTL_MS = 300_000;
const EXPIRY_SLACK_MS = 60_000;

router.get("/:code", async (request, response) => {
  const key = `link:v2:${request.params.code}`;
  const cached = await redis.get(key);

  if (cached) {
    const entry = JSON.parse(cached);
    // A tombstone means deleted or expired; do not fall through to the database.
    if (entry.gone) return response.status(410).json({ error: "link_gone" });
    recordClick(request.params.code, request); // never awaited
    return response.redirect(302, entry.longUrl);
  }

  const { rows } = await db.query(
    `SELECT long_url, expires_at, deleted_at FROM links WHERE code = $1`,
    [request.params.code]
  );

  const row = rows[0];
  const expired =
    row?.expires_at && new Date(row.expires_at).getTime() <= Date.now();

  if (!row || row.deleted_at || expired) {
    // Short negative cache: random codes must not reach PostgreSQL again.
    await redis.set(key, JSON.stringify({ gone: true }), "EX", 30);
    return response.status(410).json({ error: "link_gone" });
  }

  // Never let the cache outlive the link, and never write a negative TTL.
  const remaining = row.expires_at
    ? new Date(row.expires_at).getTime() - Date.now() - EXPIRY_SLACK_MS
    : MAX_TTL_MS;
  const ttlMs = Math.max(1_000, Math.min(MAX_TTL_MS, remaining));

  await redis.set(
    key,
    JSON.stringify({ longUrl: row.long_url }),
    "PX",
    ttlMs
  );

  recordClick(request.params.code, request);
  return response.redirect(302, row.long_url);
});
```

```ts tab="NestJS" group="redirect-path"
import { Controller, Get, Inject, Param, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

@Controller()
export class RedirectController {
  constructor(
    private readonly links: LinksService,
    @Inject("REDIS") private readonly redis: Redis
  ) {}

  @Get(":code")
  async redirect(
    @Param("code") code: string,
    @Req() request: Request,
    @Res() response: Response
  ) {
    const entry = await this.links.resolve(code); // cache-aside inside the service

    if (entry.kind === "missing" || entry.kind === "expired") {
      // 410 for a code that once existed, 404 for one that never did.
      return response.status(410).json({ error: "link_gone" });
    }

    // Fire-and-forget: a queue outage must not become a redirect outage.
    void this.links.recordClick(code, request);

    return response.redirect(302, entry.longUrl);
  }
}
```

The click recorder must be safe to drop. Push a compact event onto a Redis Stream or the broker and acknowledge only after the consumer batches it into the click store. Never `await` the insert in the handler, and never let a queue exception escape into the response.

## Caching and consistency

- **Cache-aside** is the default. The API owns reads and writes to Redis; the database remains the source of truth.
- **Expiration must be enforced on read.** A cached entry can outlive its database row, so cache TTLs must never exceed the link expiration. If `expiresAt` is in the past, return `410 Gone` and delete the cache entry.
- **Negative caching** reduces database load for random codes. Keep the negative TTL short, for example 30 seconds.
- **Hot keys** are unavoidable when one link goes viral. Replicate the hot entry across edge nodes, or serve it from a read-through cache with request coalescing.
- **Deletes** should write a tombstone to the cache instead of deleting the key, so concurrent readers do not repopulate stale data.
- **Version the key** (`link:v2:<code>`) so a change to the cached payload rolls out by bumping the prefix instead of flushing Redis.

| Event | Cache action | Why |
| --- | --- | --- |
| Create | Warm the key with the read-miss TTL policy | The first visitor should not pay the database round trip |
| Read miss | Set with TTL capped by `expires_at` | The cache can never outlive the row |
| Delete | Set a tombstone with a short TTL | Concurrent readers cannot repopulate stale data |
| Expire | Tombstone on the first read after expiry | Readers learn immediately without a sweeper |
| Payload change | New key prefix, old keys age out | No flush and no cold-cache avalanche |

## Scaling and failure handling

- Add read replicas before sharding. Most shortener traffic is reads.
- Shard by `code` when the primary write volume or storage no longer fits one node. Sharding by `code` keeps redirect lookups single-shard.
- Route analytics writes through a queue. Losing a click event is acceptable; slowing a redirect is not.
- If Redis is unavailable, fall back to the database with a circuit breaker and a concurrency limit. The system degrades in latency, not correctness.
- If the primary is unavailable, continue serving cached redirects and reject new link creation with `503`.
- If a replica lags past the freshness budget, route misses for codes created in the last few minutes to the primary.

```mermaid title="Degradation ladder for the redirect path"
flowchart LR
  A[Redis shard down] --> B[Circuit breaker opens]
  B --> C[Read replicas absorb misses]
  C --> D{Replica pool saturated}
  D -->|no| E[Serve with higher latency]
  D -->|yes| F[Return 503 for cold codes only]
  F --> G[Warm codes still served from edge]
```

## Production notes

- **Reserved namespaces.** Reject aliases that collide with routes (`api`, `health`, `metrics`, `assets`, `admin`) at create time from one denylist, not from scattered checks.
- **Case sensitivity.** Base62 uses upper and lower case. Postgres `TEXT` comparison is case-sensitive, which matches the code space; adding a case-insensitive index later silently merges `Launch` and `launch`.
- **Bulk import.** Marketing imports millions of rows in batches. Use `COPY` or multi-row inserts and skip the per-row retry loop when codes come from a known-free range.
- **Cache warming after deploy.** A new key prefix starts cold. Warm the top 100k codes from the click stream before switching traffic, or roll the prefix gradually.
- **Abuse path.** Check a blocklist at create time and re-scan periodically. A link already printed on packaging cannot be deleted silently; mark it `blocked` and serve an interstitial.
- **Backups and restore.** The links table is small and precious. Test a restore: losing a week of codes breaks material that still exists in the physical world.
- **Rate limits on create.** The create route is the expensive one. Limit it per API key so a broken integration cannot exhaust the code space in an hour.

## Bottlenecks

- **One hot key.** A viral code concentrates tens of thousands of requests per second on one Redis shard. Detect it with per-key counts in the slow log or a proxy histogram; mitigate with edge caching, a per-process cache, or a replicated read-through layer.
- **Code-space pressure.** Retry cost rises as live links approach the code space. Track `unique_violation` per 10k inserts and add a character before it becomes a retry storm.
- **Replica lag.** Beyond Redis, a lagging replica returns a stale destination or a false miss. Bound the read with `statement_timeout` and watch lag against the freshness SLO.
- **Analytics write amplification.** Click events are 10× the link count. Monthly partitions keep index size flat; without them the click index becomes the largest object in the database.
- **Connection pool saturation.** Redirect traffic is bursty. Size the pool by replica cores and alert on queue time, not average utilization.
- **Edge cache churn.** Random codes pollute the edge cache. Cache only codes seen more than once, or cap the edge TTL to a few seconds.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| 301 redirect | Browser caching, less traffic | Hard to change destination or count clicks |
| 302 redirect | Countable, flexible | Every click reaches your servers |
| Random base62 | Simple, no coordination | Rare collision retries |
| Counter ranges | No collisions, short codes | Range allocator is extra infrastructure |
| PostgreSQL | Strong constraints, familiar analytics | Partitioning and sharding work |
| MongoDB | Flexible click documents, TTL indexes | Weaker relational guarantees |
| Edge cache in front of Redis | Absorbs viral codes | Purge becomes a multi-region problem |
| Tombstones over `DEL` | No stale repopulation race | Extra memory for deleted keys |

## Common mistakes

- Designing the write path first and ignoring the read-heavy tail.
- Forgetting that cached links can outlive their expiration.
- Counting clicks synchronously inside the redirect handler.
- Using a hash-only code without a collision strategy.
- Sharding before exhausting replicas and caching.
- Returning `500` when a random code collides instead of retrying.
- Shipping `301` for a campaign link that marketing will edit next week.
- Storing `javascript:` or `data:` URLs, which turns the shortener into an open redirect.
- Caching a `404` for a day, so a link created a minute later stays broken.
- Letting the click insert sit on the redirect's critical path.

## Metrics to watch

| Metric | Why it matters |
| --- | --- |
| Redirect p50, p95, p99 | The primary SLO; a p99 spike with a flat p50 points at a hot key |
| Edge and Redis hit ratio by code family | Cold cache after a deploy and abusive random traffic look identical without it |
| Origin redirect QPS per shard | Shows which shard a hot key landed on |
| Unique violations per 10k creates | Code-space pressure trend |
| Replica lag in seconds | Freshness of a destination change |
| Click stream lag and consumer backlog | Analytics correctness, not redirect correctness |
| 410 rate versus 404 rate | Broken printed links versus scanners |
| PostgreSQL connection wait time | Pool saturation during bursts |

Alert on redirect p99, hit-ratio collapse below the seasonal floor, replica lag above the freshness budget, and click-stream lag above a few minutes. Page on the redirect path; ticket on analytics.

## Key takeaways

- The redirect path should be a cache lookup with a durable fallback, not a join.
- A unique index turns collision handling into a retry, not a correctness problem.
- Analytics belongs on a queue and a partitioned store.
- Expiration, negative caching, and tombstones are part of the cache design, not afterthoughts.
- `301` versus `302` is a product decision about cacheability, not a style choice.
- Under cache failure the read path degrades in latency; under database failure it degrades in coverage. Both are survivable if you wrote the behavior down.

## Next

Continue with [Design a distributed rate limiter](/topics/design-a-distributed-rate-limiter) to protect the create endpoint, and [Design a notification platform](/topics/design-a-scalable-notification-platform) for another queue-heavy read/write system. For the cache mechanics behind the redirect path, read [Redis in production](/topics/redis).
