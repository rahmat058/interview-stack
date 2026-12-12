---
title: Worker threads and clustering
summary: Use worker threads for CPU work and cluster or multiple processes to use every core — including the pool, queue, and shutdown details that keep a CPU-heavy endpoint from taking the API down.
difficulty: advanced
topic: what-are-worker-threads
catalogTracks: [nodejs-javascript]
tags: [node, workers, cluster, scaling, cpu, worker-pool]
objectives:
  - Choose between worker threads, cluster, and separate processes
  - Offload CPU-bound work without blocking requests
  - Scale an HTTP server across CPU cores safely
  - Build a bounded worker pool with timeouts and crash handling
  - Shut down a multi-process service without dropping requests
---

## Overview

`media-api.shop.example.com` serves product images and generates invoice PDFs for a marketplace. It runs eight pods, each on an 8 vCPU node with a single Node.js process and no cluster, because "Kubernetes handles scaling".

Black Friday brought two traffic shapes at once. Interactive requests arrived at 600 per second with a 200 ms budget. A nightly re-index job — 40,000 products, each needing about 400 ms of scoring and text normalisation — started inside the same process because that is where the cron handler lived. Every API request on a pod now queued behind a scoring loop, p99 rose from 190 ms to 3.1 s, and the readiness probe failed, exactly as in the flash-sale incident but for a different reason: the work was correct and asynchronous, it was simply **CPU-bound JavaScript on the only thread available**.

Two separate gaps made it worse. One process per 8-core node used one core for JavaScript, so seven cores sat idle while CPU showed 12 percent. And because the job was in-process, it competed with requests rather than being isolated from them.

The fix used both tools in this lesson. A **worker pool** moved scoring off the request path with a bounded queue and a timeout, and the deployment moved to more replicas rather than in-process clustering, because the orchestrator already provides process-per-core. Knowing when each tool applies is the skill; the mechanisms are small once the boundary is clear.

### Why it matters

A single Node.js process uses one core for JavaScript, even on a 16-core machine. If one request triggers a 300 ms image resize, every other request waits 300 ms. Scaling horizontally with more containers helps, but within a machine you are leaving cores idle.

Interviewers expect you to know the difference between "more async" and "more parallelism." Promises do not create CPU parallelism. `await` on a synchronous function does not yield the CPU; it just wraps a blocking call in a nicer API.

## What worker threads and clustering do — and what they do not do

| They do | Why it matters |
| --- | --- |
| Run JavaScript on more than one thread or process | CPU-bound work stops competing with request handling |
| Use every core of a machine | A 16-core node can serve 16 processes instead of one |
| Share a listening port between cluster workers | One port, many processes, no external load balancer |
| Pass structured data between threads | Objects, typed arrays, and transferable buffers |
| Offer true parallelism for pure computation | Scoring, image encoding, PDF rendering, compression |
| Isolate crashes at the process level | A cluster worker or child process can be restarted |
| Provide per-worker resource limits | `resourceLimits` caps a worker's heap |

| They do not do | What actually does |
| --- | --- |
| Make I/O faster | Concurrency and connection pooling |
| Share memory by default | `SharedArrayBuffer` plus `Atomics`, deliberately |
| Share module state across cluster workers | Nothing; each process has its own heap and sockets |
| Give you a pool, queue, or timeout | You write them, or use a pool library |
| Replace horizontal scaling | More replicas, or an orchestrator that provides them |
| Make a worker cheap to create per request | Worker startup costs tens of milliseconds plus module load |
| Keep a dead worker's in-flight job | You requeue or fail it, with a timeout |
| Fix a memory leak | A leak in a worker is still a leak, now multiplied by pool size |

> [!INFO]
> Worker startup is not free: spawning a worker and loading its module graph typically costs 20-50 ms and a few megabytes of heap. That is why a pool exists. If a task takes 5 ms, moving it to a worker can make it slower; the pool pays off when each task costs tens of milliseconds or more, or when blocking the loop costs more than the task itself.

## Three scaling models

```mermaid title="Where JavaScript executes in each model"
flowchart TD
  subgraph Process["One Node.js process"]
    MAIN[Main thread]
    W1[Worker thread 1]
    W2[Worker thread 2]
    MAIN <-->|postMessage| W1
    MAIN <-->|postMessage| W2
  end
  subgraph Cluster["Cluster across cores"]
    P1[Primary process]
    P2[Worker process 1]
    P3[Worker process 2]
    P1 --> P2
    P1 --> P3
  end
  subgraph Children["Child processes"]
    CP[Main process] -->|spawn| C1[Independent process]
  end
```

| Model | Memory | Communication | Isolation | Best for |
| --- | --- | --- | --- | --- |
| Worker thread | Shared process | `postMessage`, `SharedArrayBuffer` | Weak (same process) | CPU-heavy transforms inside one service |
| Cluster | Separate processes | Primary routes connections | Stronger | Scaling an HTTP server across cores |
| Child process | Separate processes | stdio, IPC, network | Strongest | Untrusted code, different runtimes, crash isolation |

## How it works

A worker thread is a real operating-system thread with its own V8 isolate, its own event loop, and its own heap. It is not a green thread. Two things follow immediately: the main thread and a worker can execute JavaScript at the same instant, and nothing is shared unless you deliberately share it.

Communication is structured clone over a `MessagePort`. Objects are copied, which means the cost is proportional to the payload — a 50 MB array crossing `postMessage` is a 50 MB copy. Two escape hatches exist:

- A **transfer list** moves ownership of an `ArrayBuffer` instead of copying it. The sender's buffer is detached and unusable afterwards, which is why transfers are a one-way door.
- **`SharedArrayBuffer`** plus `Atomics` gives both sides a view of the same bytes. It is the only way to avoid copying, and it reintroduces the synchronisation problems that single-threaded JavaScript normally hides.

`cluster` solves a different problem. The primary process forks worker processes and each of them calls `listen()` on the same port. On Linux the workers typically share the listening socket and the kernel distributes connections (`SCHED_RR`-like behaviour), while on other platforms or with `cluster.schedulingPolicy = cluster.SCHED_NONE` the primary accepts and hands the connection to a worker. Either way, the distribution is per connection: a keep-alive connection stays pinned to the worker that accepted it, which is why per-connection work is uneven even when request counts are even.

```mermaid title="Lifecycle of one job in a worker pool"
sequenceDiagram
  participant H as HTTP handler
  participant Q as Job queue
  participant W as Worker thread
  participant M as Main thread loop
  H->>Q: enqueue scoring job
  Q->>W: postMessage when a worker is idle
  W->>W: run the CPU task off the loop
  W-->>M: message with result
  M-->>H: resolve the promise
  Note over Q,W: the worker returns to the idle list, not to the pool floor
```

## Offloading CPU work

```js title="cpu-worker.mjs"
import { parentPort, workerData } from "node:worker_threads";

function fibonacci(n) {
  return n < 2 ? n : fibonacci(n - 1) + fibonacci(n - 2);
}

parentPort.postMessage(fibonacci(workerData.n));
```

```js title="offload.mjs"
import { Worker } from "node:worker_threads";

export function runCpuTask(n) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./cpu-worker.mjs", import.meta.url), {
      workerData: { n },
    });

    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
    });
  });
}
```

Creating a worker per request is expensive. Production services use a **worker pool** with a queue and a bounded number of workers, usually one per available core minus the main thread. The three tabs below are the module, the pool, and the zero-copy path.

```ts tab="Worker module" group="offload" groupTitle="A pooled CPU task, from worker module to caller"
import { parentPort } from "node:worker_threads";

type Task = { type: "score"; text: string } | { type: "resize"; width: number };

// One long-lived module. Handle one message at a time: a worker is single
// threaded, so a second message waits until this one returns.
parentPort?.on("message", (task: Task) => {
  if (task.type === "score") {
    parentPort?.postMessage({ ok: true, score: scoreText(task.text) });
    return;
  }
  parentPort?.postMessage({ ok: true, width: task.width });
});
```

```ts tab="Bounded pool" group="offload"
import { Worker } from "node:worker_threads";
import { availableParallelism } from "node:os";

type Job = {
  payload: unknown;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

const MAX_QUEUE = 200;
const size = Math.max(1, availableParallelism() - 1);

const queue: Job[] = [];
const idle: Worker[] = [];
const running = new Map<Worker, Job>();

export class QueueFullError extends Error {}

function spawn() {
  const worker = new Worker(new URL("./cpu-worker.mjs", import.meta.url));

  worker.on("message", (result) => settle(worker, null, result));
  worker.on("error", (error) => settle(worker, error));
  // An exit is the only place a replacement is created, so an errored worker
  // cannot be spawned twice.
  worker.on("exit", (code) => onExit(worker, code));

  return worker;
}

for (let index = 0; index < size; index += 1) idle.push(spawn());

function onExit(worker: Worker, code: number) {
  const slot = idle.indexOf(worker);
  if (slot !== -1) idle.splice(slot, 1);

  const job = running.get(worker);
  if (job) {
    // The reply will never arrive; fail the caller instead of hanging.
    running.delete(worker);
    job.reject(new Error(`worker exited with ${code} before replying`));
  }

  idle.push(spawn());
  dispatch();
}

function settle(worker: Worker, error: Error | null, result?: unknown) {
  const job = running.get(worker);
  if (!job) return; // already settled by an earlier event
  running.delete(worker);

  if (error) {
    job.reject(error);
    // Its state is unknown, so stop it; the exit handler spawns the replacement.
    worker.terminate().catch(() => undefined);
    return;
  }

  job.resolve(result);
  idle.push(worker);
  dispatch();
}

function dispatch() {
  while (queue.length > 0 && idle.length > 0) {
    const worker = idle.pop()!;
    const job = queue.shift()!;
    running.set(worker, job);
    worker.postMessage(job.payload);
  }
}

export function run<T>(payload: unknown, timeoutMs = 5_000): Promise<T> {
  if (queue.length >= MAX_QUEUE) {
    // Shedding load is faster and safer than an unbounded memory queue.
    return Promise.reject(new QueueFullError("worker queue full"));
  }

  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("worker task timed out")), timeoutMs);
    queue.push({
      payload,
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value as T);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    dispatch();
  });
}
```

```ts tab="Transfer a buffer" group="offload"
import { Worker } from "node:worker_threads";

const worker = new Worker(new URL("./cpu-worker.mjs", import.meta.url));

const buffer = Buffer.alloc(8 * 1024 * 1024); // 8 MB of pixels

// Transfer, not copy: ownership moves to the worker and `buffer` is detached.
// Sending without the second argument copies 8 MB on the main thread first.
worker.postMessage({ type: "resize", pixels: buffer }, [buffer.buffer]);

console.log(buffer.byteLength); // 0 — the main thread must not touch it again
```

Sharing memory carefully: `postMessage` copies or transfers data. For large buffers, use a transfer list to move ownership without copying. After transfer, the original `buffer` is detached and unusable. Use `SharedArrayBuffer` plus `Atomics` only when you genuinely need shared mutable state; it brings back the synchronization problems that Node.js usually hides.

Two properties of the pool above are worth naming. The timeout rejects the caller but does not cancel the work: the job keeps its worker until the task returns, so a timeout protects latency, not CPU. And `availableParallelism() - 1` deliberately leaves one core for the main thread; a service that is mostly CPU work may prefer a smaller pool to reduce heap pressure, while an I/O-heavy service can afford a larger one.

## Clustering an HTTP server

```js title="cluster-server.mjs"
import cluster from "node:cluster";
import http from "node:http";
import os from "node:os";

if (cluster.isPrimary) {
  const workers = os.availableParallelism?.() ?? os.cpus().length;

  for (let index = 0; index < workers; index += 1) {
    cluster.fork();
  }

  cluster.on("exit", (worker) => {
    console.error(`worker ${worker.process.pid} exited; restarting`);
    cluster.fork();
  });
} else {
  http
    .createServer((request, response) => {
      response.end(`handled by ${process.pid}\n`);
    })
    .listen(3000);
}
```

Cluster workers share the listening port. The operating system or the primary process distributes connections; you do not write a load balancer yourself.

Three production details are missing from that sketch and matter more than the fork loop:

- **Restart budgets.** Restarting every crashed worker immediately turns a bad deploy into a crash loop that pins CPU. Count restarts per minute and stop forking past a threshold.
- **Graceful shutdown.** On `SIGTERM`, stop accepting new connections in every worker, let in-flight requests finish, then exit. The primary should wait for its workers before exiting.
- **Sticky-session expectations.** Even distribution of connections is not even distribution of work; long-lived WebSockets pin to one worker, so route them separately or accept the skew.

The service-level wiring is where most of the real code lives:

```ts tab="Cluster" group="scale" groupTitle="Putting CPU work behind an HTTP API"
import cluster from "node:cluster";
import { availableParallelism } from "node:os";

// In a container with a CPU limit, the quota is the number that matters.
// KEEP_ALIVE connections stay pinned to the worker that accepted them.
const workers = Math.max(1, availableParallelism());

export function startCluster(bootstrap: () => Promise<void>) {
  if (cluster.isPrimary) {
    for (let index = 0; index < workers; index += 1) cluster.fork();

    cluster.on("exit", (worker, code) => {
      console.error(`worker ${worker.process.pid} exited with ${code}`);
      cluster.fork();
    });
    return;
  }

  // Each worker boots the same application on the shared port.
  void bootstrap();
}
```

```ts tab="Express" group="scale"
import express from "express";
import { QueueFullError, run } from "./pool";

const app = express();

app.post("/internal/products/:id/score", async (request, response, next) => {
  try {
    // 400 ms of scoring on a pool thread, not on the request loop.
    const score = await run<number>({ type: "score", text: request.params.id }, 2_000);
    response.json({ id: request.params.id, score });
  } catch (error) {
    if (error instanceof QueueFullError) {
      // Shed load with a retry hint instead of growing the queue.
      response.set("Retry-After", "5").status(503).end();
      return;
    }
    next(error);
  }
});
```

```ts tab="NestJS" group="scale"
import { Controller, Injectable, Post, Param, ServiceUnavailableException } from "@nestjs/common";

@Injectable()
export class ScoringService {
  async score(id: string) {
    try {
      return await run<number>({ type: "score", text: id }, 2_000);
    } catch (error) {
      if (error instanceof QueueFullError) {
        throw new ServiceUnavailableException("scoring queue full");
      }
      throw error;
    }
  }
}

@Controller("internal/products")
export class ScoringController {
  constructor(private readonly scoring: ScoringService) {}

  @Post(":id/score")
  async score(@Param("id") id: string) {
    return { id, score: await this.scoring.score(id) };
  }
}
```

> [!WARNING]
> A worker pool is not a queue with infinite capacity. Without `MAX_QUEUE` and a per-task timeout, a worker pool converts a CPU problem into a memory problem: jobs accumulate in an array, latency grows without bound, and the process dies holding work nobody will receive. Bound the queue, time out the task, and return `503` early.

## Production notes

- Size the worker pool from actual CPU limits, not host core count. Containers often report more cores than their quota.
- Add timeouts and cancellation. A stuck worker should not hold an HTTP request open forever.
- Set a queue limit; rejecting work with `503` is safer than unbounded memory growth.
- Handle worker crashes and restarts. Log the exit code and keep a restart budget to avoid crash loops.
- Graceful shutdown: stop accepting connections, finish in-flight requests, then terminate workers.
- Prefer separate services for workloads with different scaling profiles (for example, image processing versus API traffic).
- Prefer orchestrator replicas over in-process `cluster` when the orchestrator already schedules one container per core. `cluster` is the tool for a single VM, a bare-metal host, or a legacy deployment.
- Give workers their own memory limits with `new Worker(url, { resourceLimits: { maxOldGenerationSizeMb: 512 } })`, so one runaway task fails a worker instead of the host.
- `worker.unref()` lets a process exit while idle workers exist; without it, a CLI script hangs after the work is done.
- Keep messages small. Every `postMessage` payload is structured-cloned on both sides; batch records into typed arrays and transfer them.
- Log the pool's queue depth and wait time. They are the two numbers that explain a latency spike during a batch job.

## Bottlenecks

- **Serialization cost.** Copying large payloads into and out of workers can exceed the work the worker performs. Transfer buffers or batch the messages.
- **Worker startup churn.** Spawning per request adds 20-50 ms of latency and GC pressure; a pool amortises it.
- **A single hot worker.** Round-robin assignment plus variable task durations produces tail latency; keep a queue and dispatch to whoever is idle.
- **Main-thread copy-in.** Building the message object, `JSON.stringify`, and allocating buffers all happen on the main thread, so a "background" job can still block the loop on the way in.
- **Cluster port contention.** Thousands of short-lived connections from many processes create accept-queue contention (`SYN` backlog, dropped connections) that looks like network loss.
- **Uneven connection distribution.** Keep-alive clients pin to one worker; a few heavy clients can load one process far above the others.
- **Heap multiplication.** Each worker has its own V8 heap; eight workers at 1.5 GB on a 8 GB node is an OOM kill waiting for peak traffic.
- **Failover without state.** Cluster workers do not share in-memory sessions, so a restart logs users out unless state lives in Redis or a signed cookie.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Worker threads | CPU parallelism with shared process memory | Serialization, pool management |
| Cluster | Uses all cores with minimal code | Multiple heaps, harder shared state |
| One container per core | Simple orchestration model | More network hops and memory overhead |
| SharedArrayBuffer | No-copy data sharing | Locking and cache contention |
| One long-lived worker | No startup cost per task | A crashed worker loses its queued work |
| Worker per request | Perfect isolation | Startup cost dominates short tasks |
| Bounded queue with 503 | Predictable latency under overload | Some work is rejected |
| Larger pool than cores | More concurrency for I/O-bound tasks | Context switching and heap pressure |

## Common mistakes

- Using `Promise.all` to "parallelize" CPU work. It only interleaves scheduling.
- Forking a worker per request and calling it scalable.
- Ignoring `error` and `exit` events, leaving requests hanging.
- Assuming cluster workers share module-level state. Each process has its own memory and sockets.
- Restarting crashed workers forever without a backoff or budget.
- Sending an 8 MB buffer without a transfer list and wondering why the main thread is busy.
- Attaching a one-shot `message` listener per request to a shared worker, so two concurrent calls consume each other's replies.
- Creating a pool sized by `os.cpus().length` inside a two-core container.
- Forgetting that a worker's 400 ms task still competes for memory bandwidth with the main thread.

## Metrics to watch

- Worker pool queue depth and enqueue-to-start wait, the leading indicator of a CPU backlog.
- Task duration p50, p95, and p99 per task type, plus timeout counts.
- Worker restarts, exit codes, and `terminate()` calls per minute.
- CPU usage per process across cluster workers, which exposes distribution skew.
- Event-loop delay per process, which should stay flat if CPU work is truly offloaded.
- Per-worker heap usage against `resourceLimits`, and RSS against the container limit.
- `503` responses from queue-full rejection, kept separate from other 5xx causes.
- Requests in flight per worker during a batch job, to confirm the isolation worked.
- Container CPU throttling, which affects every worker and thread identically.

## Key takeaways

- Worker threads make CPU work parallel inside one process.
- Cluster uses multiple processes to use multiple cores.
- Both require lifecycle management: pools, timeouts, shutdown, and crash handling.
- Async programming solves waiting; workers and processes solve computation.
- Bounded queues and per-task timeouts are what separate a pool from a memory leak.

## Next

Move on to [Express fundamentals](/topics/what-is-express-js-and-why-do-we-use-it) to see how the runtime is used to build HTTP APIs.
