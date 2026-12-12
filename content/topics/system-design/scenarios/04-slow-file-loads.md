---
title: Slow file loads
summary: Move media out of the application and the database, serve it from object storage and a CDN, and fix the format, dimensions, and cache headers that actually decide page weight.
difficulty: intermediate
topic: slow-file-loads
catalogTracks: [backend-system-design]
tags: [scenario, files, object-storage, cdn, caching, images, s3, nodejs]
objectives:
  - Explain why serving files from the app server or the database does not scale
  - Use object storage and signed URLs for uploads and downloads
  - Configure CDN caching and immutable asset names
  - Reduce image and video payloads with the right formats and dimensions
  - Recognize the cache headers that silently disable every CDN in front of them
---

## Overview

Threadline is a marketplace of photographs. Every listing carries six to ten seller photos, each with generated thumbnails, plus an optional printable spec sheet. By January 2026 the platform held 4.1 million media rows and served about 1.2 TB per day.

The storage design was the one you write on day two of a prototype and regret on day 400. Uploads arrived at `POST /v1/media`, where `multer` wrote the file to `/var/data/uploads` on the API node's EBS volume. The API then served those bytes itself with `res.sendFile`, proxied through Nginx. A 12 KB thumbnail of each photo was also stored as `bytea` in PostgreSQL "for fast previews". Every response carried `Cache-Control: no-store`, added by a security ticket that correctly wanted no caching of private documents and incorrectly applied it to all media.

Three things then failed in the same week.

The fleet had been one node since launch. It scaled to four nodes for a February drop, and 31 percent of media requests started returning 404 — the upload had landed on the node that received it, and the read went to a node that had never seen the file. A nightly `rsync` between nodes covered the gap, which meant a seller's photo was invisible for up to eleven hours and the sync job saturated the network every night at 02:00.

The API nodes spent more time moving image bytes than serving JSON. Peak egress hit 780 Mbps on a 1 Gbps interface, and API p99 rose in lockstep with photo traffic. Time to first byte for a 2.4 MB unprocessed JPEG on a mobile connection was 4.8 seconds, because nothing was resized, nothing was converted, and nothing was cached.

The `bytea` column pushed the database to 41 GB and took the nightly backup from 25 minutes to 6 hours. Restoring a staging copy became a two-day operation nobody attempted.

This lesson is the migration that moved all of it: uploads straight to object storage, bytes through a CDN, metadata in the database, and one image pipeline instead of a thousand `sendFile` calls.

## What object storage and a CDN solve — and what they do not solve

| Object storage and a CDN solve | Why it matters in production |
| --- | --- |
| Durable, effectively unbounded binary storage | No disk to fill, no volume to resize, no per-node copy |
| Direct upload from the client | The API never touches the bytes and cannot be the bottleneck |
| Serving from an edge near the user | Bytes travel a short last mile instead of crossing an ocean |
| Range requests and large files | Video and PDFs stream without buffering in the application |
| Immutable, content-addressed keys | Infinite cache lifetime with no invalidation problem |
| Cheap egress relative to compute | Storage and bandwidth scale on a different curve than the API |
| Signed access without a proxy | Private media is authorized with a signature, not a byte relay |
| Independent scaling | A traffic spike hits the CDN, not the database connection pool |

| They do not solve by themselves | What to reach for instead |
| --- | --- |
| Wrong image dimensions | A resize pipeline at upload, and `srcset` at render time |
| The wrong format | AVIF or WebP with a JPEG fallback, negotiated or pre-generated |
| Authorization per object | Short-lived signed URLs or signed cookies issued by the API |
| Cache headers that disable caching | An explicit per-behavior header policy, reviewed once |
| Orphaned and abandoned uploads | Lifecycle rules and a scheduled reconciliation job |
| Upload validation and malware | A post-upload scan before the object is marked ready |
| Metadata queries | The database; object storage cannot index your listing attributes |
| Consistency immediately after upload | A read-after-write path or a short poll before showing the asset |
| Deletion across caches | Versioned URLs plus a purge, or a generation prefix |

> [!INFO]
> A `302` to the CDN is a round trip, not a cache. Redirecting through the API costs one extra RTT before the browser even starts downloading bytes. Issue URLs at page-render time and let the HTML reference the CDN host directly; keep the redirect only as a compatibility path for old clients and for downloads that need short-lived authorization.

## Symptom

Thumbnails, avatars, PDFs, or videos load slowly and the application server shows high network egress. Database storage grows quickly, and requests to file endpoints compete with API traffic.

The tell that separates a *transport* problem from a *storage* problem:

| Signal | Points at | Check |
| --- | --- | --- |
| TTFB under 100 ms, download slow | Bytes or format | Object size, compression, image dimensions |
| 404 after scaling the fleet | Local disk | Is the file on the node that answered? |
| CDN hit ratio near zero | Cache headers or cache key | `Cache-Control`, `Vary`, query strings |
| Origin egress equal to total egress | No CDN, or a cache bypass | Which host serves the bytes |
| P99 correlates with image traffic | Shared NIC and event loop | Interface throughput, `sendFile` share of CPU |
| Database size growing with media | Blobs in the database | `bytea`, `BLOB`, or base64 columns |

## How it works

The target architecture separates three concerns that the prototype fused together: bytes, metadata, and authorization.

- **Bytes** live in object storage, written by the client and read from the CDN.
- **Metadata** lives in the database: the object key, owner, content type, size, dimensions, checksum, and status.
- **Authorization** is a short-lived signature computed by the API from a secret it never gives out.

An upload starts with the API. It authenticates the seller, decides the object key, inserts a `pending` metadata row, and returns a presigned URL that permits exactly one write to exactly that key for a few minutes. The client uploads directly to storage. A storage event then queues a job that validates the file, extracts dimensions, generates AVIF and WebP variants, and flips the row to `ready`. A page render signs the read URLs for private media or emits plain CDN URLs for public media.

```mermaid title="File delivery path"
flowchart LR
  User[User] --> CDN[CDN edge]
  CDN -->|miss| Origin[Object storage]
  App[Application] -->|signed URL| User
  App --> DB[(Metadata only)]
```

```mermaid title="Upload to storage and serve from the edge"
sequenceDiagram
  participant S as Seller browser
  participant API as API
  participant DB as PostgreSQL
  participant S3 as Object storage
  participant W as Variant worker
  participant CDN as CDN edge
  S->>API: POST /v1/media with metadata
  API->>DB: INSERT pending row with object key
  API-->>S: Presigned PUT URL valid 5 minutes
  S->>S3: PUT bytes directly
  S3-->>W: Object created event
  W->>W: Validate, resize, encode AVIF and WebP
  W->>S3: Write variants under immutable keys
  W->>DB: UPDATE row to ready
  S->>CDN: GET media URL
  CDN->>S3: Fetch on miss and cache for a year
  CDN-->>S: Bytes with immutable cache headers
```

The other half of the problem is not storage at all; it is what those bytes cost on a mobile connection. A 2.4 MB JPEG and a 96 KB AVIF of the same 1200×1200 photo look identical on a phone and differ by 25× in transfer time. That difference, not the origin, is what the seller experiences.

## Diagnose first

Check whether the file request hits the application, the database, or the CDN. If the CDN hit rate is low, cache headers or URLs are wrong. If files are stored in the database, move them out.

Then measure the byte path itself: response size, compression, and dimensions. A cache with a 99 percent hit ratio still feels slow if every hit delivers 2.4 MB.

## Evidence to collect

- Time to first byte and total download time, split by hit and miss.
- CDN hit ratio and origin egress.
- File sizes, formats, and pixel dimensions per variant.
- Cache headers on the response, and any `Vary` header.
- Database storage consumed by blobs, and backup duration.
- Node-level network throughput versus the interface ceiling.
- The distribution of upload sizes and content types actually received.

## Fix

Upload directly to object storage with a signed URL, then store the key and metadata in the database.

```ts title="express/uploads.ts"
export async function createUpload(userId: string, input: UploadInput) {
  const key = `users/${userId}/${crypto.randomUUID()}-${input.fileName}`;
  const url = await storage.presignPut(key, {
    expiresIn: 300,
    contentType: input.contentType,
  });
  await db.query(
    `INSERT INTO files (key, owner_id, content_type, size_bytes, status)
     VALUES ($1, $2, $3, $4, 'pending')`,
    [key, userId, input.contentType, input.size]
  );
  return { uploadUrl: url, key };
}
```

The two frameworks differ only in where the signing lives. The tabs below are the same endpoint in Express and NestJS, using the AWS SDK v3 presigner against an S3-compatible bucket.

```ts tab="Express" group="slowfiles-upload" groupTitle="Presigned upload endpoints"
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";

const s3 = new S3Client({ region: process.env.AWS_REGION });
const BUCKET = process.env.MEDIA_BUCKET!;

const ALLOWED = new Set(["image/jpeg", "image/png", "image/avif", "application/pdf"]);

router.post("/v1/media", requireSeller, async (req, res, next) => {
  try {
    const { contentType, size, fileName } = req.body as UploadInput;

    // Validate before signing: a presigned PUT cannot enforce a size limit,
    // so the first line of defence is refusing to sign an absurd request.
    if (!ALLOWED.has(contentType)) return res.status(415).json({ error: "unsupported" });
    if (size > 25 * 1024 * 1024) return res.status(413).json({ error: "too large" });

    // Server-generated tenant path plus a random name. Never trust the
    // client filename for the key: it is user input that reaches a filesystem.
    const key = `media/${req.user.id}/${randomUUID()}`;

    const uploadUrl = await getSignedUrl(
      s3,
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        ContentType: contentType,
        // Ties the signature to one exact content type.
        Metadata: { owner: req.user.id },
      }),
      { expiresIn: 300 }
    );

    await db.query(
      `INSERT INTO media (key, owner_id, content_type, size_bytes, status)
       VALUES ($1, $2, $3, $4, 'pending')`,
      [key, req.user.id, contentType, size]
    );

    res.status(201).json({ uploadUrl, key, expiresIn: 300 });
  } catch (error) {
    next(error);
  }
});
```

```ts tab="NestJS" group="slowfiles-upload"
import { Injectable, UnsupportedMediaTypeException } from "@nestjs/common";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { randomUUID } from "node:crypto";

@Injectable()
export class MediaService {
  private readonly s3 = new S3Client({ region: process.env.AWS_REGION });

  constructor(
    @InjectRepository(Media) private readonly media: Repository<Media>
  ) {}

  async createUpload(sellerId: string, input: UploadInput) {
    if (!ALLOWED.has(input.contentType)) {
      throw new UnsupportedMediaTypeException("unsupported content type");
    }

    const key = `media/${sellerId}/${randomUUID()}`;

    const uploadUrl = await getSignedUrl(
      this.s3,
      new PutObjectCommand({
        Bucket: process.env.MEDIA_BUCKET,
        Key: key,
        ContentType: input.contentType,
        Metadata: { owner: sellerId },
      }),
      { expiresIn: 300 }
    );

    await this.media.insert({
      key,
      ownerId: sellerId,
      contentType: input.contentType,
      sizeBytes: input.size,
      status: "pending",
    });

    return { uploadUrl, key, expiresIn: 300 };
  }
}
```

Serve through a CDN with long-lived caching for fingerprinted assets:

```http title="CDN response"
HTTP/1.1 200 OK
Cache-Control: public, max-age=31536000, immutable
Content-Type: image/avif
```

The serving path is where the prototype lost most of its time. The tabs below are the wrong way, the right way for public media, and the pattern for private media that must still be authorized.

```ts tab="Bad: proxy the bytes" group="slowfiles-serve" groupTitle="Three ways to serve one file"
// The prototype. Every byte crosses the API process, the Node socket
// buffer, and the shared network interface. It also breaks the moment the
// fleet has more than one node, because the file is on one node's disk.
router.get("/files/:key", async (req, res, next) => {
  try {
    await pipeline(
      fs.createReadStream(`/var/data/uploads/${req.params.key}`),
      res
    );
  } catch (error) {
    next(error);
  }
});
```

```ts tab="Fixed: redirect to CDN" group="slowfiles-serve"
router.get("/files/:key", async (req, res) => {
  const url = await storage.presignGet(req.params.key, { expiresIn: 60 });
  res.redirect(302, url);
});

// Better for new pages: do not route through the API at all. Sign once at
// render time and emit the CDN URL directly in the HTML.
router.get("/v1/listings/:id", async (req, res, next) => {
  try {
    const listing = await listings.get(req.params.id);
    const media = await media.forListing(listing.id);
    res.json({
      ...listing,
      media: media.map((asset) => ({
        src: asset.publicUrl,          // https CDN host, immutable key
        srcset: asset.variants,        // 320w, 640w, 1280w
        width: asset.width,
        height: asset.height,
      })),
    });
  } catch (error) {
    next(error);
  }
});
```

```ts tab="Private: X-Accel-Redirect" group="slowfiles-serve"
// For downloads that must never be public, authorize in Node and let Nginx
// stream from disk with sendfile. The client only ever talks to the edge.
router.get("/v1/downloads/:key", async (req, res, next) => {
  try {
    const asset = await media.requireOwnedBy(req.params.key, req.user.id);
    res.setHeader("X-Accel-Redirect", `/protected/${asset.key}`);
    res.setHeader("Content-Disposition", `attachment; filename="${asset.fileName}"`);
    res.status(200).end();
  } catch (error) {
    next(error);
  }
});
```

For public media, redirect to the CDN URL instead of proxying bytes through the API.

## Format and sizing

- Serve AVIF or WebP with fallbacks.
- Resize images at upload or on demand, not on every request.
- Use `srcset` for responsive images.
- Range requests and HLS for video.
- Compress text assets with Brotli.

The numbers from the Threadline migration, per listing page with eight photos:

| Change | Before | After |
| --- | --- | --- |
| Bytes per listing page | 2.4 MB per photo | 96 KB AVIF at 640w |
| TTFB p95 on a mobile connection | 4.8 s | 180 ms from the edge |
| Image requests served by the API | 100 percent | 0 percent |
| Variants per upload | 1 original | 1 original plus 3 sizes and 2 formats |
| Database size | 41 GB, mostly `bytea` | 210 MB of metadata |
| Nightly backup | 6 hours | 25 minutes |

Generate variants at upload with a queue worker rather than on request. On-demand resizing is flexible, but it turns a cache miss into CPU on a hot path, and a CDN miss storm into a resize storm.

> [!WARNING]
> A presigned `PUT` cannot enforce a maximum body size. The client can upload a 5 GB object to a URL signed for a 2 MB photo, and you pay for the storage and the failed scan. If upload size must be bounded, use a presigned `POST` policy with a `content-length-range` condition, or set the bucket policy and a lifecycle rule as a backstop. Signing only the content type and the key is not validation — always re-check the object's real size and type after the upload completes.

## Production notes

- **Immutable keys are the whole trick.** A key that never changes content can be cached for a year with `immutable`. Put the content hash or a UUID in the key and never overwrite it in place.
- **Never apply `no-store` to media.** That one header disabled every cache in the chain, including the browser's. Use `public, max-age=31536000, immutable` for fingerprinted public assets and `private, max-age=60` for authorized ones.
- **Watch `Vary`.** `Vary: Accept` on the image endpoint fragments the cache, and a stray `Vary: Cookie` makes the CDN effectively useless.
- **Two CDN behaviors, not one.** Long TTL for `/media/*`, no caching for the API. Do not let one policy govern both.
- **Authorize, then stream.** Private media needs a short-lived signed URL or `X-Accel-Redirect`; the API should decide, and something else should move the bytes.
- **Scan before publishing.** Mark the row `pending`, validate type and size, run malware scanning, then flip to `ready`. A `ready` asset is one that browsers and bots can reach.
- **Lifecycle rules for orphans.** Pending rows older than 24 hours should be deleted along with their objects, or the bucket grows forever with abandoned uploads.
- **Checksum and dedupe.** Storing a SHA-256 per object lets you reject duplicate uploads and verify integrity after a transfer.

## Bottlenecks

- **Shared network interface.** The tell is API p99 tracking media traffic and interface counters near the link speed, with low CPU.
- **Event loop occupied by streaming.** `sendFile` and `pipeline` still schedule I/O in the Node process; the tell is event-loop delay rising with concurrent downloads.
- **Local disk on one node.** The tell is 404s that appear precisely when the fleet grows past one instance.
- **Database blobs.** The tell is backup duration and `pg_dump` size growing with media rows rather than business data.
- **CDN hit ratio collapse.** The tell is origin egress equal to total egress; look at headers and query-string variation first.
- **Resize on the request path.** The tell is CPU spikes that follow cache misses, and a queue of identical resize jobs.
- **Cache key explosion.** Signed URLs with per-request expiry make every URL unique, so nothing is ever a hit. Strip volatile parameters at the edge, or sign the cookie instead of the URL.

## Prevention

- Set a maximum upload size and validate content type.
- Virus-scan uploads before marking them ready.
- Use immutable, content-addressed keys.
- Monitor CDN hit ratio and origin egress.
- Add lifecycle rules to delete orphaned files.
- Keep an image budget per page and assert it in CI against a real photograph.
- Never store binaries in the primary database; keep a metadata row and a key.
- Test the fleet with more than one node before the drop, not during it.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Object storage | Cheap, durable, scalable | Signed URLs and eventual consistency |
| CDN | Low latency at scale | Invalidation cost and configuration surface |
| App proxy | Simple access control | Bandwidth bottleneck and one-node disk |
| On-demand resize | Flexible variants | CPU cost per request and cache variance |
| Pre-generated variants | Predictable cost and latency | Storage multiplied by variant count |
| Long cache TTL | Best hit rate | Hard to change assets without a new key |
| Short signed URLs | Strong access control | Cache fragmentation if the signature is in the URL |
| `X-Accel-Redirect` | Nginx streams, Node only authorizes | Ties downloads to the edge node's disk |

## Common mistakes

- Writing uploads to the application node's local disk and then adding nodes.
- Storing images as `bytea` or base64 in the database and calling it simple.
- Serving media through the API because "it already has the auth check".
- Applying one cache header policy to API responses and media alike.
- Letting a security ticket set `no-store` globally so no CDN can ever cache anything.
- Putting an expiry timestamp in every URL so each request is a unique cache key.
- Signing a presigned `PUT` and assuming the size limit is enforced.
- Trusting the client-supplied filename in the object key.
- Resizing images on every request because it was easier than a worker.
- Marking an asset `ready` immediately after upload, before validation.
- Never adding a lifecycle rule, so abandoned uploads accumulate forever.
- Shipping 2.4 MB originals to a phone because nobody looked at the bytes.

## Metrics to watch

- CDN hit ratio by path prefix, and origin egress versus total egress.
- TTFB p50 and p95 split by hit and miss.
- Bytes per page and per image, at p50 and p95.
- API network throughput versus the interface ceiling.
- Event-loop delay on nodes that still proxy bytes.
- Object storage growth, pending uploads older than an hour, and orphan count.
- Variant generation queue depth and p99 processing time.
- Database size and backup duration, which catch a returning blob column early.

## Key takeaways

- Never stream large files through the application by default.
- Keep binary data in object storage and metadata in the database.
- Use signed URLs and a CDN, and issue the URL at render time rather than redirecting.
- Optimize format, dimensions, and cache headers; the format change is often bigger than the architecture change.
- Immutable keys turn cache invalidation into a non-problem.
- Presigned `PUT` bounds time, not size; validate after the upload.
- Local disk is the reason a fleet cannot scale past one node.

## Next

Read [Growing traffic](/topics/growing-traffic) for the next scaling step, and [Caching](/topics/caching) for the header policy that decides whether any of this is cached at all.
