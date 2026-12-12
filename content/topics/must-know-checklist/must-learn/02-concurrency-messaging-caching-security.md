---
title: Concurrency, messaging, caching, and security
summary: Multithreading and worker threads, streaming and messaging, cache strategy, idempotency, and the SSL, JWT, and OAuth basics behind secure APIs.
difficulty: advanced
catalogTracks: [must-know-checklist, backend-system-design]
tags: [concurrency, workers, messaging, caching, idempotency, security, jwt, oauth]
objectives:
  - Choose between concurrency and parallelism in Node.js
  - Use queues and streaming for backpressure
  - Design a cache and an idempotent write path
  - Explain TLS, JWT, and OAuth without hand-waving
---

## Overview

These four topics show up together in production reviews: how work runs concurrently, how services communicate, how reads stay fast, and how requests are authenticated. The interview signal is in the failure modes.

## Concurrency and parallelism

JavaScript runs on one thread. Node.js handles many concurrent I/O operations by delegating to libuv, but CPU work blocks the event loop.

- **I/O concurrency** — many requests in flight, callbacks scheduled by the event loop.
- **Worker threads** — real parallelism for CPU work inside one process.
- **Cluster / multiple processes** — use all CPU cores and isolate crashes.
- **Child processes** — run separate programs or isolate memory.

```ts title="workers/image.worker.ts"
import { parentPort, workerData } from "node:worker_threads";

const resized = await resizeImage(workerData.file);
parentPort?.postMessage(resized);
```

```ts title="workers/resize.ts"
import { Worker } from "node:worker_threads";

export function resizeInWorker(file: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./image.worker.ts", import.meta.url), {
      workerData: { file },
    });
    worker.once("message", resolve);
    worker.once("error", reject);
  });
}
```

Never share mutable JavaScript objects across workers; pass structured data or use `SharedArrayBuffer` deliberately.

## Streaming and messaging

Streaming processes data in chunks so memory stays bounded. Messaging decouples producers and consumers. Use a queue for work distribution and an event bus for fan-out.

- **Backpressure** — pause the producer when the consumer is slow.
- **At-least-once delivery** — duplicates are possible; handlers must be idempotent.
- **Ordering** — only guaranteed within a partition; design for out-of-order events.
- **Dead-letter queue** — capture poison messages for inspection.

```mermaid title="Producer, queue, consumer"
flowchart LR
  Producer --> Queue[[Queue]]
  Queue --> Consumer1["Consumer 1"]
  Queue --> Consumer2["Consumer 2"]
  Consumer1 -->|failure| DLQ[[Dead-letter queue]]
  Consumer2 -->|ack| Done["Processed"]
```

## Caching

Cache the expensive, tolerate staleness, and bound the size. Choose a strategy:

| Strategy | Behavior | Use |
| --- | --- | --- |
| Cache-aside | Read cache, load on miss | General reads |
| Write-through | Write cache and DB together | Strong freshness |
| Write-behind | Write cache, flush later | High write volume, risk |
| TTL | Expire after time | Bounded staleness |

Always decide invalidation and stampede protection. A hot key expiring can send thousands of requests to the database.

## Idempotency and security

Idempotency keys make retries safe. TLS protects data in transit. JWT is a signed token; OAuth is an authorization framework.

```ts title="security/auth.ts"
import jwt from "jsonwebtoken";

export function signAccessToken(userId: string) {
  return jwt.sign({ sub: userId }, process.env.JWT_SECRET!, {
    expiresIn: "15m",
    issuer: "api.example.com",
    audience: "web",
  });
}

export function verifyAccessToken(token: string) {
  return jwt.verify(token, process.env.JWT_SECRET!, {
    issuer: "api.example.com",
    audience: "web",
  });
}
```

- Verify signature, expiry, issuer, and audience.
- Do not put secrets or long-lived permissions in the payload.
- Prefer OAuth 2.0 authorization code flow with PKCE for user login.
- Store refresh tokens in `HttpOnly`, `Secure`, `SameSite` cookies.
- Enforce authorization on the server for every resource.

```ts title="security/idempotency.ts"
export async function writeOnce(key: string, work: () => Promise<unknown>) {
  const inserted = await db.query(
    "INSERT INTO idempotency_keys (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key",
    [key]
  );
  if (!inserted.rowCount) return { duplicate: true };
  return { duplicate: false, result: await work() };
}
```

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Worker threads | Real CPU parallelism | Data copying and lifecycle |
| Cluster | Uses all cores | Shared-state coordination |
| Queue | Decoupling and retries | Duplicate delivery |
| Streaming | Bounded memory | More complex error handling |
| Cache-aside | Simple and fast | Stale data and stampede |
| JWT | Stateless verification | Revocation and rotation |

## Common mistakes

- Doing CPU work on the event loop and calling it "async."
- Assuming a queue delivers exactly once.
- Using a cache without an invalidation or size policy.
- Trusting the `alg` header in a JWT without pinning algorithms.
- Keeping long-lived access tokens in `localStorage`.

## Key takeaways

- Concurrency is not parallelism; move CPU work off the event loop.
- Queues and streams need backpressure, idempotency, and dead-letter handling.
- A cache is a policy decision, not just a fast map.
- TLS, JWT validation, OAuth PKCE, and server-side authorization are a package.

## Next

Read [JavaScript language fundamentals](/topics/javascript-language-fundamentals) to sharpen the runtime knowledge behind these patterns.
