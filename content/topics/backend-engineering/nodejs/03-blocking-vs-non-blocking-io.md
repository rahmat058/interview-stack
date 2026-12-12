---
title: Blocking vs non-blocking I/O
summary: Which Node.js operations leave the main thread, why a credential-stuffing burst makes unrelated endpoints time out, and how to bound, pool, and instrument native work.
difficulty: intermediate
topic: what-is-blocking-vs-non-blocking-i-o
catalogTracks: [nodejs-javascript]
tags: [node, libuv, async, performance, thread-pool, capacity]
objectives:
  - Distinguish CPU-bound JavaScript from native asynchronous work
  - Explain what uses libuv's thread pool and what does not
  - Diagnose thread-pool starvation in production
  - Bound concurrency around expensive native operations
  - Decide between a bigger pool, a worker, and a separate service
---

## Overview

`auth.shop.example.com` handles login, session refresh, and profile reads for a marketplace. It runs as four pods with a 2 vCPU limit each and `UV_THREADPOOL_SIZE` left at its default of four.

On a Friday a credential-stuffing botnet hit `POST /auth/login` at roughly 200 requests per second. Each login calls `crypto.pbkdf2` with 310,000 iterations, which costs about 100 ms of CPU. That is 20 core-seconds of hashing per second offered to a pod that has two cores and four pool threads. The result:

- Login p99 rose to 8 seconds.
- Container CPU sat at 100 percent of its limit and was throttled for 40 percent of scheduling periods.
- **`GET /profile` and `POST /avatar` failed too**, with latencies of 5 to 9 seconds, even though neither touches a password.

That last symptom is the lesson. Profile reads are network-bound and should have been unaffected. They were affected because uploads need `fs.promises.readFile`, the profile service resolves an internal hostname with `dns.lookup`, and both of those wait in the same four-slot libuv queue as 200 password hashes per second. The event loop was healthy the entire time: no long synchronous blocks, event-loop delay under 30 ms. CPU was pegged, but on the pool, not on a JavaScript callback.

"Non-blocking" does not mean "free." It means the calling JavaScript frame returns before the work finishes, and the work still has to be executed by a bounded resource — a pool thread, a core, or a socket in the kernel.

### Why it matters

There are two different costs, and confusing them sends you to the wrong fix:

- **Blocking JavaScript**: a synchronous loop, a large `JSON.parse`, or a synchronous `fs` call keeps the main thread busy. Every request, timer, and health check stops.
- **Blocking native work**: file system operations, DNS, and some crypto use libuv's thread pool, which has only four slots by default. The main thread stays responsive while other native work queues behind a slot.

The first stalls the event loop. The second stalls other native work, which is why a hashing storm can break file uploads.

## What non-blocking I/O solves — and what it does not solve

| Non-blocking I/O solves | How |
| --- | --- |
| Waiting on the network without a thread per connection | The kernel reports readiness; libuv runs the callback |
| Concurrent requests in one process | The loop interleaves callbacks from many sockets |
| A slow disk read stalling every request | The read runs on a pool thread; the loop stays free |
| Expensive crypto without a dedicated thread pool of your own | `crypto.pbkdf2`, `crypto.scrypt`, and `crypto.randomBytes` use the shared pool |
| Clean error propagation through async chains | Promises and `pipeline` propagate failures to one place |
| Cancellation of in-flight work | Abort signals and stream destruction |

| Non-blocking I/O does not solve | What actually does |
| --- | --- |
| Limited total CPU | A bigger container, fewer iterations, or fewer requests |
| Fairness between workloads | Separate pools via workers, or separate services |
| Unbounded concurrency | A semaphore, queue, or `429` at the edge |
| Queue depth visibility | Per-operation latency histograms you add yourself |
| Slow synchronous code | Moving the code out of the handler, not adding `await` |
| A saturated pool | A larger pool up to core count, or offloading to workers |
| Backpressure on uploads | Streams, `highWaterMark`, and request size limits |
| Per-tenant isolation | Separate processes, since one pool serves the process |

> [!INFO]
> On Linux, libuv performs file system operations on pool threads even when the kernel offers `io_uring`-style asynchronous interfaces, because portability wins. That is why `fs.promises` is "non-blocking" for the event loop but still consumes a pool slot. Only sockets, pipes, and TTYs are handled purely through readiness notifications.

## How it works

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

Network I/O takes a different path: libuv registers the socket with the operating system (epoll, kqueue, IOCP) and waits for readiness, so thousands of connections do not require thousands of threads. The diagram below is the same service under the credential-stuffing burst, where the queue is the whole story:

```mermaid title="Four pool slots shared by three unrelated features"
flowchart TD
  LOGIN[200 logins per second] --> Q[Shared libuv work queue]
  UPLOAD[Avatar uploads] --> Q
  DNS[Internal DNS lookups] --> Q
  Q --> T1[Pool thread 1]
  Q --> T2[Pool thread 2]
  Q --> T3[Pool thread 3]
  Q --> T4[Pool thread 4]
  T1 --> DONE[Callbacks queued to the loop]
  T2 --> DONE
  T3 --> DONE
  T4 --> DONE
  DONE --> PROFILE[Profile reads stall behind them]
```

Pool mechanics worth knowing before you tune anything:

- The pool is created lazily on first use and its size is read **once**, from `UV_THREADPOOL_SIZE` in the environment. Setting `process.env.UV_THREADPOOL_SIZE` in code afterwards does nothing.
- The default is four, regardless of core count, and the maximum is 1024. Four is a sensible default for a small VM and a poor one for a 16-core host doing heavy crypto.
- Pool threads are not dedicated per module. Hashing, file reads, DNS, and zlib all share one queue, so one hot workload starves the others.
- The loop does not know how deep the queue is. There is no `queueDepth` metric; you infer it from per-operation latency.
- Native addons that use `uv_queue_work` — `bcrypt`'s async API is the common one — also occupy pool slots.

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

`readFileSync` is not automatically wrong: CLI scripts and startup code often benefit from simplicity. In a request handler it is a production bug. The same read, written for three different contexts:

```js tab="Synchronous" group="file-io" groupTitle="One file, three execution contexts"
import { readFileSync } from "node:fs";

// Acceptable: a build script or startup config load with nothing else running.
// In a request handler this blocks every other connection for the whole read.
export function loadConfigAtStartup(path: string) {
  return JSON.parse(readFileSync(path, "utf8"));
}
```

```js tab="Asynchronous" group="file-io"
import { readFile } from "node:fs/promises";

// Non-blocking for the loop, but it buffers the whole file and holds one
// libuv pool slot for the duration. Fine for small files, wrong for 2 GB.
export async function loadReport(path: string) {
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw); // main-thread work; see lesson 2
}
```

```js tab="Streaming" group="file-io"
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

// Constant memory, one pool slot used in slices rather than held.
export async function countErrors(path: string) {
  const lines = createInterface({
    input: createReadStream(path, { highWaterMark: 64 * 1024 }),
    crlfDelay: Infinity,
  });

  let errors = 0;
  for await (const line of lines) {
    if (line.includes(" ERROR ")) errors += 1;
  }
  return errors;
}
```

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

With the default pool size of four, four hashes run first and the other four wait. Increasing `UV_THREADPOOL_SIZE` helps only until the CPU is saturated; it does not make CPU-bound hashing free. Run this on a laptop and the wall time for eight hashes is roughly twice the time for four — the cleanest demonstration of a bounded resource that has nothing to do with the event loop.

The production version of the same job needs a limit, a queue, and a rejection path:

```ts tab="Naive fan-out" group="hashing" groupTitle="Hashing under load without a queue explosion"
import { pbkdf2 } from "node:crypto";
import { promisify } from "node:util";

const hash = promisify(pbkdf2);

// One Promise.all over the login batch. Every job is submitted at once, so the
// pool queue grows with traffic and each promise waits an unbounded time.
export async function verifyAll(candidates: string[], stored: string) {
  return Promise.all(
    candidates.map(async (password) =>
      (await hash(password, stored.salt, 310_000, 32, "sha256")).toString("hex")
    )
  );
}
```

```ts tab="Bounded queue" group="hashing"
import { pbkdf2 } from "node:crypto";
import { promisify } from "node:util";

const hash = promisify(pbkdf2);

// Concurrency above the pool size only adds queueing, so keep it at or below
// UV_THREADPOOL_SIZE. The queue length bounds memory and latency.
const MAX_IN_FLIGHT = Number(process.env.UV_THREADPOOL_SIZE ?? 4);
const MAX_QUEUE = 64;

let inFlight = 0;
const waiting: Array<() => void> = [];

async function withSlot<T>(work: () => Promise<T>): Promise<T> {
  if (inFlight >= MAX_IN_FLIGHT) {
    if (waiting.length >= MAX_QUEUE) {
      // Shed load instead of letting the queue grow without limit.
      throw Object.assign(new Error("hash queue full"), { status: 503 });
    }
    await new Promise<void>((resolve) => waiting.push(resolve));
  }

  inFlight += 1;
  try {
    return await work();
  } finally {
    inFlight -= 1;
    waiting.shift()?.();
  }
}

export function verifyPassword(password: string, salt: string) {
  return withSlot(async () =>
    (await hash(password, salt, 310_000, 32, "sha256")).toString("hex")
  );
}
```

```ts tab="Worker thread" group="hashing"
import { Worker } from "node:worker_threads";
import { availableParallelism } from "node:os";

// A dedicated pool means password hashing cannot starve file reads or DNS.
// Size it from the cores the container actually has, minus the main thread.
const size = Math.max(1, availableParallelism() - 1);
const workers = Array.from(
  { length: size },
  () => new Worker(new URL("./hash-worker.js", import.meta.url))
);

// Correlate replies by id. Never attach a one-shot listener per request to a
// shared worker: two concurrent calls would consume each other's replies.
const pending = new Map<number, (ok: boolean) => void>();
let nextId = 1;

for (const worker of workers) {
  worker.on("message", ({ id, ok }: { id: number; ok: boolean }) => {
    pending.get(id)?.(ok);
    pending.delete(id);
  });
}

export function verifyPassword(password: string, salt: string) {
  const id = nextId++;
  const worker = workers[id % workers.length];

  return new Promise<boolean>((resolve) => {
    pending.set(id, resolve);
    worker.postMessage({ id, password, salt });
  });
}
```

The bounded queue is the minimum viable fix: it converts "everyone waits, then times out" into "some requests get a fast `503`". The worker pool is the structural fix: it separates hashing from the pool that serves file reads and DNS, so a botnet cannot take down uploads.

## Choosing a tool

| Workload | Tool | Why |
| --- | --- | --- |
| Network request | async client / `fetch` | OS readiness, no thread per socket |
| Small file read on startup | synchronous API is acceptable | Simplicity, no concurrency to protect |
| File read in a request handler | async API or streams | Do not block the loop or buffer the file |
| Password hashing | async crypto, tuned pool | CPU-heavy and intentionally slow |
| CPU-heavy transform | worker thread / separate service | Must not block request handling |
| Tenant-isolated workload | separate process or service | Failure and CPU isolation |
| Bulk report export | separate worker process | Long-lived CPU work with its own scaling |
| Repeated `dns.lookup` | cache the result or use `dns.resolve` | Both avoid burning pool slots per request |

## Diagnosing a saturated pool

The signature is specific: **requests time out while event-loop delay stays low and CPU is at its limit.** Node.js exposes no pool queue depth, so you measure latency per operation and infer the queue.

```js tab="Measure pool queueing" group="diagnose" groupTitle="Proving the queue exists"
import { open } from "node:fs/promises";

// A tiny file read is a canary for pool queueing: it should take well under a
// millisecond. If it tracks p99 login latency, the pool is the bottleneck.
export async function canaryReads(path: string, samples = 20) {
  const timings: number[] = [];
  for (let index = 0; index < samples; index += 1) {
    const started = performance.now();
    const handle = await open(path, "r");
    await handle.close();
    timings.push(performance.now() - started);
  }
  timings.sort((a, b) => a - b);
  return {
    p50: timings[Math.floor(samples * 0.5)],
    p95: timings[Math.floor(samples * 0.95)],
  };
}
```

```bash tab="Prove CPU is throttled" group="diagnose"
# Is the container hitting its quota rather than the host?
cat /sys/fs/cgroup/cpu.stat

# nr_throttled and throttled_usec rising with request rate means the limit,
# not concurrency, is the constraint.
watch -n 1 'grep -E "nr_throttled|throttled_usec" /sys/fs/cgroup/cpu.stat'

# How many threads does the process really have?
ls /proc/$(pgrep -f "node dist/main.js")/task | wc -l

# Where is the CPU going inside V8 versus native code?
node --cpu-prof --cpu-prof-dir=/tmp dist/main.js
```

A rising canary latency with flat event-loop delay, plus `throttled_usec` climbing, is a pool-and-quota problem. A rising canary latency with *no* CPU pressure points at a dependency that the pool is waiting on, usually a network filesystem.

## Production notes

- Measure event-loop delay and thread-pool queueing. Node.js does not expose pool queue depth directly, so latency histograms per operation are the practical signal.
- Keep request handlers free of `*Sync` calls and large synchronous serialization.
- Bound concurrency around expensive operations. `Promise.all` over 10,000 hashes is a self-inflicted outage.
- For outbound DNS in high-throughput services, prefer cached or custom resolvers over repeated `dns.lookup`.
- Remember that more threads are not free: context switching and memory use grow with pool size.
- Set `UV_THREADPOOL_SIZE` in the deployment manifest, not in code, and keep it at or below the CPU limit.
- Cap password-hashing cost per pod: a rate limit at the edge plus a bounded internal queue is the difference between slow logins and a full outage.
- Treat CPU limits as hard capacity for crypto work. If login needs 20 core-seconds per second of hashing, two cores cannot serve it no matter how many threads you configure.
- Give batch jobs their own process. A nightly export and an interactive API sharing four threads will collide at the worst possible time.

> [!WARNING]
> Raising `UV_THREADPOOL_SIZE` is not a throughput fix. On a 2-core container, going from 4 to 32 threads adds context switching, more memory per thread stack, and deeper queues — with the same total CPU. Measure the CPU utilisation of the limit first; if it is already pegged, the fix is fewer or cheaper operations, not more threads.

## Bottlenecks

- **Pool slot starvation.** Any latency on `fs`, `crypto`, `zlib`, or `dns.lookup` that correlates with traffic on an unrelated endpoint. The canary read above is the test.
- **CPU quota exhaustion.** `cpu.stat` throttling counters rising while the host looks idle. Everything gets slower and p99 becomes bimodal.
- **Unbounded concurrency.** `Promise.all` over an unbounded input, or a queue with no ceiling, turns memory and latency into step functions.
- **A single synchronous call in a handler.** One `readFileSync` of a 200 MB file is a multi-hundred-millisecond stall for every connection on that process.
- **Serialisation of large responses.** `JSON.stringify` runs on the main thread and grows linearly with payload size.
- **DNS amplification.** One `fetch` to a new hostname per request costs a pool slot and a resolver round trip; connection reuse removes both.
- **Blocking native addons.** An addon that performs synchronous work inside a "non-blocking" wrapper takes the main thread, not a pool thread, and appears as event-loop delay.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Synchronous I/O | Simple, predictable startup | Blocks all concurrency |
| Async file I/O | Keeps the loop responsive | Uses a limited thread-pool slot |
| Larger thread pool | More native concurrency | More CPU contention and memory |
| Worker threads | True CPU parallelism | Serialization and lifecycle complexity |
| Bounded queue | Protects latency and memory | Some requests are rejected |
| Higher hashing cost | Stronger password storage | Directly multiplies CPU per login |
| Caching DNS results | Removes pool and resolver load | Staleness when endpoints move |
| Separate service for batch work | Full isolation | More infrastructure to operate |

## Common mistakes

- Saying "all async work uses the thread pool." Network I/O uses OS readiness.
- Raising `UV_THREADPOOL_SIZE` without checking available CPU.
- Assuming `await` makes CPU work non-blocking. `await` around a synchronous function still blocks.
- Reading a multi-gigabyte file with `readFile` and calling it streaming.
- Setting `UV_THREADPOOL_SIZE` inside application code after the pool already exists.
- Debugging a pool outage by looking only at event-loop delay, which stays healthy.
- Letting `Promise.all` scale with request rate instead of with capacity.
- Forgetting that `bcrypt`'s async API uses the same four threads as `fs.readFile`.

## Metrics to watch

- Per-operation latency for `fs`, `crypto`, `zlib`, and `dns.lookup`, as p50 and p99 histograms.
- Event-loop delay, which should stay flat when the pool is the bottleneck — the contrast is the diagnosis.
- Container CPU usage against its limit, plus `nr_throttled` and `throttled_usec`.
- In-flight and queued count for every bounded queue you introduce.
- `503` and `429` rates split by reason, so load shedding is visible and intentional.
- Login throughput and hashing cost per second, the two numbers that define capacity.
- Outbound connection reuse ratio and DNS query rate per pod.
- Response-size distribution, which predicts serialisation cost better than request rate.

## Key takeaways

- JavaScript execution and native work are separate bottlenecks.
- The libuv pool is shared by file system, DNS, crypto, and compression work.
- Network I/O scales through OS readiness, not one thread per connection.
- Diagnose which resource is saturated before changing concurrency limits.
- Bound concurrency around every expensive operation, and make the rejection path explicit.

## Next

Continue with [streams and buffers](/topics/what-are-streams-and-buffers) to process large data without buffering it all, or with [worker threads and clustering](/topics/what-are-worker-threads) to move CPU work off the main thread.
