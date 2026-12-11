---
title: Design an Instagram or Twitter feed
summary: Follow graphs, fan-out on write versus read, timeline storage, ranking, caching, and PostgreSQL plus MongoDB models for a large social feed.
difficulty: advanced
topic: design-an-instagram-or-twitter-feed
catalogTracks: [backend-system-design]
tags: [system-design, hld, feed, fan-out, social, timeline, postgresql, mongodb]
objectives:
  - Compare fan-out on write and fan-out on read
  - Handle celebrity accounts without exploding writes
  - Model posts, follows, and timelines
  - Keep feed reads fast with caching and pagination
---

## Overview

A social feed shows posts from accounts a user follows, ranked and paginated. The core design decision is **fan-out**: when a post is created, do you write it into every follower's timeline (write fan-out), or do you merge followed authors at read time (read fan-out)? Most large systems use a hybrid.

## Requirements

- Publish posts with text, media, and timestamps.
- Follow and unfollow users.
- Read a ranked, paginated home feed.
- Support likes, comments, and view counts.
- Deliver new posts within seconds for normal accounts.
- Handle celebrity accounts with millions of followers.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Users | 500M | Shard the graph |
| Posts | 100M/day | Write-heavy fan-out |
| Feed reads | 10B/day | Cache and precomputed timelines |
| Average followers | 200 | Write fan-out is feasible |
| Celebrity followers | 50M+ | Read fan-out or hybrid |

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

## Data model

### PostgreSQL

```sql title="postgres/feed.sql"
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
```

PostgreSQL owns the relationship graph and the canonical post record. Post partitions keep recent data hot and old data cheap.

### MongoDB

```ts title="mongo/timeline.model.ts"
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

export const TimelineEntry = model("TimelineEntry", TimelineEntrySchema);
```

Each user's timeline is a bounded list of post ids and scores. The feed API hydrates the post bodies from the post store or a cache.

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

## Ranking and pagination

Rank by recency, affinity, engagement, and media type. Use cursor pagination based on score and post id, not offsets. Cache the first page per user for a short TTL; invalidate or merge new posts at read time.

```ts title="feed/fanout.ts"
export async function fanOutPost(post: Post) {
  const followers = await getFollowerIds(post.authorId, { limit: 10_000 });
  if (followers.length >= 10_000) {
    await markCelebrityPost(post);
    return;
  }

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
```

## Bottlenecks and trade-offs

| Bottleneck | Mitigation |
| --- | --- |
| Celebrity fan-out | Read fan-out for large accounts |
| Timeline storage | Cap length and archive old entries |
| Feed read latency | Redis cache for first page |
| Ranking cost | Precompute signals and cache |
| Unfollow churn | Merge-filter at read time |

| Decision | Strength | Cost |
| --- | --- | --- |
| Fan-out on write | Fast reads | Expensive for celebrities |
| Fan-out on read | Cheap writes | Expensive reads |
| Hybrid | Balanced | More code paths |
| MongoDB timelines | Flexible and fast | Eventual consistency |
| Redis cache | Very low latency | Invalidation complexity |

## Common mistakes

- Pure write fan-out for accounts with tens of millions of followers.
- Using offsets for feed pagination.
- Hydrating every post per request without a cache.
- Forgetting unfollow and delete handling.
- Ranking with signals computed synchronously on each read.

## Key takeaways

- Fan-out choice is the central feed decision.
- Use a hybrid for celebrities and normal accounts.
- Store timelines as post-id lists and hydrate separately.
- Cache the first page and paginate by cursor.

## Next

Read [Design WhatsApp](/topics/design-whatsapp) for real-time messaging at global scale.
