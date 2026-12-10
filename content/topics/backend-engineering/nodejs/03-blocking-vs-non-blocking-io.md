---
title: Blocking vs non-blocking I/O
summary: Which Node.js operations leave the main thread, how libuv's thread pool works, and how to avoid starving it.
difficulty: intermediate
topic: what-is-blocking-vs-non-blocking-i-o
catalogTracks: [nodejs-javascript]
tags: [node, libuv, async, performance]
objectives:
  - Distinguish CPU-bound JavaScript from native asynchronous work
  - Explain what uses libuv's thread pool and what does not
  - Diagnose thread-pool starvation in production
---

## Overview

"Non-blocking" does not mean "fast." It means the calling JavaScript frame returns before the work finishes. Node.js can then run other callbacks while libuv and the operating system make progress.

There are two different costs:

- **Blocking JavaScript**: a synchronous loop, a large `JSON.parse`, or a synchronous `fs` call keeps the main thread busy.
- **Blocking native work**: file system operations, DNS, and some crypto use libuv's thread pool, which has only four slots by default.

The first stalls the event loop. The second stalls other native work.

## Why it matters

A service can look idle in CPU metrics while requests queue for seconds. That pattern usually means the thread pool is saturated, not that JavaScript is slow. Common triggers:

- reading large files with `fs.readFile`
- password hashing with `crypto.pbkdf2` or `bcrypt`
- `dns.lookup` for every outbound request
- compression with `zlib`

At the same time, CPU-heavy JavaScript is the opposite failure: CPU is pegged, timers are late, and health checks fail while the pool is unused.

## What actually happens on a call

```mermaid title="A file read leaves the main thread and returns as a callback"
flowchart LR
  JS[JavaScript calls fs.readFile] --> BIND[Native binding]
  BIND --> POOL{libuv pool has a free slot?}
  POOL -- yes --> WORK[Thread performs file read]
  POOL -- no --> QUEUE[Request waits in queue]
  WORK --> DONE[Completion event]
  QUEUE --> WORK
  DONE --> LOOP[Event loop]
  LOOP --> CB[Promise callback runs on main thread]
```

Network I/O takes a different path: libuv registers the socket with the operating system (epoll, kqueue, IOCP) and waits for readiness, so thousands of connections do not require thousands of threads.

## Synchronous versus asynchronous

```js title="fs-sync-vs-async.mjs"
import fs from "node:fs";
import { readFile } from "node:fs/promises";

// Blocks the main thread until the file is read.
const blocking = fs.readFileSync("large.log", "utf8");
console.log(blocking.length);

// Returns immediately; the callback runs later.
const asyncRead = await readFile("large.log", "utf8");
console.log(asyncRead.length);
```

`readFileSync` is not automatically wrong: CLI scripts and startup code often benefit from simplicity. In a request handler it is a production bug.

### Saturating the thread pool

```js title="thread-pool.mjs"
import { pbkdf2 } from "node:crypto";
import { promisify } from "node:util";

const hash = promisify(pbkdf2);

const jobs = Array.from({ length: 8 }, (_, index) =>
  hash(`password-${index}`, "salt", 310_000, 32, "sha256")
);

const started = Date.now();
await Promise.all(jobs);
console.log(`8 hashes took ${Date.now() - started}ms`);
```

With the default pool size of four, four hashes run first and the other four wait. Increasing `UV_THREADPOOL_SIZE` helps only until the CPU is saturated; it does not make CPU-bound hashing free.

## Choosing a tool

| Workload | Tool | Why |
| --- | --- | --- |
| Network request | async client / `fetch` | OS readiness, no thread per socket |
| Small file read on startup | synchronous API is acceptable | Simplicity, no concurrency to protect |
| File read in a request handler | async API or streams | Do not block the loop or buffer the file |
| Password hashing | async crypto, tuned pool | CPU-heavy and intentionally slow |
| CPU-heavy transform | worker thread / separate service | Must not block request handling |
| Tenant-isolated workload | separate process or service | Failure and CPU isolation |

## Production notes

- Measure event-loop delay and thread-pool queueing. Node.js does not expose pool queue depth directly, so latency histograms per operation are the practical signal.
- Keep request handlers free of `*Sync` calls and large synchronous serialization.
- Bound concurrency around expensive operations. `Promise.all` over 10,000 hashes is a self-inflicted outage.
- For outbound DNS in high-throughput services, prefer cached or custom resolvers over repeated `dns.lookup`.
- Remember that more threads are not free: context switching and memory use grow with pool size.

## Trade-offs

| Decision | Benefit | Cost |
| --- | --- | --- |
| Synchronous I/O | Simple, predictable startup | Blocks all concurrency |
| Async file I/O | Keeps the loop responsive | Uses a limited thread-pool slot |
| Larger thread pool | More native concurrency | More CPU contention and memory |
| Worker threads | True CPU parallelism | Serialization and lifecycle complexity |

## Common mistakes

- Saying "all async work uses the thread pool." Network I/O uses OS readiness.
- Raising `UV_THREADPOOL_SIZE` without checking available CPU.
- Assuming `await` makes CPU work non-blocking. `await` around a synchronous function still blocks.
- Reading a multi-gigabyte file with `readFile` and calling it streaming.

## Key takeaways

- JavaScript execution and native work are separate bottlenecks.
- The libuv pool is shared by file system, DNS, crypto, and compression work.
- Network I/O scales through OS readiness, not one thread per connection.
- Diagnose which resource is saturated before changing concurrency limits.

## Next

Continue with [streams and buffers](/topics/what-are-streams-and-buffers) to process large data without buffering it all, or with [worker threads and clustering](/topics/what-are-worker-threads) to move CPU work off the main thread.
