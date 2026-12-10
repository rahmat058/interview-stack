---
title: Worker threads and clustering
summary: Use worker threads for CPU work and cluster or multiple processes to use every core.
difficulty: advanced
topic: what-are-worker-threads
catalogTracks: [nodejs-javascript]
tags: [node, workers, cluster, scaling, cpu]
objectives:
  - Choose between worker threads, cluster, and separate processes
  - Offload CPU-bound work without blocking requests
  - Scale an HTTP server across CPU cores safely
---

## Overview

Node.js runs JavaScript on one thread per process. That is excellent for I/O-bound servers and painful for CPU-bound work. Two built-in tools address the gap:

- **`worker_threads`** runs JavaScript in parallel threads inside one process, with message passing and optional shared memory.
- **`cluster`** forks multiple processes that share a server port, giving each process its own event loop and memory space.

They solve different problems. Worker threads reduce main-thread blocking; clustering adds process-level concurrency and isolation.

## Why it matters

A single Node.js process uses one core for JavaScript, even on a 16-core machine. If one request triggers a 300 ms image resize, every other request waits 300 ms. Scaling horizontally with more containers helps, but within a machine you are leaving cores idle.

Interviewers expect you to know the difference between "more async" and "more parallelism." Promises do not create CPU parallelism.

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

Creating a worker per request is expensive. Production services use a **worker pool** with a queue and a bounded number of workers, usually one per available core minus the main thread.

### Sharing memory carefully

`postMessage` copies or transfers data. For large buffers, use a transfer list to move ownership without copying:

```js
worker.postMessage(buffer, [buffer]);
```

After transfer, the original `buffer` is detached and unusable. Use `SharedArrayBuffer` plus `Atomics` only when you genuinely need shared mutable state; it brings back the synchronization problems that Node.js usually hides.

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

## Production notes

- Size the worker pool from actual CPU limits, not host core count. Containers often report more cores than their quota.
- Add timeouts and cancellation. A stuck worker should not hold an HTTP request open forever.
- Set a queue limit; rejecting work with `503` is safer than unbounded memory growth.
- Handle worker crashes and restarts. Log the exit code and keep a restart budget to avoid crash loops.
- Graceful shutdown: stop accepting connections, finish in-flight requests, then terminate workers.
- Prefer separate services for workloads with different scaling profiles (for example, image processing versus API traffic).

## Trade-offs

| Decision | Benefit | Cost |
| --- | --- | --- |
| Worker threads | CPU parallelism with shared process memory | Serialization, pool management |
| Cluster | Uses all cores with minimal code | Multiple heaps, harder shared state |
| One container per core | Simple orchestration model | More network hops and memory overhead |
| SharedArrayBuffer | No-copy data sharing | Locking and cache contention |

## Common mistakes

- Using `Promise.all` to "parallelize" CPU work. It only interleaves scheduling.
- Forking a worker per request and calling it scalable.
- Ignoring `error` and `exit` events, leaving requests hanging.
- Assuming cluster workers share module-level state. Each process has its own memory and sockets.
- Restarting crashed workers forever without a backoff or budget.

## Key takeaways

- Worker threads make CPU work parallel inside one process.
- Cluster uses multiple processes to use multiple cores.
- Both require lifecycle management: pools, timeouts, shutdown, and crash handling.
- Async programming solves waiting; workers and processes solve computation.

## Next

Move on to [Express fundamentals](/topics/what-is-express-js-and-why-do-we-use-it) to see how the runtime is used to build HTTP APIs.
