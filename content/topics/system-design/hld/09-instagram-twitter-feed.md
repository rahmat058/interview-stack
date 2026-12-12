---
title: Design an Instagram or Twitter feed
summary: A pop star with 120M followers posts while 200M people open the app — hybrid fan-out, timeline storage, ranking signals, cursor pagination, cache strategy, PostgreSQL follow graphs against MongoDB timelines, and the metrics that tell you whether writes or reads are the problem.
difficulty: advanced
topic: design-an-instagram-or-twitter-feed
catalogTracks: [backend-system-design]
tags: [system-design, hld, feed, fan-out, social, timeline, postgresql, mongodb, caching, celebrity]
objectives:
  - Compare fan-out on write and fan-out on read, with the arithmetic behind the threshold
  - Handle celebrity accounts without exploding writes or read latency
  - Model posts, follows, and timelines in PostgreSQL and MongoDB
  - Keep feed reads fast with caching, hydration, and stable cursor pagination
  - Recognize which side of the system is saturating from the metrics
---

## Overview

A social feed shows posts from accounts a user follows, ranked and paginated. The core design decision is **fan-out**: when a post is created, do you write it into every follower's timeline (write fan-out), or do you merge followed authors at read time (read fan-out)? Most large systems use a hybrid.

Picture the moment that decides the architecture. At 09:00 a pop star with 120 million followers posts a single photo. Within a minute, 200 million people open the app in a dozen regions, and the feed for each of them must show that photo near the top. If fan-out is write-based and unbounded, that one post becomes 120 million timeline inserts, delivered as a burst, competing with every other write in the system. If fan-out is read-based for everyone, each of those 200 million feed reads has to fetch the followee list, pull recent posts, merge, and rank — and the read path becomes the most expensive thing you own.

The design in this lesson is the hybrid every large product converges on: precompute timelines for ordinary accounts, keep celebrity posts out of the fan-out and merge them at read time, cap the stored timeline, and cache only what is safe to cache. The interesting work is in the seams — unfollows, deletes, backfills, and the ranking change you cannot deploy in one step.

> [!INFO]
> Fan-out is a cost-shifting decision, not a correctness decision. Moving work from write to read changes which fleet gets saturated and what the latency budget looks like; it never changes what the user is allowed to see. Say that out loud in an interview before you pick a threshold.

## What this design does — and what it does not do

| This design does | Why it belongs here |
| --- | --- |
| Store the follow graph with a cheap reverse index | "Who follows me" drives fan-out; "who do I follow" drives read-time merge |
| Precompute timelines for ordinary authors | Turns an N-way merge into one indexed range read |
| Exclude celebrity posts from fan-out | A single post must not become 120M writes |
| Merge celebrity posts at read time | Keeps the write path flat and the read path bounded |
| Cap and trim stored timelines | Storage stays proportional to users, not to history |
| Rank with precomputed signals | Scoring on the read path must be cheap and cacheable |
| Paginate by cursor, not offset | Feeds shift constantly; offsets skip and duplicate items |
| Cache the first page with invalidation | The first page is the overwhelming majority of reads |

| This design does not do by itself | Where it belongs |
| --- | --- |
| Model training and embedding generation | A separate ML platform feeding scores into the store |
| Media upload, transcoding, and delivery | The media pipeline plus a CDN |
| Search over posts and hashtags | A search index, not the timeline store |
| Spam, abuse, and misinformation ranking | Trust and safety signals mixed into the ranker |
| Notification fan-out for likes and comments | The notification platform, with its own rate limits |
| Ad insertion and auction | A separate ads serving path |
| Consistent read-after-write across regions | A session-aware read tier or read-your-writes token |

> [!WARNING]
> Do not build fan-out as a request-path operation. Writing 200 timeline entries inside the "create post" request makes post latency a function of follower count, and one large-but-not-celebrity account will stall publish for everyone behind it. Enqueue the fan-out, return the post, and let workers catch up — then measure the delivery lag as a first-class metric.

## Requirements

- Publish posts with text, media, and timestamps.
- Follow and unfollow users.
- Read a ranked, paginated home feed.
- Support likes, comments, and view counts.
- Deliver new posts within seconds for normal accounts.
- Handle celebrity accounts with millions of followers.
- Keep reads stable while the feed shifts under the user.
- Survive the deletion of a post that is already in millions of timelines.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Users | 500M | Shard the graph |
| Posts | 100M/day | Write-heavy fan-out |
| Feed reads | 10B/day | Cache and precomputed timelines |
| Average followers | 200 | Write fan-out is feasible |
| Celebrity followers | 50M+ | Read fan-out or hybrid |

The arithmetic that drives the design:

- **Fan-out write rate.** 100M posts/day is about 1,160 posts/s. At an average of 200 followers, that is roughly 232k timeline inserts/s — large but shardable, and it fits a write-optimized store.
- **The celebrity outlier.** One post to 50M followers is 50M inserts. If that lands in a single fan-out job, it is more write volume than the entire rest of the platform produces in three minutes, from one user, at an unpredictable time. That single inequality is the reason the hybrid exists.
- **Read rate.** 10B reads/day averages 116k reads/s but peaks far higher during events. A read that touches 200 timelines and 500 posts is two orders of magnitude more expensive than one indexed range read.
- **Cache footprint.** 500M users times a first page of 20 entries at roughly 40 bytes each is around 400 GB — too large to hold entirely, which is why you cache the hot subset and keep the fallback path fast.
- **Timeline storage.** A capped timeline of about 800 entries at ~50 bytes per entry is roughly 40 KB per active user, a few terabytes of timelines total, versus petabytes if you never trim.

## API design

```http title="Feed API"
POST /api/v1/posts
{ "text": "Shipping the feed design today", "mediaIds": ["m1"] }
201 Created
{ "postId": "p_123", "createdAt": "2026-05-01T10:00:00Z" }

GET /api/v1/feed?cursor=...
200 OK
{ "items": [{ "postId": "p_123", "authorId": "u1", "score": 0.91 }], "nextCursor": "..." }

POST /api/v1/users/u2/follow
```

| Response | Meaning | Client behavior |
| --- | --- | --- |
| `201` on `posts` | Post stored, fan-out queued | Render optimistically, refresh later |
| `200` on `feed` | Page returned with an opaque cursor | Page forward with the cursor, never with an offset |
| `200` with fewer items than requested | The timeline is exhausted for this cursor | Stop paging or refresh from the top |
| `409` on `follow` | Already following | Treat as success |
| `404` on a hydrated post | Deleted or hidden after fan-out | Silently drop the item and keep the page |

The cursor is opaque on purpose. Encode the rank score and the post id together — for example base64 of `score:postId` — so the next page can resume exactly where the last one stopped even as new posts arrive at the top.

## Data model

PostgreSQL holds the graph and the canonical posts, because both are relational and both enforce invariants. MongoDB holds the precomputed timelines and the ranking entry, because that is an append-and-trim workload at high volume with no joins.

```sql tab="PostgreSQL" group="feed-model" groupTitle="The follow graph and canonical posts versus precomputed timelines"
CREATE TABLE users (
  id         UUID PRIMARY KEY,
  handle     TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE follows (
  follower_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  followee_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id)
);

CREATE INDEX follows_followee_idx ON follows (followee_id);

CREATE TABLE posts (
  id         UUID PRIMARY KEY,
  author_id  UUID NOT NULL REFERENCES users (id),
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
) PARTITION BY RANGE (created_at);

CREATE INDEX posts_author_created_idx ON posts (author_id, created_at DESC);

-- Fan-out reads followers in pages; this index makes the scan ordered and
-- resumable instead of a full scan of the graph for a large account.
CREATE INDEX follows_followee_ordered_idx ON follows (followee_id, follower_id);

-- The celebrity list is small and read on almost every feed read.
CREATE TABLE celebrity_authors (
  author_id    UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  follower_count BIGINT NOT NULL,
  promoted_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

```ts tab="MongoDB" group="feed-model"
import { Schema, model } from "mongoose";

const TimelineEntrySchema = new Schema(
  {
    ownerId: { type: String, required: true, index: true },
    postId: { type: String, required: true },
    authorId: { type: String, required: true },
    score: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "timelines" }
);

TimelineEntrySchema.index({ ownerId: 1, createdAt: -1 });
TimelineEntrySchema.index({ ownerId: 1, postId: 1 }, { unique: true });

// Trimming reads these oldest entries; keep them cheap to find.
TimelineEntrySchema.index({ ownerId: 1, createdAt: 1 });

export const TimelineEntry = model("TimelineEntry", TimelineEntrySchema);
```

Each user's timeline is a bounded list of post ids and scores. The feed API hydrates the post bodies from the post store or a cache. The unique `(ownerId, postId)` index is what makes fan-out idempotent: a retried job upserts the same entry instead of duplicating the post in someone's feed.

PostgreSQL owns the relationship graph and the canonical post record. Post partitions keep recent data hot and old data cheap. `celebrity_authors` is a tiny table on purpose: the feed read path joins against it, so it must stay cacheable in memory on every feed service instance.

## Architecture

```mermaid title="Hybrid feed architecture"
flowchart TD
  Author[Author] --> PostAPI[Post service]
  PostAPI --> Posts[(PostgreSQL posts)]
  PostAPI --> Fanout[Fan-out worker]
  Fanout --> Timelines[(MongoDB timelines)]
  Fanout --> Queue[Fan-out queue]
  Reader[Reader] --> FeedAPI[Feed service]
  FeedAPI --> Timelines
  FeedAPI --> Posts
  FeedAPI --> Cache[(Redis feed cache)]
  Celebrity[Celebrity post] --> FeedAPI
```

The write path is a queue-fed worker fleet sized for the average case; the read path is a stateless service fleet sized for the peak. Celebrity posts bypass fan-out entirely and are pulled from the canonical post store at read time. That asymmetry is the whole design.

## Fan-out strategies

```mermaid title="Write fan-out versus read fan-out"
flowchart TD
  Post[New post] --> Followers{How many followers}
  Followers -->|normal| Write[Fan-out on write]
  Followers -->|celebrity| Read[Fan-out on read]
  Write --> Timeline[Append to follower timelines]
  Read --> Merge[Merge celebrity posts at read time]
```

- **Fan-out on write** — append the post id to each follower's timeline. Fast reads, expensive writes for large accounts.
- **Fan-out on read** — read the followee list, fetch recent posts, merge and rank. Cheap writes, expensive reads.
- **Hybrid** — write fan-out for normal accounts and read fan-out for celebrities. This is the common production answer.

Choosing the threshold is an empirical exercise, not a principle. Compare the cost of `followers × posts_per_second` writes against the cost of `feed_reads_per_second × celebrities_followed` extra reads, and pick the crossover. In practice the threshold sits somewhere between tens of thousands and a few hundred thousand followers, and it moves as the fleet changes. Publish it as configuration and revisit it with data.

```mermaid title="Publish then read with hybrid fan-out"
sequenceDiagram
  participant A as Author
  participant P as Post service
  participant Q as Fan-out queue
  participant W as Fan-out worker
  participant T as Timeline store
  participant R as Feed service
  A->>P: create post
  P->>P: store post in PostgreSQL
  P->>Q: enqueue fan-out job
  P-->>A: 201 with postId
  Q->>W: deliver job
  W->>T: upsert entry per follower batch
  R->>T: read owner timeline page
  R->>P: fetch celebrity posts and hydrate
  R-->>R: merge, rank, cache first page
```

## Ranking and pagination

Rank by recency, affinity, engagement, and media type. Use cursor pagination based on score and post id, not offsets. Cache the first page per user for a short TTL; invalidate or merge new posts at read time.

Practical rules for the ranking step:

- **Precompute what does not change per request.** Author affinity, historical engagement rate, and media type weights belong in a per-user materialized signal store refreshed periodically, not computed inside the feed request.
- **Keep the score monotonic within a page.** A cursor over `(score, postId)` only works if the score of an existing entry does not change between page fetches. If your ranker is time-dependent, snapshot the score into the timeline entry when it is written.
- **Bound the merge.** Fetch a fixed candidate window — say the newest 200 timeline entries plus the newest 20 posts from each followed celebrity — then rank and return 20. An unbounded merge is how a feed read becomes a fan-out query.
- **Make deletion a read-time filter.** A deleted post may still be referenced by millions of timeline entries; filter at hydration and let trimming clean up eventually.
- **Filter unfollows at read time.** After an unfollow, entries from that author may remain in the timeline; filter them during hydration rather than rewriting the whole timeline.

## Implementation

```ts tab="Express fan-out worker" group="feed-fanout" groupTitle="Write fan-out and read merge"
export async function fanOutPost(post: Post) {
  const followers = await getFollowerIds(post.authorId, { limit: 10_000 });
  if (followers.length >= 10_000) {
    await markCelebrityPost(post);
    return;
  }

  // Idempotent by construction: the unique index on ownerId and postId makes
  // a retried job an upsert, never a duplicate feed item.
  const operations = followers.map((ownerId) => ({
    updateOne: {
      filter: { ownerId, postId: post.id },
      update: { $setOnInsert: { authorId: post.authorId, createdAt: post.createdAt } },
      upsert: true,
    },
  }));

  for (const chunk of chunks(operations, 1000)) {
    await TimelineEntry.bulkWrite(chunk);
  }
}

// Paging the graph matters for large accounts: a single cursor over
// follows keeps memory flat and the job resumable after a deploy.
export async function fanOutInPages(post: Post, pageSize = 5_000) {
  let cursor: string | undefined;

  for (;;) {
    const page = await db.query(
      `SELECT follower_id FROM follows
        WHERE followee_id = $1 AND ($2::uuid IS NULL OR follower_id > $2)
        ORDER BY follower_id
        LIMIT $3`,
      [post.authorId, cursor ?? null, pageSize]
    );
    if (page.rowCount === 0) return;

    await TimelineEntry.bulkWrite(
      page.rows.map((row) => ({
        updateOne: {
          filter: { ownerId: row.follower_id, postId: post.id },
          update: {
            $setOnInsert: { authorId: post.authorId, createdAt: post.createdAt },
          },
          upsert: true,
        },
      }))
    );

    cursor = page.rows[page.rows.length - 1].follower_id;
  }
}
```

```ts tab="NestJS feed read" group="feed-fanout"
@Injectable()
export class FeedService {
  constructor(
    @Inject(TIMELINE) private readonly timeline: TimelineRepository,
    @Inject(POSTS) private readonly posts: Pool,
    @Inject(CELEBRITIES) private readonly celebrities: CelebrityCache,
    @Inject(FEED_CACHE) private readonly cache: Redis
  ) {}

  async page(viewerId: string, cursor?: string) {
    const page = decodeCursor(cursor);

    const [timelineEntries, celebrityPosts] = await Promise.all([
      this.timeline.page(viewerId, { limit: 200, after: page }),
      // A bounded pull: newest posts from each followed celebrity.
      this.postsForCelebrities(viewerId, 20),
    ]);

    const candidates = dedupeById([...timelineEntries, ...celebrityPosts]);
    const ranked = rank(candidates, { viewerId, now: Date.now() });
    const hydrated = await this.hydrate(ranked.slice(0, 20));

    // Unfollows and deletes leave stale entries behind. The post store
    // applies visibility, so deleted rows simply do not hydrate; the
    // follow filter is applied here instead of rewriting timelines.
    const visible = hydrated
      .filter((post) => post && !this.celebrities.isBlocked(viewerId, post.authorId))
      .filter((post) => this.celebrities.follows(viewerId, post.authorId));

    return {
      items: visible,
      nextCursor: encodeCursor(ranked[visible.length - 1]),
    };
  }

  private async hydrate(entries: RankedEntry[]) {
    const ids = entries.map((entry) => entry.postId);
    const cached = await this.cache.mget(ids.map((id) => `post:${id}:v3`));

    const missing = ids.filter((_, index) => !cached[index]);
    const rows = missing.length
      ? await this.posts.query(
          `SELECT id, author_id, body, created_at FROM posts WHERE id = ANY($1)`,
          [missing]
        )
      : { rows: [] };

    return mergeInOrder(entries, cached, rows.rows);
  }
}
```

```sql tab="Cursor page" group="feed-read" groupTitle="Stable pagination over posts and timelines"
-- Cursor pagination on (created_at, id). Never use OFFSET here: the feed
-- shifts under the reader and offsets skip or duplicate items.
SELECT id, author_id, body, created_at
  FROM posts
 WHERE author_id = $1
   AND (created_at, id) < ($2::timestamptz, $3::uuid)
 ORDER BY created_at DESC, id DESC
 LIMIT 20;

-- Recent posts from every followed celebrity, bounded per author so one
-- prolific account cannot crowd out the rest of the merge.
SELECT p.id, p.author_id, p.body, p.created_at
  FROM celebrity_authors c
  CROSS JOIN LATERAL (
    SELECT p.id, p.author_id, p.body, p.created_at
      FROM posts p
     WHERE p.author_id = c.author_id
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT 20
  ) AS p
 WHERE c.author_id = ANY($1::uuid[]);
```

```ts tab="First page cache" group="feed-read"
// The first page is the majority of read traffic. Cache it briefly, and
// treat a slightly stale first page as acceptable — feeds are not ledgers.
export async function readFirstPage(viewerId: string) {
  const key = `feed:first:v4:${viewerId}`;

  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached);

  const page = await buildFeedPage(viewerId, { limit: 20 });

  // Short TTL plus jitter: a celebrity post can be a few seconds late,
  // but 500M users must not all regenerate their first page at once.
  await redis.set(key, JSON.stringify(page), "EX", 20 + Math.floor(Math.random() * 10));
  return page;
}

export async function invalidateOnPublish(viewerIds: string[]) {
  // Targeted invalidation only for users with expensive personalization.
  await redis.del(...viewerIds.map((id) => `feed:first:v4:${id}`));
}
```

The two details that matter most are the unique index in the timeline and the cursor shape. The index turns every retry into an upsert; the cursor keeps pagination correct while the feed changes under the reader. Everything else is latency tuning.

> [!WARNING]
> Never invalidate a celebrity's post out of millions of feed caches by deleting keys. There is no key pattern you can `DEL` in time, and the stampede that follows will hit the timeline store harder than the original write. Use the pull-at-read merge for them, or bump a version segment in the cache key and let the old entries expire.

## Production notes

- **Backfill after an outage.** When the fan-out queue falls behind, replay from the post's `created_at` watermark rather than from the queue head, and cap the backfill rate so live posts still deliver on time.
- **Trim on write.** Keep the timeline bounded by trimming the oldest entries during the fan-out job or a periodic worker; an unbounded timeline silently grows until reads slow down.
- **Promote and demote celebrities deliberately.** When an account crosses the threshold, stop fanning out and start serving it from the pull path; existing timeline entries become duplicates that deduplication must absorb.
- **Shadow-deploy ranking changes.** Run the new ranker alongside the old one, compare the first page, and only then switch — a ranking change is a product change and it is invisible in latency metrics.
- **Warm caches after a deploy.** A cold feed cache on a new fleet means every request hits the timeline store; pre-warm the top users or accept a slower first minute.
- **Shard by viewer.** Timelines shard naturally by `ownerId`; the follow graph shards awkwardly because a celebrity's row range is hot. Keep the reverse index on its own shard set.
- **Make hydration tolerant.** A missing post is not an error: deleted, private, or blocked content must be dropped from the page without failing it.

## Bottlenecks

| Bottleneck | How you recognize it | Mitigation |
| --- | --- | --- |
| Celebrity fan-out | One job's write volume dwarfs the rest | Read fan-out for large accounts |
| Timeline storage | Per-user entry counts growing without bound | Cap length and archive old entries |
| Feed read latency | Hydration time dominating p99 | Redis cache for the first page |
| Ranking cost | CPU spread across the read fleet | Precompute signals and cache |
| Unfollow churn | Stale authors appearing after unfollow | Merge-filter at read time |
| Fan-out lag | Delivery lag rising for normal accounts | More workers, paged jobs, priority for live posts |
| Hot celebrity reads | Same author's posts fetched per request | Cache the author's recent posts once, share it |
| Graph shard hotspots | Uneven write distribution across shards | Shard by followee range and split large accounts |

The failure mode to watch for is **fan-out lag with healthy-looking infrastructure**. Each worker is fine, the queue is fine, latency is fine — but posts are landing in timelines 90 seconds late, and users see a stale feed for exactly the accounts they care about. Delivery lag, measured from post creation to fan-out completion, is the metric that catches it.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Fan-out on write | Fast reads | Expensive for celebrities |
| Fan-out on read | Cheap writes | Expensive reads |
| Hybrid | Balanced | More code paths |
| MongoDB timelines | Flexible and fast | Eventual consistency |
| Redis cache | Very low latency | Invalidation complexity |
| Capped timelines | Bounded storage and fast reads | Deep history needs a different query |
| Read-time unfollow filter | No timeline rewrite | Stale entries and extra filtering work |
| Precomputed ranking signals | Cheap reads | Signals lag behind behavior |
| Celebrity promotion threshold | One code path per class | Accounts change class and need migration |

## Common mistakes

- Pure write fan-out for accounts with tens of millions of followers.
- Using offsets for feed pagination.
- Hydrating every post per request without a cache.
- Forgetting unfollow and delete handling.
- Ranking with signals computed synchronously on each read.
- Fanning out inside the create-post request, so publish latency tracks follower count.
- Fanning out to inactive followers, paying full write cost for users who have not opened the app in a year.
- Rewriting an entire timeline on unfollow instead of filtering at read time.
- Storing the timeline as full post bodies, so an edit or delete requires millions of document updates.
- Forgetting that deduplication must survive a celebrity being promoted mid-flight.
- Treating the first-page cache as authoritative, so a deleted post stays visible for the TTL.

## Metrics to watch

- Fan-out: posts/s, timeline entries written per post, delivery lag p50/p99, queue depth, and retry rate.
- Celebrity path: pull-path share of feed reads, per-author recent-post cache hit ratio, and merge candidate counts.
- Read: feed p50/p95/p99, hydration time, timeline page size, and items returned versus requested.
- Cache: first-page hit ratio, invalidation rate, and stampede indicators after a deploy.
- Correctness: deleted posts served from cache, stale entries filtered per page, and duplicate items per page which should be zero.
- Storage: timeline entries per user distribution, trim rate, and total timeline bytes.
- Ranking: score distribution shifts after a deploy, and click-through by rank position.

## Key takeaways

- Fan-out choice is the central feed decision.
- Use a hybrid for celebrities and normal accounts.
- Store timelines as post-id lists and hydrate separately.
- Cache the first page and paginate by cursor.
- Make fan-out idempotent with a unique key, so retries and backfills are safe.
- Deletes and unfollows are read-time filters first, and cleanup jobs second.

## Next

Read [Design WhatsApp](/topics/design-whatsapp) for real-time messaging at global scale.
