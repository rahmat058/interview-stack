---
title: Concurrency, messaging, caching, and security
summary: Multithreading and worker threads, streaming and messaging, cache strategy, idempotency, and the SSL, JWT, and OAuth basics behind secure APIs — with the incident that connects them, the code that fixes each failure, and the signals that catch a regression.
difficulty: advanced
catalogTracks: [must-know-checklist, backend-system-design]
tags: [concurrency, workers, messaging, caching, idempotency, security, jwt, oauth, event-loop, backpressure, tls]
objectives:
  - Choose between concurrency and parallelism in Node.js
  - Use queues and streaming for backpressure
  - Design a cache and an idempotent write path
  - Explain TLS, JWT, and OAuth without hand-waving
  - Recognize the saturation signal behind each of these four areas
---

## Overview

These four topics show up together in production reviews: how work runs concurrently, how services communicate, how reads stay fast, and how requests are authenticated. The interview signal is in the failure modes.

The scenario is the shop.example.com flash sale of 2026-11-27, 09:00 UTC. Four independent failures landed in the same 11 minute window, and each one belongs to a different section of this lesson:

- **Concurrency.** A synchronous image resize ran on the request thread. The event loop was blocked in 1.8 second chunks, p99 went from 240 ms to 8.4 seconds, and requests timed out at the load balancer before the application even saw them.
- **Messaging.** The payment provider's webhook was retried during a provider incident, the consumer had no idempotency record, and 412 charges were captured twice. Refunds and manual reconciliation took two days.
- **Caching.** The product cache was invalidated by a deploy at 08:58. At 09:00, 3,000 requests per second arrived for the same 40 popular keys, all missed, and PostgreSQL hit 100 percent CPU with 340 pooled connections waiting.
- **Security.** The access token had a 7 day expiry and no revocation path, so a compromised support account stayed valid after the account was disabled. Separately, a service accepted a token whose header claimed `alg: none`, because the verifier did not pin algorithms.

Peak traffic was 12,000 requests per second across four Node processes. Every one of those incidents has a known, boring fix: offload CPU work, make the write idempotent, protect the cache, and validate the token properly.

## What this toolkit solves — and what it does not solve

| It solves | Mechanism |
| --- | --- |
| Many concurrent I/O operations on few threads | Non-blocking sockets plus the libuv event loop |
| CPU-bound work without blocking requests | `worker_threads`, or a separate worker deployment |
| Using every core in one machine | `cluster` or multiple container replicas |
| Producers outrunning consumers | A queue with retries, concurrency, and a dead-letter path |
| Unbounded memory on large payloads | Streams with `pipeline` and backpressure |
| Read latency and database load | Cache-aside with TTL, single-flight, and negative caching |
| Safe retries | Idempotency keys with a unique constraint |
| Confidentiality and identity in transit | TLS, signed tokens, and server-side authorization |

| It does not solve | What does |
| --- | --- |
| A slow query | Indexes and query plans, not more concurrency |
| Duplicate delivery from a queue | Only your handler can make a side effect idempotent |
| Cache correctness after a write | Invalidation ordering, key versioning, or a shorter TTL |
| A blocked event loop caused by one huge payload | Payload size limits at the edge and streaming |
| Revoking a token you already issued | Short lifetimes plus a server-side revocation check |
| Authorization mistakes | Server-side checks per resource, not client-side hiding |
| Exactly-once side effects at a third party | An idempotency header the provider honours, or your own dedupe table |
| Multi-process shared state | Redis or the database; process memory is per worker |

> [!INFO]
> libuv's thread pool defaults to **4 threads**, and file system calls, `dns.lookup`, `zlib`, and most `crypto` operations queue behind it. Raising it with `UV_THREADPOOL_SIZE` helps I/O-heavy crypto work, but it does not help CPU-bound JavaScript: that work runs on the main thread no matter how large the pool is. Two different bottlenecks, two different fixes.

## How it works

```mermaid title="Where work actually runs"
flowchart TD
  Req[Incoming request] --> Loop[Event loop main thread]
  Loop -->|network I/O| Pool[libuv thread pool]
  Loop -->|fs crypto zlib| Pool
  Loop -->|pure CPU work| Block[Blocks every other request]
  Block --> Worker[worker_threads pool]
  Block --> Proc[Separate worker process]
  Pool --> Done[Callback resumes on the loop]
  Worker --> Done
  Proc --> Done
```

The event loop runs in phases: timers, pending callbacks, poll, check, close. Between every phase it drains the microtask queue — `process.nextTick` first, then promise callbacks. A promise chain is not a yield; a thousand chained `await`s still hold the loop during a single CPU-heavy synchronous block.

Concurrency in Node means overlapping wait. Parallelism means simultaneous execution on more than one core, and it requires another thread or another process. `worker_threads` gives parallel JavaScript inside one process with structured cloning and optional `SharedArrayBuffer`. `cluster` gives share-nothing processes that each accept connections. Neither shares memory by default, and that is a feature until you cache something in process memory.

```mermaid title="Producer, queue, consumer"
flowchart LR
  Producer --> Queue[[Queue]]
  Queue --> Consumer1["Consumer 1"]
  Queue --> Consumer2["Consumer 2"]
  Consumer1 -->|failure| DLQ[[Dead-letter queue]]
  Consumer2 -->|ack| Done["Processed"]
```

A queue decouples arrival rate from processing rate, which is exactly why it hides overload until the backlog is visible. Two numbers decide health: throughput (jobs completed per second) and lag (age of the oldest waiting job). Depth alone is misleading if the arrival rate is bursty.

Streams solve the memory version of the same problem. `readable.pipe(writable)` applies backpressure by pausing the source when `write()` returns false; `stream.pipeline()` propagates errors and cleans up. Reading a 900 MB export into a `Buffer` to `JSON.parse` it is the same mistake as reading an unbounded table — it just fails later.

## Concurrency and parallelism

JavaScript runs on one thread. Node.js handles many concurrent I/O operations by delegating to libuv, but CPU work blocks the event loop.

- **I/O concurrency** — many requests in flight, callbacks scheduled by the event loop.
- **Worker threads** — real parallelism for CPU work inside one process.
- **Cluster / multiple processes** — use all CPU cores and isolate crashes.
- **Child processes** — run separate programs or isolate memory.

```ts tab="Naive inline" group="concurrency-offload" groupTitle="Move CPU work off the event loop"
// Every resize blocks the loop for ~1.8s. Ten uploads in a row means 18 seconds
// in which no other request on this process is served.
app.post("/avatar", async (req, res) => {
  const resized = await resizeImage(req.body); // pure CPU, synchronous internals
  res.writeHead(200, { "content-type": "image/jpeg" }).end(resized);
});
```

```ts title="workers/image.worker.ts" tab="image.worker.ts" group="concurrency-offload"
import { parentPort, workerData } from "node:worker_threads";

const resized = await resizeImage(workerData.file);
parentPort?.postMessage(resized);
```

```ts title="workers/resize.ts" tab="resize.ts" group="concurrency-offload"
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

```ts tab="Bounded pool" group="concurrency-offload"
import { cpus } from "node:os";

// One worker per request is a fork bomb under load. The pool caps parallelism
// at the number of usable cores and queues the rest. WorkerPool is a small
// helper that owns the workers and resolves each run call by message id.
const pool = new WorkerPool(
  new URL("./image.worker.ts", import.meta.url),
  { size: Math.max(1, cpus().length - 1) }
);

app.post("/avatar", async (req, res) => {
  if (req.body.length > 5 * 1024 * 1024) return res.status(413).end();
  const resized = await pool.run(req.body);
  res.set("cache-control", "public, max-age=31536000, immutable");
  res.writeHead(200, { "content-type": "image/jpeg" }).end(resized);
});
```

Never share mutable JavaScript objects across workers; pass structured data or use `SharedArrayBuffer` deliberately. Every message is copied by structured clone, so a 20 MB buffer costs 20 MB per hop — use a transfer list or move the work to a separate process that reads from object storage instead.

`cluster` and a worker pool solve different problems. `cluster` scales the whole HTTP server across cores and isolates crashes; the workers share no state, so sessions, rate-limit counters, and caches must live in Redis or the database. A worker pool keeps one HTTP server and offloads specific functions.

> [!WARNING]
> Scaling out with `cluster` while keeping sessions in a process-local `Map` makes users log out at random: each worker has its own map, and the load balancer sends the next request to a different worker. Node's cluster module does not give you sticky sessions, and adding sticky routing only hides the problem until a worker restarts. Move session state to Redis, or send a signed stateless token with a revocation check, before you add the second worker.

## Streaming and messaging

Streaming processes data in chunks so memory stays bounded. Messaging decouples producers and consumers. Use a queue for work distribution and an event bus for fan-out.

- **Backpressure** — pause the producer when the consumer is slow.
- **At-least-once delivery** — duplicates are possible; handlers must be idempotent.
- **Ordering** — only guaranteed within a partition; design for out-of-order events.
- **Dead-letter queue** — capture poison messages for inspection.

```ts tab="Producer" group="messaging-delivery" groupTitle="An at-least-once path with a dead letter"
import IORedis from "ioredis";
import { Queue } from "bullmq";

// An explicit ioredis instance lets producer and worker share connection policy
// and keeps the queue independent of a library-specific URL shortcut.
const connection = new IORedis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: null,
});

export const paymentsQueue = new Queue("payments", { connection });

// The deterministic jobId is the first line of defence: the webhook handler can
// retry as often as it likes and Redis still holds exactly one job for this charge.
export async function enqueueCapture(chargeId: string, payload: CapturePayload) {
  await paymentsQueue.add("capture", payload, {
    jobId: `capture:${chargeId}`,
    attempts: 5,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: 1_000,
    removeOnFail: 10_000,
  });
}
```

```ts tab="Idempotent handler" group="messaging-delivery"
import type { Job } from "bullmq";

export async function captureCharge(job: Job<CapturePayload>) {
  const { chargeId, amountMinor } = job.data;

  await db.transaction(async (tx) => {
    // The unique constraint is the real guarantee. A check-then-insert has a
    // race that only shows up on the day two workers pick up the same retry.
    const inserted = await tx.query(
      `INSERT INTO charge_attempts (charge_id, amount_minor, status)
       VALUES ($1, $2, 'in_progress')
       ON CONFLICT (charge_id) DO NOTHING
       RETURNING id`,
      [chargeId, amountMinor]
    );

    if (!inserted.rowCount) {
      // Already attempted. Let the provider's idempotency key decide whether the
      // money moved, and never capture twice from here.
      return;
    }

    await provider.capture({ chargeId, amountMinor, idempotencyKey: chargeId });
    await tx.query(
      `UPDATE charge_attempts SET status = 'captured' WHERE charge_id = $1`,
      [chargeId]
    );
  });
}
```

```ts tab="Retry and dead letter" group="messaging-delivery"
import { Worker } from "bullmq";
import IORedis from "ioredis";

const connection = new IORedis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: null,
});

const worker = new Worker("payments", captureCharge, {
  connection,
  concurrency: 8,
  // A job that takes longer than the lock duration gets another worker on it.
  lockDuration: 60_000,
});

worker.on("failed", (job, error) => {
  // Attempts are exhausted here. Alert, keep the payload, and give it an owner.
  logger.error({ jobId: job?.id, error: String(error) }, "capture failed permanently");
  metrics.increment("payments.capture.failed");
});

worker.on("error", (error) => {
  // Connection-level errors are not job failures; they must be visible too.
  logger.error({ error: String(error) }, "payments worker error");
});
```

```ts tab="Stream with backpressure" group="messaging-delivery"
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

// pipeline applies backpressure and destroys both streams on error, so a 900 MB
// export never materialises in memory.
await pipeline(
  createReadStream("/var/exports/orders.csv"),
  createGzip(),
  createWriteStream("/var/exports/orders.csv.gz")
);
```

`prefetch`, `concurrency`, and `lockDuration` are the backpressure controls for a queue. Concurrency that exceeds what the downstream provider can absorb turns a queue into a retry amplifier: eight workers hitting a rate-limited API produce eight times the 429s and burn the retry budget faster.

## Caching

Cache the expensive, tolerate staleness, and bound the size. Choose a strategy:

| Strategy | Behavior | Use |
| --- | --- | --- |
| Cache-aside | Read cache, load on miss | General reads |
| Write-through | Write cache and DB together | Strong freshness |
| Write-behind | Write cache, flush later | High write volume, risk |
| TTL | Expire after time | Bounded staleness |

Always decide invalidation and stampede protection. A hot key expiring can send thousands of requests to the database.

```ts tab="Cache-aside" group="caching-patterns" groupTitle="Cache-aside and the stampede that follows it"
import Redis from "ioredis";

const redis = new Redis(process.env.REDIS_URL!);

export async function getProduct(id: string) {
  const key = `shop:product:${id}:v4`;
  const cached = await redis.get(key);
  if (cached) return cached === "null" ? null : JSON.parse(cached);

  const { rows } = await db.query(
    `SELECT id, title, price_minor, stock FROM products WHERE id = $1`,
    [id]
  );

  if (!rows[0]) {
    // Negative cache: a crawler walking random ids should not reach the database.
    await redis.set(key, "null", "EX", 30);
    return null;
  }

  // Jitter the TTL so 40 popular keys do not expire in the same second.
  const ttl = 300 + Math.floor(Math.random() * 60);
  await redis.set(key, JSON.stringify(rows[0]), "EX", ttl);
  return rows[0];
}
```

```ts tab="Single-flight" group="caching-patterns"
// One loader per key per process, plus a short Redis lock across processes.
const inflight = new Map<string, Promise<unknown>>();

export async function getProductCoalesced(id: string) {
  const key = `shop:product:${id}:v4`;
  const cached = await redis.get(key);
  if (cached) return cached === "null" ? null : JSON.parse(cached);

  const existing = inflight.get(key);
  if (existing) return existing;

  const load = (async () => {
    const lockKey = `lock:load:${id}`;
    const token = crypto.randomUUID();
    const acquired = await redis.set(lockKey, token, "PX", 5_000, "NX");

    if (!acquired) {
      // Someone else is loading. Wait briefly, then read the cache again instead
      // of duplicating the query.
      await new Promise((resolve) => setTimeout(resolve, 40));
      const retried = await redis.get(key);
      return retried ? JSON.parse(retried) : null;
    }

    try {
      const { rows } = await db.query(
        `SELECT id, title, price_minor, stock FROM products WHERE id = $1`,
        [id]
      );
      const value = rows[0] ? JSON.stringify(rows[0]) : "null";
      await redis.set(key, value, "EX", rows[0] ? 300 : 30);
      return rows[0] ?? null;
    } finally {
      await redis.eval(
        `if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) end`,
        1,
        lockKey,
        token
      );
    }
  })();

  inflight.set(key, load);
  try {
    return await load;
  } finally {
    inflight.delete(key);
  }
}
```

```ts tab="Invalidate after commit" group="caching-patterns"
export async function updateProduct(id: string, patch: ProductPatch) {
  await db.query(
    `UPDATE products SET title = $2, price_minor = $3 WHERE id = $1`,
    [id, patch.title, patch.priceMinor]
  );

  // Delete after the commit, never before: deleting first lets a concurrent
  // reader repopulate the cache with the row that is about to change.
  await redis.del(`shop:product:${id}:v4`);
}
```

The four named cache failures are worth memorising: **stampede** (many readers miss the same key), **penetration** (requests for keys that do not exist), **avalanche** (many keys expire together or the cache restarts empty), and **hot key** (one key absorbs most traffic). Each has a cheap mitigation — lock or coalesce, negative cache, TTL jitter plus warm-up, and a local in-process cache or key sharding.

## Idempotency and security

Idempotency keys make retries safe. TLS protects data in transit. JWT is a signed token; OAuth is an authorization framework.

```ts tab="Sign and verify" group="security-tokens" groupTitle="Tokens, refresh rotation, and PKCE"
import jwt from "jsonwebtoken";

export function signAccessToken(userId: string) {
  // Short lifetime: this is the window a revoked account stays usable.
  // A shared secret with HS256 is fine for one service; RS256 below lets every
  // service verify with the public key while only the issuer can sign.
  return jwt.sign({ sub: userId }, process.env.JWT_PRIVATE_KEY!.replace(/\\n/g, "\n"), {
    algorithm: "RS256",
    expiresIn: "15m",
    issuer: "api.example.com",
    audience: "web",
    jwtid: crypto.randomUUID(),
  });
}

export function verifyAccessToken(token: string) {
  return jwt.verify(token, process.env.JWT_PUBLIC_KEY!.replace(/\\n/g, "\n"), {
    // Pin the algorithm. Without this, a token claiming alg none is a valid token.
    algorithms: ["RS256"],
    issuer: "api.example.com",
    audience: "web",
    clockTolerance: 5,
  });
}
```

```ts tab="Refresh rotation" group="security-tokens"
import type { Response } from "express";

export async function issueSession(res: Response, userId: string) {
  const refreshId = crypto.randomUUID();
  await redis.set(`sess:refresh:${refreshId}`, userId, "EX", 30 * 24 * 3600);

  // The refresh token never reaches JavaScript: HttpOnly plus Secure plus a
  // same-site policy means an XSS payload cannot read it.
  res.cookie("refresh", refreshId, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/auth/refresh",
    maxAge: 30 * 24 * 3600 * 1000,
  });

  return { accessToken: signAccessToken(userId) };
}

export async function rotateRefresh(refreshId: string, res: Response) {
  // GETDEL is atomic in Redis 6.2 and later; a GET then DEL lets a replayed
  // cookie be consumed twice during the same millisecond.
  const userId = await redis.getdel(`sess:refresh:${refreshId}`);
  // Unknown or already-used token: the cookie was replayed, so treat the whole
  // session family as compromised and force a fresh login.
  if (!userId) throw new UnauthorizedError("refresh token replayed");
  return issueSession(res, userId);
}
```

```ts tab="PKCE" group="security-tokens"
// Authorization code flow with PKCE: the public client never holds a secret.
const verifier = base64url(crypto.randomBytes(32));
const challenge = base64url(await crypto.subtle.digest("SHA-256", Buffer.from(verifier)));

const authorizeUrl = new URL("https://id.example.com/authorize");
authorizeUrl.searchParams.set("response_type", "code");
authorizeUrl.searchParams.set("client_id", process.env.OAUTH_CLIENT_ID!);
authorizeUrl.searchParams.set("redirect_uri", "https://shop.example.com/auth/callback");
authorizeUrl.searchParams.set("scope", "openid profile orders:read");
authorizeUrl.searchParams.set("code_challenge", challenge);
authorizeUrl.searchParams.set("code_challenge_method", "S256");
authorizeUrl.searchParams.set("state", crypto.randomUUID());
```

```ts tab="Naive key" group="security-idempotency" groupTitle="Idempotency that survives a failure"
export async function writeOnce(key: string, work: () => Promise<unknown>) {
  const inserted = await db.query(
    "INSERT INTO idempotency_keys (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key",
    [key]
  );
  if (!inserted.rowCount) return { duplicate: true };
  return { duplicate: false, result: await work() };
}
```

```ts tab="Stored response" group="security-idempotency"
// The key is inserted before the work, so a crash mid-flight is visible instead
// of invisible: the retry can distinguish "in progress" from "already done".
export async function writeOnceWithResult<T>(
  key: string,
  work: () => Promise<T>
): Promise<{ duplicate: boolean; result?: T }> {
  const inserted = await db.query(
    `INSERT INTO idempotency_keys (key, status) VALUES ($1, 'in_progress')
     ON CONFLICT (key) DO NOTHING RETURNING key`,
    [key]
  );

  if (!inserted.rowCount) {
    const { rows } = await db.query(
      `SELECT status, response FROM idempotency_keys WHERE key = $1`,
      [key]
    );
    if (rows[0].status === "completed") {
      return { duplicate: true, result: rows[0].response as T };
    }
    // Still running elsewhere: the client should retry later, not race it.
    throw new ConflictError("request in progress");
  }

  const result = await work();
  await db.query(
    `UPDATE idempotency_keys SET status = 'completed', response = $2 WHERE key = $1`,
    [key, JSON.stringify(result)]
  );
  return { duplicate: false, result };
}
```

- Verify signature, expiry, issuer, and audience.
- Do not put secrets or long-lived permissions in the payload.
- Prefer OAuth 2.0 authorization code flow with PKCE for user login.
- Store refresh tokens in `HttpOnly`, `Secure`, `SameSite` cookies.
- Enforce authorization on the server for every resource.

TLS is the foundation under all of it: terminate it at the edge with a modern protocol set, keep certificates renewed automatically, redirect plain HTTP, and send `Strict-Transport-Security` only after every subdomain is HTTPS-ready. Inside the cluster, mTLS or a service mesh removes the "the network is trusted" assumption, but it does not replace authentication: a token still has to be checked, and authorization still has to be enforced per resource.

## Production notes

- Size the libuv pool deliberately with `UV_THREADPOOL_SIZE` only after measuring; the default of 4 is fine for ordinary HTTP work and wrong for heavy `fs` or `crypto`.
- Cap request body size at the edge and in the framework. An unbounded JSON parser is a memory amplification attack with a friendly interface.
- Give every queue worker its own deployment, its own concurrency ceiling, and its own alert on failed jobs.
- Keep the cache key version in the code (`v4`), so an invalidation emergency is a deploy rather than a keyspace scan.
- Never log tokens, cookies, or `Authorization` headers. Redact at the logger, not at each call site.
- Rotate signing keys with an overlap: publish the new key, sign with it, keep verifying the old key for longer than the maximum token lifetime.
- Make the shutdown path explicit: stop accepting connections, drain in-flight requests, close the worker pool, then exit. A `SIGKILL` mid-job is what turns at-least-once into data loss.
- Rate limit login and token endpoints separately from the rest of the API, and count failures per account as well as per IP.

## Bottlenecks

- **Event loop blocking.** One synchronous CPU block stalls every request on that process; event loop lag is the first signal.
- **libuv thread pool saturation.** `fs`, `dns.lookup`, and `crypto` calls queue behind four default threads; latency rises while CPU looks idle.
- **Worker pool contention.** A pool sized at cores minus one queues quickly; the queue time is invisible unless you measure it.
- **Memory per clone.** Structured cloning moves entire buffers between threads; large payloads turn a concurrency fix into a memory incident.
- **Queue backlog.** Consumers slower than producers grow lag; retries then amplify the load that caused the lag.
- **Lock duration and stalled jobs.** Long jobs with a short lock are processed twice; long locks delay recovery after a crash.
- **Cache stampede.** A hot key expiry collapses into a database spike at exactly the wrong moment.
- **Connection pool exhaustion.** Many processes times a large pool exceeds the database limit; the bottleneck is the database, not Node.
- **TLS handshakes.** New connections per request add a full handshake; keepalive and session resumption are the fix.
- **Cryptography cost.** RSA verification on every request and a high-cost password hash on every login both consume CPU that the loop needs.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Worker threads | Real CPU parallelism | Data copying and lifecycle |
| Cluster | Uses all cores | Shared-state coordination |
| Queue | Decoupling and retries | Duplicate delivery |
| Streaming | Bounded memory | More complex error handling |
| Cache-aside | Simple and fast | Stale data and stampede |
| JWT | Stateless verification | Revocation and rotation |
| Short access tokens | Small revocation window | More refresh traffic |
| Server-side sessions | Instant revocation | A lookup on every request |
| Negative caching | Protects against key scanning | A new record can stay invisible |
| Idempotency table | Exactly-once effect on retries | Extra write and a cleanup job |
| Local in-process cache | Removes hot-key latency | Per-process staleness |
| mTLS inside the cluster | Encryption and workload identity | Certificate operations |

## Common mistakes

- Doing CPU work on the event loop and calling it "async."
- Assuming a queue delivers exactly once.
- Using a cache without an invalidation or size policy.
- Trusting the `alg` header in a JWT without pinning algorithms.
- Keeping long-lived access tokens in `localStorage`.
- Creating one worker per request and calling it a pool.
- Running `JSON.parse` on a multi-megabyte payload inside a request handler.
- Deleting the cache before the database commit commits.
- Using the same TTL for every key, so an entire cache expires at once.
- Treating "in progress" as "done" in an idempotency check, then silently dropping the request.
- Logging `req.headers.authorization` while debugging and shipping it to a log aggregator.
- Scaling to multiple processes while session state lives in process memory.
- Running a queue with unbounded concurrency against a rate-limited provider.
- Ignoring `worker.on("error")` and watching jobs stop with no alert.

## Metrics to watch

- Event loop lag p99 and the maximum block duration (`perf_hooks.monitorEventLoopDelay`).
- Heap used versus limit, GC pause time, and container `OOMKilled` count.
- Worker pool queue time and active workers versus pool size.
- Request p50/p95/p99 split by CPU-bound versus I/O-bound routes.
- Queue depth, oldest job age, throughput, retry rate, and failed jobs per queue.
- Queue lock renewals and stalled-job count.
- Cache hit ratio by key family, miss-to-database ratio, evictions, and lock contention on loads.
- Database connections used versus `max_connections`, and pool wait time.
- 401 and 403 rates by route, token age at use, and refresh-token replay detections.
- TLS handshake failures, expired certificate days remaining, and 499/504 counts at the edge.
- Duplicate-request rate hit on the idempotency table, split by in-progress and completed.

## Key takeaways

- Concurrency is not parallelism; move CPU work off the event loop.
- Queues and streams need backpressure, idempotency, and dead-letter handling.
- A cache is a policy decision, not just a fast map.
- TLS, JWT validation, OAuth PKCE, and server-side authorization are a package.
- Bound everything: pool size, worker count, concurrency, payload size, token lifetime.
- Every one of these four areas fails as a saturation signal first — block time, lag, miss rate, or 401 rate — so instrument before you optimise.

## Next

Read [JavaScript language fundamentals](/topics/javascript-language-fundamentals) to sharpen the runtime knowledge behind these patterns, then [Worker threads and clustering](/topics/what-are-worker-threads) for the event loop and process model in depth. Continue with [Redis in production](/topics/redis) for the cache and lock implementation, and [Kafka and RabbitMQ in production](/topics/kafka-and-rabbitmq) for delivery guarantees at the broker.
