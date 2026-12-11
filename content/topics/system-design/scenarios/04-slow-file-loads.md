---
title: Slow file loads
summary: Move media out of the application and database, serve it from object storage and a CDN, and optimize format and cache headers.
difficulty: intermediate
topic: slow-file-loads
catalogTracks: [backend-system-design]
tags: [scenario, files, object-storage, cdn, caching, images]
objectives:
  - Explain why serving files from the app server does not scale
  - Use object storage and signed URLs for uploads and downloads
  - Configure CDN caching and immutable asset names
  - Reduce image and video payloads with the right formats
---

## Overview

File loads are slow when large bytes flow through the application server or database. The fix is to separate binary storage from metadata: upload to object storage, serve through a CDN, and keep only keys and metadata in the database.

## Symptom

Thumbnails, avatars, PDFs, or videos load slowly and the application server shows high network egress. Database storage grows quickly, and requests to file endpoints compete with API traffic.

## Diagnose first

```mermaid title="File delivery path"
flowchart LR
  User[User] --> CDN[CDN edge]
  CDN -->|miss| Origin[Object storage]
  App[Application] -->|signed URL| User
  App --> DB[(Metadata only)]
```

Check whether the file request hits the application, the database, or the CDN. If the CDN hit rate is low, cache headers or URLs are wrong. If files are stored in the database, move them out.

## Evidence to collect

- Time to first byte and total download time.
- CDN hit ratio and origin egress.
- File sizes and formats.
- Cache headers on the response.
- Database storage consumed by blobs.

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

Serve through a CDN with long-lived caching for fingerprinted assets:

```http title="CDN response"
HTTP/1.1 200 OK
Cache-Control: public, max-age=31536000, immutable
Content-Type: image/avif
```

```ts title="express/files.ts"
router.get("/files/:key", async (req, res) => {
  const url = await storage.presignGet(req.params.key, { expiresIn: 60 });
  res.redirect(302, url);
});
```

For public media, redirect to the CDN URL instead of proxying bytes through the API.

## Format and sizing

- Serve AVIF or WebP with fallbacks.
- Resize images at upload or on demand, not on every request.
- Use `srcset` for responsive images.
- Range requests and HLS for video.
- Compress text assets with Brotli.

## Prevention

- Set a maximum upload size and validate content type.
- Virus-scan uploads before marking them ready.
- Use immutable, content-addressed keys.
- Monitor CDN hit ratio and origin egress.
- Add lifecycle rules to delete orphaned files.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Object storage | Cheap, durable, scalable | Signed URLs and eventual consistency |
| CDN | Low latency at scale | Invalidation cost |
| App proxy | Simple access control | Bandwidth bottleneck |
| On-demand resize | Flexible variants | CPU cost per request |
| Long cache TTL | Best hit rate | Hard to change assets |

## Key takeaways

- Never stream large files through the application by default.
- Keep binary data in object storage and metadata in the database.
- Use signed URLs and a CDN.
- Optimize format, dimensions, and cache headers.

## Next

Read [Growing traffic](/topics/growing-traffic) for the next scaling step.
