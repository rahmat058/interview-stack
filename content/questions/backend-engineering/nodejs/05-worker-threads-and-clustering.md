---
lesson: worker-threads-and-clustering
---

## When should you use worker_threads vs cluster?

**Difficulty:** advanced
**Tags:** node, workers, cluster, scaling

**Options**
- [x] Worker threads move CPU-heavy work off the main thread inside one process; cluster or multiple processes scale an HTTP server across cores with separate event loops and memory.
- [ ] Worker threads fork entire processes; cluster creates threads inside one process.
- [ ] Cluster shares memory between processes; worker threads cannot share data.
- [ ] Use cluster for CPU-heavy image processing and worker threads only for HTTP servers.

**Short answer**
Use worker threads to move CPU-heavy work off the main thread inside one process. Use cluster or multiple processes to scale an HTTP server across CPU cores with separate event loops and memory.

**Detailed answer**
A worker thread shares the process but has its own JavaScript isolate and event loop. It is a good fit for image processing, parsing, compression, and other CPU-bound transforms triggered by requests. Communication uses `postMessage`, and large buffers can be transferred rather than copied.

Cluster forks processes. Each worker process has its own heap, event loop, and module state, and they can share a listening port. This fits stateless HTTP services that need all cores and want crash isolation.

**Follow-up questions**
1. Why does request-scoped state become harder with cluster?
2. When would a separate service be better than a worker thread?
3. What happens to in-flight work when a cluster worker crashes?

**Common mistakes**
- Using cluster to share in-memory caches.
- Using worker threads for I/O-bound work that async APIs already handle.
- Forking a new worker per request.

## How do worker threads communicate?

**Difficulty:** intermediate
**Tags:** node, workers, message-passing

**Options**
- [x] `postMessage` with structured cloning, optional transfer lists, and `SharedArrayBuffer` plus `Atomics` for true shared memory.
- [ ] Direct access to the main thread's variables and closures.
- [ ] Only through files on disk.
- [ ] Through `process.env`, which is shared between threads.

**Short answer**
Through `postMessage` with structured cloning, with optional transfer lists for ownership moves and `SharedArrayBuffer` plus `Atomics` for true shared memory.

**Detailed answer**
`worker.postMessage(value)` copies or transfers data depending on the transfer list. Transferring an `ArrayBuffer` moves ownership without copying, but the original becomes detached. `SharedArrayBuffer` allows multiple threads to read and write the same memory, which requires synchronization with `Atomics` and is easy to get wrong.

Worker lifecycle events (`message`, `error`, `exit`) are part of the protocol. A production pool needs timeouts, cancellation, and restart handling.

**Follow-up questions**
1. What happens to the source buffer after it is transferred?
2. Why is shared memory harder to reason about than message passing?
3. How would you implement a worker pool with a bounded queue?

**Common mistakes**
- Using a transferred buffer after sending it.
- Ignoring `error` and `exit` events.
- Sending huge objects repeatedly instead of transferring buffers.

## Why is creating a worker per request a bad idea?

**Difficulty:** beginner
**Tags:** node, workers, performance

**Options**
- [x] Worker startup allocates a new isolate and thread, which is expensive and unbounded under load; use a bounded worker pool.
- [ ] It is recommended, because one worker per request gives perfect isolation.
- [ ] It is cheap, because worker threads share the main isolate.
- [ ] It is required to avoid blocking; pools do not help.

**Short answer**
Worker startup allocates a new isolate and thread, which is expensive and unbounded under load. A pool with a bounded queue is cheaper and protects the process from overload.

**Detailed answer**
Spawning a worker can take milliseconds and significant memory. If each request creates one, a traffic spike creates hundreds of threads, increases context switching, and may exhaust memory before the work completes.

A worker pool keeps a fixed number of workers, reuses them, and queues or rejects work when saturated. Rejection with a clear overload response is safer than unbounded growth.

**Follow-up questions**
1. How do you size a worker pool?
2. What should happen when the pool queue is full?
3. How do you cancel a long-running task?

**Common mistakes**
- Treating worker creation as free.
- Leaving workers alive after a task fails.
- Using an unbounded queue to avoid rejecting requests.
