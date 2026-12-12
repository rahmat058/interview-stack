---
title: Node.js runtime architecture
summary: How V8, libuv, and the Node.js bindings cooperate — which layer owns each call, why a service can sit at 12 percent CPU with four-second p99 latency, and how to inspect and size a production runtime.
difficulty: beginner
topic: what-is-node-js-and-how-does-it-work-internally
catalogTracks: [nodejs-javascript]
tags: [node, runtime, v8, libuv, thread-pool, performance]
objectives:
  - Separate what V8 executes from what libuv schedules
  - Trace how a JavaScript call reaches an operating-system API
  - Explain why Node.js is called single-threaded even though it uses threads
  - Identify which runtime layer owns a slow operation during an incident
  - Size heap, libuv thread pool, and container CPU limits from evidence
---

## Overview

`media-api.shop.example.com` accepts product image uploads for a marketplace. Each upload runs one handler that derives an object key with `crypto.randomBytes`, reads the temp file with `fs.promises.readFile`, compresses a thumbnail with `zlib.gzip`, and writes to object storage. The service runs on four containers, each with a 4 vCPU limit and a 2 GB memory limit, and peaks at 900 requests per second.

One Tuesday the p99 latency went from 180 ms to 4.2 s. CPU sat at 12 percent, memory was flat, the database was idle, and the garbage collector was not running more often than usual. Nothing in the application metrics explained it, because the bottleneck was not JavaScript at all: every one of those four operations is native work that libuv submits to a **four-thread pool shared by the whole process**. Four concurrent pool jobs per request against four pool threads means request five waits behind request one, and queueing delay grows faster than traffic does.

The fix was not more CPU. It was understanding the layer map: JavaScript work is bounded by one thread and by V8's heap, native blocking work is bounded by the libuv pool, and network I/O is bounded by the operating system's readiness notifications. This lesson builds that map, so the next time a service is slow with an idle CPU you know which layer to look at.

### Why it matters

Every Node.js performance and correctness question eventually lands on the same boundary: **which part of the runtime is doing the work?**

- If V8 is busy, the event loop cannot advance, and every request waits.
- If libuv's thread pool is saturated, asynchronous file, DNS, crypto, and compression operations queue behind each other while the event loop looks healthy.
- If a callback throws, the error propagates through the same runtime that is serving other requests.
- If the heap exceeds the container limit, the kernel kills the process even though V8 believed it had room.

Understanding the architecture is what lets you choose between a promise, a larger thread pool, a worker thread, a child process, or a separate service — and lets you justify that choice in a review.

## What the runtime does — and what it does not do

Node.js is not a language and not a virtual machine. It is a **runtime**: V8 executes JavaScript, libuv provides the event loop and a native worker pool, and a layer of C++ bindings connects the two to the operating system. Being precise about the boundary is the whole skill.

| The Node.js runtime provides | Why it matters |
| --- | --- |
| A JavaScript engine with a JIT compiler and a garbage-collected heap | Your code runs as machine code, not interpreted ASTs |
| A single-threaded event loop that multiplexes callbacks | Thousands of connections per process without a thread each |
| A shared native thread pool of four threads by default | File system, DNS, crypto, and compression work can leave the main thread |
| OS readiness integration through epoll, kqueue, or IOCP | Network I/O scales with file descriptors, not threads |
| Built-in modules for HTTP, files, streams, crypto, and zlib | A server without a framework dependency |
| A module loader with CommonJS and ESM semantics | Two resolution algorithms with different caching rules |
| Diagnostics: `perf_hooks`, `diagnostics_channel`, `process.report`, inspector | You can observe the loop, the heap, and native handles |

| The runtime does not do by itself | Use instead |
| --- | --- |
| Run your JavaScript on multiple threads | `worker_threads`, `cluster`, or more processes |
| Parallelise CPU-bound code across cores | A worker pool or a separate compute service |
| Keep memory under a container limit | An explicit `--max-old-space-size` below the limit |
| Schedule across CPU quotas | Correct container limits and `os.availableParallelism()` |
| Provide backpressure for your own data flow | Streams and awaited writes |
| Recover from a native addon segfault | Process isolation: one crash takes the whole heap down |
| Guarantee fairness between requests | Short handlers and bounded queues you write yourself |
| Give a synchronous API a free pass | Nothing does; `*Sync` blocks every connection |

> [!INFO]
> The thread pool size is fixed when the pool is first used. `UV_THREADPOOL_SIZE` must be set in the environment **before** the process starts — setting `process.env.UV_THREADPOOL_SIZE` inside your code after `fs` or `crypto` has run has no effect on the current process.

## How it works

```mermaid title="JavaScript calls into native capabilities through layered bindings"
flowchart TD
  JS[Your JavaScript] --> V8[V8 engine]
  V8 --> BIND[Node.js bindings]
  BIND --> LIBUV[libuv]
  BIND --> OS[Operating system]
  LIBUV --> OS
  OS --> LIBUV
  LIBUV --> CQ[Completed callbacks]
  CQ --> V8
```

That layered picture is correct but abstract. The same upload handler from the opening incident shows what each layer actually owns:

```mermaid title="Where each operation in one upload handler runs"
flowchart LR
  REQ[Upload request arrives] --> V8A[V8 runs the handler]
  V8A -->|JSON.parse of metadata| V8B[Main thread CPU work]
  V8A -->|readFile and gzip and randomBytes| POOL[libuv pool of four threads]
  V8A -->|socket write to object storage| KQ[Kernel readiness queue]
  POOL --> CB[Completion callback queued]
  KQ --> CB
  CB --> V8C[V8 resumes the promise continuation]
  V8B --> RESP[Response written]
  V8C --> RESP
```

### V8: parse, compile, execute, collect

V8 turns JavaScript into machine code and runs it. It also owns the heap and garbage collection. Everything you write in a `.js` or `.ts` file — promise callbacks, `Array.map`, `JSON.parse` — executes inside V8 on the main thread.

V8 does **not** know how to read a file or open a socket. It only exposes the JavaScript language and a set of embedder APIs that Node.js binds to native code. V8 also does not decide when to collect: Node.js configures the heap and the collector, which is why `--max-old-space-size` is a Node flag rather than an engine API.

Practical consequences of that ownership:

- A long synchronous function cannot be interrupted by the runtime. There is no preemption, so a 300 ms `JSON.parse` is 300 ms of dead event loop.
- Garbage collection is a stop-the-world pause for at least part of each cycle. A large old-generation heap means longer pauses, which is why heap size and request latency are connected.
- Memory held by closures, caches, and module-level maps is invisible to the operating system. Only V8 knows it is in use, so container memory limits need headroom above `--max-old-space-size`.

### libuv: the event loop and the thread pool

libuv provides the event loop that you hear about in every Node.js interview. It also provides a small thread pool (four threads by default) used for operations that cannot be performed non-blockingly or that are expensive enough to offload:

- file system operations
- DNS resolution (`dns.lookup`)
- cryptography (`crypto.pbkdf2`, `crypto.randomBytes`, some TLS work)
- compression (`zlib`)

Network I/O is different: libuv registers sockets with the operating system's readiness mechanism (epoll on Linux, kqueue on macOS, IOCP on Windows) and avoids a thread per connection.

> [!INFO]
> `dns.lookup` uses the operating system resolver on a pool thread and honours `/etc/hosts` and `nsswitch.conf`. `dns.resolve` and `dns.resolve4` use c-ares instead — they bypass the pool and the hosts file. If a service resolves thousands of distinct hostnames per second and the pool is busy, switching to the c-ares family moves that load off the four shared threads.

### Bindings: the bridge

Node.js ships C++ bindings that expose native capabilities to JavaScript. For example, `fs.readFile` eventually calls into a native binding that submits work to libuv. When the work completes, libuv queues a callback, and the event loop hands it back to V8.

This is why the call stack empties before your callback runs: the JavaScript frame that called `fs.readFile` has already returned. It is also why a thrown error inside an asynchronous native callback surfaces as an uncaught exception at the top of the event loop rather than at the `await` site — the promise machinery has to re-attach it for you.

### Startup: what happens before your first line runs

1. The binary initialises V8, creates the platform, and allocates the initial heap.
2. Node.js creates the `Environment`, which owns the event loop, the module cache, and the built-in module registry.
3. The entry module is resolved and executed synchronously. Top-level code is **not** asynchronous, even with ESM `await`.
4. When the module graph finishes, `libuv` runs the loop until there are no active handles.
5. On `SIGTERM` the loop can be drained deliberately; otherwise the process exits as soon as the handles are gone.

Three container-level facts follow. The heap starts small and grows to the limit, so memory graphs ramp. Top-level `await` delays readiness, which matters for Kubernetes startup probes. And nothing in the process is aware of a CPU quota, which is why `os.cpus().length` can be 16 inside a half-core container.

## A concrete example

The following script shows the runtime layers in action. The synchronous log runs on the main thread, the promise callback runs as a microtask, and the timer callback is scheduled by libuv and executed in a later event-loop phase.

```js title="runtime-order.mjs"
import { readFile } from "node:fs/promises";

console.log("1 · main thread");

Promise.resolve().then(() => {
  console.log("3 · microtask");
});

setTimeout(() => {
  console.log("5 · timer phase");
}, 0);

readFile(new URL(import.meta.url), "utf8").then(() => {
  console.log("4 · file I/O callback");
});

console.log("2 · still the main thread");

// Output:
// 1 · main thread
// 2 · still the main thread
// 3 · microtask
// 4 · file I/O callback
// 5 · timer phase
```

Two details matter in production:

1. The file read is submitted to libuv and does not block the main thread — but it does occupy one of the four pool threads, so eight concurrent reads queue.
2. The promise callback is a microtask, so it runs before libuv gets another turn, even if the file read is already complete.

> [!NOTE]
> The exact ordering of the I/O callback and the timer can vary with timing. The stable rule is that all microtasks drain before the next event-loop phase.

## The same call in each layer

The clearest way to internalise the architecture is to see one operation per layer, with the resource it consumes named in the comment. All three are production-shaped code, not illustrations.

```js tab="Main thread · V8" group="layers" groupTitle="One operation per runtime layer"
// Consumes: the single JavaScript thread, for as long as the call takes.
// A 40 MB catalogue parse is 200-400 ms of dead event loop on a warm JIT.
export function parseCatalogue(raw: string) {
  const catalogue = JSON.parse(raw);
  // Sorting and mapping are also main-thread CPU work.
  return catalogue.products.sort((a: Product, b: Product) => a.rank - b.rank);
}
```

```js tab="Thread pool · libuv" group="layers"
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Consumes: one libuv pool thread per operation, four at a time by default.
// Concurrency here is capped by UV_THREADPOOL_SIZE, not by the CPU count.
export async function checksum(path: string) {
  const bytes = await readFile(path); // pool thread
  return createHash("sha256").update(bytes).digest("hex"); // main thread
}
```

```js tab="Kernel readiness · sockets" group="layers"
import { createServer } from "node:http";

// Consumes: one file descriptor per socket, not one thread.
// The kernel reports readiness; the loop runs the handler.
const server = createServer((request, response) => {
  response.end("ok");
});

server.listen(3000, "0.0.0.0");
```

## Runtime facts you can inspect

```js
import os from "node:os";

console.log(process.versions.node); // e.g. 24.x
console.log(process.versions.v8);
console.log(os.cpus().length); // cores available to cluster
console.log(process.env.UV_THREADPOOL_SIZE ?? "4"); // default libuv pool size
```

These values are useful in incident reviews: a container limited to one CPU behaves very differently from a machine with sixteen cores, even though the JavaScript looks identical. On Linux, `os.availableParallelism()` respects the CPU affinity mask, so prefer it over `os.cpus().length` when sizing a cluster; neither reflects a Kubernetes CPU quota.

Exposing the numbers from the running process turns a guess into a fact. A guarded internal endpoint is the cheapest version of this:

```ts tab="Express" group="runtime-facts" groupTitle="Expose runtime facts for the on-call review"
import express from "express";
import os from "node:os";
import v8 from "node:v8";

const app = express();

// Internal only: mount behind the admin network or an auth guard.
app.get("/internal/runtime", (_request, response) => {
  const heap = v8.getHeapStatistics();

  response.json({
    node: process.versions.node,
    v8: process.versions.v8,
    uvThreadPoolSize: Number(process.env.UV_THREADPOOL_SIZE ?? 4),
    cores: os.availableParallelism(),
    pid: process.pid,
    heapLimitMb: Math.round(heap.heap_size_limit / 1024 / 1024),
    heapUsedMb: Math.round(heap.used_heap_size / 1024 / 1024),
    rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
  });
});
```

```ts tab="NestJS" group="runtime-facts"
import { Controller, Get, UseGuards } from "@nestjs/common";
import os from "node:os";
import v8 from "node:v8";

@Controller("internal/runtime")
@UseGuards(InternalGuard)
export class RuntimeController {
  @Get()
  snapshot() {
    const heap = v8.getHeapStatistics();

    return {
      node: process.versions.node,
      uvThreadPoolSize: Number(process.env.UV_THREADPOOL_SIZE ?? 4),
      cores: os.availableParallelism(),
      pid: process.pid,
      heapLimitMb: Math.round(heap.heap_size_limit / 1024 / 1024),
      heapUsedMb: Math.round(heap.used_heap_size / 1024 / 1024),
      rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    };
  }
}
```

> [!WARNING]
> `heap_size_limit` is V8's view, not the container's. A 2 GB container with the default heap on a 16 GB host lets V8 grow to roughly 4 GB, so the kernel OOM-kills the process long before V8 runs out. Always set `--max-old-space-size` to about 75 percent of the container limit and leave the rest for native memory, buffers, and the thread pool stacks.

## Production notes

- **Set the heap explicitly.** `NODE_OPTIONS="--max-old-space-size=1536"` for a 2 GB container turns an OOM kill into a fast, logged heap error you can alert on.
- **Set `UV_THREADPOOL_SIZE` before start.** Eight is a common value for I/O-heavy services on four or more cores; going past 2× cores mostly adds context switching.
- **Respect the CPU quota.** Containers report host cores. Use `os.availableParallelism()` and set your CPU limit deliberately; a runtime sized for 16 cores on a 2-core quota produces long event-loop delays, not throughput.
- **Keep the pool for latency, not throughput.** File, DNS, crypto, and zlib work on pool threads compete with each other. A report generator and a login endpoint in the same process share four threads.
- **Drain on `SIGTERM`.** Stop accepting connections, await in-flight requests, then `server.close()`. A process that exits immediately drops requests during every deploy.
- **Ship source maps and a profiler.** `node --cpu-prof --cpu-prof-dir=/tmp` and `node --heap-prof` answer "which layer" faster than any dashboard.
- **Do not put CPU-heavy work in middleware.** Compression, templating, and large serialisation belong in a worker or a precomputed cache.

## Bottlenecks

- **Main-thread saturation.** Event-loop delay p99 above 100 ms with high CPU means JavaScript is the bottleneck. Look for synchronous parsing, regex backtracking, and large object graphs.
- **Thread-pool queueing.** Latency spikes for `fs`, `crypto`, and `zlib` while the event loop delay stays low and CPU stays flat. Node.js does not expose queue depth, so instrument per-operation latency.
- **Heap growth and GC pauses.** Rising RSS with flat traffic, longer GC pauses, and increasing p99 — usually an unbounded cache or a listener leak.
- **File descriptor ceiling.** Every socket and file handle consumes one descriptor. `EMFILE` means `ulimit -n` is the limit, not the loop.
- **Memory bandwidth and page faults.** Copying large buffers between JS and native memory saturates memory bandwidth before CPU.
- **Startup cost.** A large module graph delays readiness and makes autoscaling react slowly; the runtime spends the first seconds parsing and JIT-ing.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Single JavaScript thread | No data races in application code | A CPU-heavy function blocks every request |
| libuv thread pool | File, DNS, and crypto work off the main thread | Pool exhaustion creates latency spikes |
| Event-driven network I/O | High concurrency per process | Backpressure and error handling are your responsibility |
| Native bindings | Access to the operating system | Native addons can crash the process |
| Larger thread pool | More concurrent native work | Context switching and memory per thread |
| Larger V8 heap | Fewer GC cycles, more cached data | Longer pauses and closer to an OOM kill |
| Worker threads | Parallel JavaScript | Serialisation and per-worker heap overhead |
| More processes | Full isolation between tenants | Duplicate module graphs and memory |

## Common mistakes

- **Saying "Node.js is single-threaded."** JavaScript execution is single-threaded; the runtime uses several helper threads and the operating system.
- **Assuming every async operation uses the thread pool.** Network sockets use OS readiness notifications, not a thread per request.
- **Blocking the main thread with CPU work.** A large synchronous loop delays timers, I/O callbacks, and health checks. Move CPU work to a worker thread or another process.
- **Ignoring container CPU limits.** `os.cpus()` can report host cores while the container is restricted, so cluster sizing and worker counts must respect the actual limit.
- **Setting `UV_THREADPOOL_SIZE` at runtime.** By the time your code runs, the pool may already exist; the variable must be in the environment of the process.
- **Blaming the database for pool queueing.** If query latency is fine but handler latency is high, compare native-operation timing before touching SQL.
- **Leaving the heap limit at the host default in a container.** This converts a recoverable heap warning into an OOM kill with no stack trace.
- **Assuming `await` isolates you from the pool.** Awaiting a file read still occupies a pool thread for its duration.

## Metrics to watch

- Event-loop delay p50, p95, and p99 from `perf_hooks.monitorEventLoopDelay`.
- Event-loop utilisation from `performance.eventLoopUtilization()` — above 0.9 on a saturated process.
- CPU throttling counters from the container runtime (`container_cpu_cfs_throttled_seconds_total`), which reveal quota problems that application metrics hide.
- Per-operation latency for `fs`, `crypto`, and `zlib` calls, which is the practical proxy for thread-pool queueing.
- RSS, heap used, heap total, and external memory; alert on RSS growth relative to the container limit.
- GC pause time and frequency per minute.
- Open file descriptors and sockets per process against `ulimit -n`.
- Process start time and restart count, which expose crash loops masked by orchestration retries.

## Key takeaways

- V8 executes JavaScript; libuv schedules asynchronous work; bindings connect the two.
- Node.js achieves concurrency through an event loop, not by running your JavaScript in parallel.
- The thread pool is a shared resource. Saturating it looks like a slow application even when the main thread is idle.
- Knowing which layer owns a task tells you whether to use a promise, a worker, or a separate service.
- Container CPU and memory limits, not host hardware, define the runtime's real capacity.

## Next

Continue with [the event loop and microtasks](/topics/what-is-the-event-loop) to see exactly when each callback runs.
