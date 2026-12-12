---
title: Design YouTube
summary: A 4K upload from a phone on a train, a transcoding fleet that must turn 500 hours per minute into playable ladders, object storage versus metadata, CDN delivery with manifests and segments, batched view counters, and the metrics that separate a cold-start problem from a bandwidth problem.
difficulty: advanced
topic: design-youtube
catalogTracks: [backend-system-design]
tags: [system-design, hld, youtube, video, transcoding, cdn, postgresql, mongodb, hls, object-storage]
objectives:
  - Separate binary storage from metadata and explain why each store exists
  - Design a resumable upload and an asynchronous, retryable transcode pipeline
  - Serve video through a CDN with manifests, segments, and the right cache policy
  - Model videos, renditions, and comments without hot rows
  - Diagnose transcode cost, cold-start, and view-counter bottlenecks
---

## Overview

YouTube is a write-once, read-many system. Uploads are large and relatively rare; views are enormous. The design splits into an upload pipeline, a transcoding pipeline, metadata storage, and CDN delivery.

Concretely: a creator uploads a 4K, 12-minute video from a phone on a train. The connection drops twice, and the upload must resume from the last acknowledged part rather than restart. Globally the platform is ingesting something like 500 hours of video per minute — around 720,000 hours a day — and every hour must be transcoded into a ladder of renditions before it is playable. Then one of those uploads goes viral: 20 million viewers in ten minutes, all requesting the same 4-second segments from the same ten cities.

Nothing in that story is a database problem, and that is the lesson. The bytes belong in object storage, the readiness state belongs in a relational table, the flexible per-video documents belong in a document store, and the delivery belongs on the CDN. Systems that get this wrong put video bytes in a database, transcode inside the request, or serve media from the API — and each mistake produces a distinct, recognizable outage.

> [!INFO]
> "Playable" is a pipeline state, not a file property. A video is playable only when at least one rendition set is complete, its manifests are published, and the CDN can fetch every segment it references. Watch the gap between upload complete and first playable second; that is the number creators actually complain about.

## What this design does — and what it does not do

| This design does | Why it belongs here |
| --- | --- |
| Accept resumable multipart uploads directly to object storage | A 10 GB upload over a flaky mobile network must not pass through the API |
| Queue and retry transcoding per rendition | Jobs take minutes; workers crash; spot capacity disappears |
| Publish a complete rendition set before enabling playback | Half a ladder produces a video that stalls on fast connections |
| Keep ownership, status, and counts in PostgreSQL | These are authoritative, relational, and small |
| Keep flexible per-video documents in MongoDB | Chapters, captions, and tags vary by video and change often |
| Serve manifests and segments from the CDN | egress from the origin is the cost and the bottleneck |
| Batch view counting away from the read path | One hot row per viral video will destroy the primary |

| This design does not do by itself | Where it belongs |
| --- | --- |
| Recommendation, ranking, and watch-next | A separate ML and feature service |
| Search over transcripts and titles | A search index, not the primary metadata table |
| Copyright scanning and content moderation | The trust and safety pipeline, plus fingerprinting |
| Live streaming and real-time chat | A separate low-latency pipeline with different segment rules |
| DRM key management and licensing | A DRM service; the media pipeline only packages the content |
| Global egress cost control | CDN contracts, tiered caching, and per-title encoding policy |
| Player UI and adaptive bitrate heuristics | The client player, guided by manifest hints |

> [!WARNING]
> Never let a viewer fetch segments from the object storage origin. The moment a video is popular, origin egress and request rate both explode, the bucket throttles, and every player in the world stalls at once. Keep the bucket private, sign short-lived CDN URLs, and verify that a cache miss storm cannot reach the origin unbounded.

## Requirements

- Upload video files and resumable chunks.
- Transcode into multiple resolutions and formats.
- Stream adaptively based on network conditions.
- Store metadata, thumbnails, captions, and comments.
- Search and recommend videos.
- Track views and engagement.
- Publish a video only when it is actually playable.
- Survive worker crashes, spot interruptions, and duplicate jobs.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Uploads | 500 hours/minute | Heavy transcoding fleet |
| Views | Billions/day | CDN-first delivery |
| Video size | 100 MB–10 GB | Object storage, not a database |
| Metadata | Billions of rows | Partitioning and caching |
| p99 start time | < 2 s | CDN and manifest optimization |

Where those numbers lead:

- **Ingest bandwidth is modest; storage and CPU are not.** 500 hours per minute at roughly 1.5 GB per source hour is on the order of 750 GB per minute, about 12 GB/s. Object storage absorbs that. The same bytes copied through the API tier would need a fleet just to move them.
- **Transcoding multiplies the bytes.** A ladder from 240p to 2160p typically produces several times the source size across renditions. This is why transcode is the dominant compute cost and why priorities, spot workers, and per-title encoding exist.
- **Views dwarf uploads by orders of magnitude.** A few billion views a day at ~50 MB average is hundreds of petabytes per day of egress. No origin can serve that; only a CDN with high hit ratios can.
- **View counting must never be one row per view.** Two billion increments a day on a single hot row is a serialization point. Batch in memory, flush periodically, and accept a few seconds of lag.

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

| Response | Meaning | Client behavior |
| --- | --- | --- |
| `201` with `uploadUrl` | Upload session created, video row in `uploading` | Start or resume multipart upload |
| `200` on `complete` | Parts verified, transcode enqueued | Poll playback, do not re-upload |
| `409` on `complete` | Parts missing or already completed | Call `ListParts` and send the missing ones |
| `404` on `playback` | Not published yet | Keep polling with backoff; show processing state |
| `403` on a presigned URL | Signature or expiry problem | Request a fresh session, never a hard-coded URL |

The `uploadUrl` in the create response is a presigned URL for the multipart upload. The client uploads parts directly to storage and only reports completion back to the API. This single decision removes the media bytes from the application tier entirely.

## Data model

PostgreSQL holds the small, authoritative, relational facts. MongoDB holds the wide, variable, per-video documents and the comment stream.

```sql tab="PostgreSQL" group="youtube-model" groupTitle="Metadata that must be transactional versus documents that must be flexible"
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

-- One job row per rendition attempt: the queue is in the database too, so a
-- worker crash leaves an auditable record instead of a lost message.
CREATE TABLE transcode_jobs (
  id          BIGSERIAL PRIMARY KEY,
  video_id    UUID NOT NULL REFERENCES videos (id) ON DELETE CASCADE,
  rendition   TEXT NOT NULL,
  attempt     INTEGER NOT NULL DEFAULT 0,
  state       TEXT NOT NULL DEFAULT 'queued'
                CHECK (state IN ('queued', 'running', 'done', 'failed')),
  started_at  TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  UNIQUE (video_id, rendition)
);

CREATE INDEX transcode_jobs_queue_idx ON transcode_jobs (state, id);
```

```ts tab="MongoDB" group="youtube-model"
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

MongoDB handles flexible video documents, captions, and comment threads. Object storage holds the actual media. Keep the document keyed by `videoId` so hydration is one lookup by the id you already have, and never let a comment write block a video publish.

PostgreSQL owns ownership, status, and counts. View counts should be incremented asynchronously to avoid hot-row contention. The unique `(video_id, rendition)` on `transcode_jobs` is what makes a duplicate enqueue harmless: the second insert conflicts instead of starting a second expensive encode.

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

Three planes, deliberately separated: the control plane (create video, complete upload, publish), the data plane (bytes into storage and out through the CDN), and the compute plane (transcode workers). They scale for different reasons — control plane by request rate, data plane by egress, compute plane by encode hours — and coupling them is what makes capacity planning impossible.

## How it works

### Resumable upload

The client asks the API for a session. The API writes the video row, creates a multipart upload in object storage, and returns a presigned URL for each part. The client uploads parts in parallel, retries individual parts, and finally reports completion with the part list. The API verifies the parts, marks the video `processing`, and enqueues one job per rendition.

Why multipart and why presigned: parts make the upload resumable and parallel, and presigned URLs keep credentials out of the client while keeping bytes off the API. A dropped connection costs one part, not ten gigabytes.

### Transcode pipeline

```mermaid title="Transcode job lifecycle"
flowchart LR
  Queued[queued] --> Running[running]
  Running -->|encode succeeds| Done[rendition done]
  Running -->|worker dies| Queued
  Running -->|attempts exhausted| Failed[failed and alerted]
  Done -->|all renditions done| Ready[status ready]
  Failed -->|operator retries| Queued
  Ready -->|publish manifests| Playable[playback enabled]
```

A worker claims a job, downloads the source, runs the encoder, uploads the rendition segments and playlist, writes the manifest key, and marks the job done. The whole step must be idempotent: writing the same segment key twice is fine, and the job row is the coordination point, not the message.

Three rules keep the pipeline honest:

- **Publish only complete ladders.** `status = 'ready'` requires every rendition in the ladder to be done, or the first player to ask for 1080p stalls.
- **Retry with backoff, and cap attempts.** A corrupt source will fail forever; the job must end in `failed` with an alert rather than consuming the fleet.
- **Make encoding a function of the source, not the request.** The same `(video, rendition)` may be attempted many times and must converge to one output set.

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

How the pieces fit: the master manifest lists one variant playlist per rendition, each playlist lists short segments, and the player picks a variant from the measured throughput and buffer state. Segment duration is a direct trade-off — 2-second segments switch quality faster and add request overhead; 6-second segments are cheaper and coarser. Most systems land at 4 seconds.

Cache policy is not uniform. Segments are immutable, so they get a long TTL and `immutable`; manifests must be short-lived because a partial ladder gets re-published; thumbnails are small and hot, so cache them at the edge with a medium TTL. Anything that smells like a per-user URL must never be shared in the cache.

## Implementation

The upload tier is a small control-plane API, while the workers are a separate deployable with a completely different resource profile.

```ts tab="Express upload" group="youtube-upload" groupTitle="Upload session and completion in both frameworks"
export async function createUploadSession(input: CreateVideoInput) {
  const videoId = crypto.randomUUID();
  const key = `sources/${videoId}/${input.fileName}`;

  // One multipart upload per video. Part size is chosen so a 10 GB file is
  // a few thousand parts at most, well under the storage part limit.
  const multipart = await storage.createMultipartUpload({
    Bucket: process.env.MEDIA_BUCKET!,
    Key: key,
    ContentType: input.contentType,
  });

  await db.query(
    `INSERT INTO videos (id, channel_id, title, status)
     VALUES ($1, $2, $3, 'uploading')`,
    [videoId, input.channelId, input.title]
  );

  return {
    videoId,
    uploadId: multipart.UploadId,
    parts: await presignParts(multipart.UploadId, key, 64 * 1024 * 1024),
    expiresInSec: 3600,
  };
}

app.post("/api/v1/videos/:videoId/complete", async (request, response) => {
  // Verify, then enqueue. Never mark ready here: transcoding has not run.
  const parts = await storage.listParts({
    Bucket: process.env.MEDIA_BUCKET!,
    Key: sourceKey(request.params.videoId),
    UploadId: request.body.uploadId,
  });

  if (parts.Parts.length !== request.body.parts) {
    return response.status(409).json({ error: "missing_parts" });
  }

  await storage.completeMultipartUpload({
    Bucket: process.env.MEDIA_BUCKET!,
    Key: sourceKey(request.params.videoId),
    UploadId: request.body.uploadId,
    MultipartUpload: { Parts: parts.Parts },
  });

  await db.query(`UPDATE videos SET status = 'processing' WHERE id = $1`, [
    request.params.videoId,
  ]);
  await enqueueRenditions(request.params.videoId);

  response.status(200).json({ status: "processing" });
});
```

```ts tab="NestJS playback" group="youtube-upload"
@Controller("api/v1/videos")
export class VideosController {
  constructor(private readonly videos: VideosService) {}

  @Get(":videoId/playback")
  async playback(@Param("videoId") videoId: string) {
    const video = await this.videos.findPlayable(videoId);

    // 404 while processing is correct: the client should keep polling
    // instead of holding a URL that resolves to a half-published ladder.
    if (!video) throw new NotFoundException("not_playable");

    return {
      manifestUrl: this.cdn.sign(`hls/${videoId}/master.m3u8`, 300),
      durationSeconds: video.durationSec,
    };
  }
}

@Injectable()
export class VideosService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async findPlayable(videoId: string) {
    const { rows } = await this.db.query(
      `SELECT v.id, v.duration_sec, count(r.id) AS rendition_count
         FROM videos v
         JOIN renditions r ON r.video_id = v.id AND r.status = 'done'
        WHERE v.id = $1 AND v.status = 'ready'
        GROUP BY v.id`,
      [videoId]
    );
    return rows[0] ?? null;
  }
}
```

```ts tab="Transcode worker" group="youtube-worker" groupTitle="Worker and counter flush"
// One job, one rendition, idempotent output keys. Safe to retry forever.
export async function runTranscodeJob(job: TranscodeJob) {
  const claimed = await db.query(
    `UPDATE transcode_jobs
        SET state = 'running', attempt = attempt + 1, started_at = now()
      WHERE id = $1 AND state IN ('queued', 'running')
      RETURNING attempt`,
    [job.id]
  );
  if (claimed.rowCount === 0) return; // someone else owns it

  try {
    const source = await storage.getObject(sourceKey(job.videoId));
    const output = await ffmpeg(source, {
      // The ladder is data, not code: adding 1440p is a config change.
      height: job.height,
      bitrateKbps: job.bitrateKbps,
      segmentSeconds: 4,
      hls: true,
    });

    for (const segment of output.segments) {
      await storage.putObject(
        `hls/${job.videoId}/${job.rendition}/${segment.name}`,
        segment.body,
        { contentType: "video/mp2t", cacheControl: "public, max-age=31536000, immutable" }
      );
    }
    await storage.putObject(
      `hls/${job.videoId}/${job.rendition}/index.m3u8`,
      output.playlist,
      { contentType: "application/vnd.apple.mpegurl", cacheControl: "public, max-age=60" }
    );

    await db.query(
      `UPDATE transcode_jobs SET state = 'done', finished_at = now() WHERE id = $1`,
      [job.id]
    );
    await maybePublish(job.videoId);
  } catch (error) {
    // Leave the job queued for another attempt until attempts run out;
    // the queue visibility timeout does not need to know about encoding.
    const permanent = claimed.rows[0].attempt >= 3;
    await db.query(
      `UPDATE transcode_jobs SET state = $2 WHERE id = $1`,
      [job.id, permanent ? "failed" : "queued"]
    );
    if (permanent) alert("transcode_failed", { jobId: job.id });
    else throw error;
  }
}
```

```ts tab="View counter flush" group="youtube-worker"
// Increment in a per-shard hash, then flush deltas to PostgreSQL. The viral
// video's row is updated once per interval, not once per view.
const FLUSH = `
  local key = KEYS[1]
  local pending = key .. ':flushing'
  if redis.call('EXISTS', pending) == 1 then return 0 end
  redis.call('RENAME', key, pending)
  return 1
`;

export async function flushViewCounts(db: Pool, redis: Redis) {
  for (const shard of ["v:0", "v:1", "v:2", "v:3"]) {
    const swapped = await redis.eval(FLUSH, 1, `views:${shard}`);
    if (swapped !== 1) continue;

    const counts = await redis.hgetall(`views:${shard}:flushing`);
    for (const chunk of chunks(Object.entries(counts), 500)) {
      // One statement, many videos: no per-video round trip.
      await db.query(
        `UPDATE videos AS v
            SET view_count = v.view_count + c.delta
           FROM unnest($1::uuid[], $2::bigint[]) AS c(id, delta)
          WHERE v.id = c.id`,
        [chunk.map(([id]) => id), chunk.map(([, delta]) => Number(delta))]
      );
    }

    await redis.del(`views:${shard}:flushing`);
  }
}
```

The counter flush is the pattern worth memorizing: `RENAME` is atomic, so the swap creates a private copy of the pending counts while new views continue accumulating in the live key. No view is lost, no read blocks, and the hot row is touched once per flush interval instead of once per view.

> [!INFO]
> Encode ladders are data. Storing resolution and bitrate in a table or config rather than hard-coding them in the worker is what lets you add 1440p, change segment duration, or run a cheaper ladder for short videos without redeploying the fleet.

## Production notes

- **Pin the manifest before publishing.** A video should flip to `ready` in one transaction that also writes the master manifest key. Players must never see a manifest that references a missing playlist.
- **Run workers on spot where possible, with graceful drains.** An interrupted encode should release the job within the visibility timeout, not after it.
- **Prioritize by creator and size.** A 30-second clip from a large channel should not queue behind a 3-hour stream VOD; separate queues per priority class keep the tail short.
- **Budget storage lifecycle.** Delete failed uploads after a day, move cold renditions to cheaper storage tiers, and keep the source long enough to re-encode when the ladder changes.
- **Protect the origin with a request-collapse layer.** When a video goes viral in a new region, a cache miss storm hits the origin; origin shielding and request coalescing turn 20M segment requests into a handful per edge.
- **Rotate signing keys and keep URLs short-lived.** Leaked CDN tokens are the usual cause of unexplained egress bills.
- **Expect per-region skew.** Egress in one region can be 100x another at the same minute; a global average hides the incident.

## Bottlenecks

| Bottleneck | How you recognize it | Mitigation |
| --- | --- | --- |
| Transcode cost | Queue depth growing, encode hours above budget | Spot workers, priority queues, chunked jobs |
| Upload failures | Abandoned `uploading` rows, part retries | Resumable multipart uploads |
| View count contention | Row lock waits on `videos` | Async counters, sharded flush |
| Popular video spikes | Origin egress and 5xx during a spike | CDN, origin shield, request coalescing |
| Comment hot rows | Slow inserts for one video | Shard by video and paginate by time |
| Metadata table growth | Growing index size and slower channel pages | Partition by created_at, archive old rows |
| Manifest publish races | Players fetching missing segments | Publish `ready` atomically with the manifest |
| Cold-start latency | High time-to-first-frame on new videos | Prefetch the first segments, warm the edge |

Two of these are worth naming in an interview even if you solve neither in detail. Transcode cost is the only bottleneck that scales with uploads rather than views, so it is the one that can be capped by policy. Cold-start latency is the only read bottleneck that the CDN cannot fix by itself, because the edge has never seen the segment.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Object storage | Cheap and durable | Eventual consistency and signed URLs |
| Async transcoding | Absorbs long jobs | More states to track |
| CDN | Scales views | Cache invalidation and egress cost |
| MongoDB documents | Flexible metadata | Weaker relational guarantees |
| PostgreSQL metadata | Strong ownership and status | Partitioning at scale |
| Long segment duration | Fewer requests, cheaper | Slower quality switching |
| Short segment duration | Fast adaptation | More requests, more overhead |
| Full ladder for every video | Every device gets its best quality | Encode cost per upload |
| Per-title encoding | Smaller files, better quality | More compute and a decision step |
| Batched view counts | No hot row | Counts lag by the flush interval |

## Common mistakes

- Storing video bytes in a relational database.
- Transcoding synchronously during upload.
- Serving media from the API server instead of a CDN.
- Incrementing view counts on one hot row per request.
- Forgetting to clean up failed uploads and renditions.
- Marking a video `ready` before every rendition in the ladder is finished.
- Giving segments a short cache TTL, so the CDN revalidates immutable bytes forever.
- Putting a user-specific token in a shared cache key, or a shared URL in a private cache.
- Retrying a corrupt source forever, so one bad file occupies workers indefinitely.
- Enqueuing transcode jobs without a uniqueness constraint, so a double `complete` call encodes twice.
- Publishing a manifest that references segments which have not been uploaded yet.

## Metrics to watch

- Upload: part retry rate, abandoned sessions, bytes in per minute, time from `complete` to `processing`.
- Pipeline: queue depth by priority, encode hours per minute, jobs older than the p99 duration, failed jobs and attempts.
- Publish: time from upload complete to `ready`, and the count of videos stuck in `processing`.
- Delivery: CDN hit ratio, origin egress, time to first frame p50/p95, rebuffer ratio, and 4xx on segment requests.
- Player outcomes: startup failures by rendition, bitrate distribution, and abandoned sessions in the first ten seconds.
- Counters: flush lag, pending counter size, and rows updated per flush.
- Storage: rendition bytes per uploaded hour and cold-tier migration volume.

## Key takeaways

- Binaries go to object storage; metadata goes to databases.
- Transcoding is an asynchronous, retryable pipeline.
- The CDN is the read path for media.
- Counters and comments need their own scaling strategy.
- Publish atomically: a video is playable only when its whole ladder is present.
- Resumable uploads and idempotent jobs are what let a flaky client and a spot fleet coexist.

## Next

Read [Design an Instagram or Twitter feed](/topics/design-an-instagram-or-twitter-feed) for another read-heavy fan-out system.
