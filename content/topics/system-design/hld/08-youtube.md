---
title: Design YouTube
summary: Upload and transcoding pipelines, object storage, CDN delivery, metadata, recommendations, and PostgreSQL plus MongoDB models for video at scale.
difficulty: advanced
topic: design-youtube
catalogTracks: [backend-system-design]
tags: [system-design, hld, youtube, video, transcoding, cdn, postgresql, mongodb]
objectives:
  - Separate binary storage from metadata
  - Design an asynchronous transcoding pipeline
  - Serve video through a CDN with the right caching strategy
  - Model videos, renditions, and comments
---

## Overview

YouTube is a write-once, read-many system. Uploads are large and relatively rare; views are enormous. The design splits into an upload pipeline, a transcoding pipeline, metadata storage, and CDN delivery.

## Requirements

- Upload video files and resumable chunks.
- Transcode into multiple resolutions and formats.
- Stream adaptively based on network conditions.
- Store metadata, thumbnails, captions, and comments.
- Search and recommend videos.
- Track views and engagement.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Uploads | 500 hours/minute | Heavy transcoding fleet |
| Views | Billions/day | CDN-first delivery |
| Video size | 100 MB–10 GB | Object storage, not a database |
| Metadata | Billions of rows | Partitioning and caching |
| p99 start time | < 2 s | CDN and manifest optimization |

## API design

```http title="Video API"
POST /api/v1/videos
{ "title": "Event loop explained", "fileName": "loop.mp4" }
201 Created
{ "videoId": "v_123", "uploadUrl": "https://storage.example/upload/..." }

POST /api/v1/videos/v_123/complete
{ "parts": 12 }

GET /api/v1/videos/v_123/playback
200 OK
{ "manifestUrl": "https://cdn.example/v_123/master.m3u8", "durationSeconds": 842 }
```

## Data model

### PostgreSQL

```sql title="postgres/videos.sql"
CREATE TABLE videos (
  id            UUID PRIMARY KEY,
  channel_id    UUID NOT NULL,
  title         TEXT NOT NULL,
  description   TEXT,
  status        TEXT NOT NULL DEFAULT 'uploading'
                  CHECK (status IN ('uploading', 'processing', 'ready', 'failed')),
  duration_sec  INTEGER,
  view_count    BIGINT NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE renditions (
  id          BIGSERIAL PRIMARY KEY,
  video_id    UUID NOT NULL REFERENCES videos (id) ON DELETE CASCADE,
  resolution  TEXT NOT NULL,
  bitrate_kbps INTEGER NOT NULL,
  manifest_key TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending'
);

CREATE INDEX videos_channel_created_idx ON videos (channel_id, created_at DESC);
CREATE INDEX videos_ready_idx ON videos (created_at DESC) WHERE status = 'ready';
```

PostgreSQL owns ownership, status, and counts. View counts should be incremented asynchronously to avoid hot-row contention.

### MongoDB

```ts title="mongo/video-document.model.ts"
import { Schema, model } from "mongoose";

const VideoDocumentSchema = new Schema(
  {
    videoId: { type: String, required: true, unique: true },
    title: String,
    description: String,
    tags: [String],
    chapters: [{ startSec: Number, title: String }],
    captions: [{ language: String, url: String }],
    thumbnailUrl: String,
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: "video_documents" }
);

VideoDocumentSchema.index({ title: "text", description: "text", tags: "text" });

const CommentSchema = new Schema(
  {
    videoId: { type: String, required: true, index: true },
    userId: String,
    body: String,
    parentId: String,
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "comments" }
);
CommentSchema.index({ videoId: 1, createdAt: -1 });

export const VideoDocument = model("VideoDocument", VideoDocumentSchema);
export const Comment = model("Comment", CommentSchema);
```

MongoDB handles flexible video documents, captions, and comment threads. Object storage holds the actual media.

## Architecture

```mermaid title="YouTube upload and delivery"
flowchart TD
  Creator[Creator] --> Upload[Upload service]
  Upload --> Object[(Object storage)]
  Upload --> Meta[(PostgreSQL metadata)]
  Upload --> Queue[Transcode queue]
  Queue --> Workers[Transcode workers]
  Workers --> Object
  Workers --> Meta
  Viewer[Viewer] --> CDN[CDN]
  CDN --> Object
  Viewer --> API[Video API]
  API --> Meta
  API --> Docs[(MongoDB documents and comments)]
```

## Upload and transcode flow

```mermaid title="Upload to playable video"
sequenceDiagram
  participant C as Creator
  participant U as Upload service
  participant S as Object storage
  participant Q as Queue
  participant T as Transcoder
  participant M as PostgreSQL
  C->>U: create video
  U->>M: insert status uploading
  U-->>C: signed upload URL
  C->>S: upload chunks
  C->>U: complete upload
  U->>Q: enqueue transcode
  Q->>T: process
  T->>S: write renditions
  T->>M: status ready
  C->>U: playback request
  U-->>C: CDN manifest URL
```

## Delivery

- Use HLS or DASH with multiple bitrates.
- Serve manifests and segments from a CDN.
- Keep the origin protected; viewers should not hit object storage directly.
- Prefetch the first few segments and cache thumbnails aggressively.
- Adaptive bitrate depends on segment duration and player heuristics.

## Bottlenecks and trade-offs

| Bottleneck | Mitigation |
| --- | --- |
| Transcode cost | Spot workers, priority queues, chunked jobs |
| Upload failures | Resumable multipart uploads |
| View count contention | Async counters and aggregation |
| Popular video spikes | CDN and edge caching |
| Comment hot rows | Shard by video and paginate by time |

| Decision | Strength | Cost |
| --- | --- | --- |
| Object storage | Cheap and durable | Eventual consistency and signed URLs |
| Async transcoding | Absorbs long jobs | More states to track |
| CDN | Scales views | Cache invalidation |
| MongoDB documents | Flexible metadata | Weaker relational guarantees |
| PostgreSQL metadata | Strong ownership and status | Partitioning at scale |

## Common mistakes

- Storing video bytes in a relational database.
- Transcoding synchronously during upload.
- Serving media from the API server instead of a CDN.
- Incrementing view counts on one hot row per request.
- Forgetting to clean up failed uploads and renditions.

## Key takeaways

- Binaries go to object storage; metadata goes to databases.
- Transcoding is an asynchronous, retryable pipeline.
- The CDN is the read path for media.
- Counters and comments need their own scaling strategy.

## Next

Read [Design an Instagram or Twitter feed](/topics/design-an-instagram-or-twitter-feed) for another read-heavy fan-out system.
