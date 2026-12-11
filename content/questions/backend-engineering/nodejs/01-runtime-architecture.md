---
lesson: runtime-architecture
---

## Is Node.js single-threaded?

**Difficulty:** beginner
**Tags:** node, runtime, threads

**Options**
- [x] JavaScript runs on one main thread, but the process uses libuv's thread pool and OS readiness for I/O.
- [ ] The entire Node.js process uses exactly one thread for everything.
- [ ] Node.js runs every request on its own thread, like a traditional threaded server.
- [ ] Node.js uses multiple JavaScript threads by default and shares variables between them.

**Short answer**
Your JavaScript runs on one main thread, but the Node.js process is not single-threaded. libuv uses a thread pool for file system, DNS, and crypto work, and the operating system handles network readiness.

**Detailed answer**
V8 executes JavaScript on the main thread, which is why application code does not need locks for ordinary variables. The runtime still uses multiple threads: libuv's default thread pool has four threads for operations such as `fs`, `dns.lookup`, and `crypto.pbkdf2`, and V8 has background threads for compilation and garbage collection. Network I/O is handled through OS readiness notifications rather than one thread per connection.

The practical consequence is that CPU-bound JavaScript blocks everything, while blocking native work can still exhaust the thread pool.

**Follow-up questions**
1. Which operations use libuv's thread pool, and which do not?
2. What happens when all four thread-pool slots are busy?
3. How do worker threads differ from the libuv pool?

**Common mistakes**
- Claiming Node.js cannot use multiple cores at all.
- Confusing async I/O with parallel JavaScript execution.
- Assuming `UV_THREADPOOL_SIZE` changes the number of JavaScript threads.

## What does V8 do versus libuv?

**Difficulty:** intermediate
**Tags:** node, v8, libuv

**Options**
- [x] V8 parses, compiles, executes, and garbage-collects JavaScript; libuv provides the event loop and async I/O primitives.
- [ ] V8 provides the event loop and file system; libuv executes JavaScript.
- [ ] Both are JavaScript engines; Node.js chooses one at startup.
- [ ] libuv compiles JavaScript, and V8 schedules timers.

**Short answer**
V8 parses, compiles, executes, and garbage-collects JavaScript. libuv provides the event loop, timers, and cross-platform asynchronous I/O primitives; Node.js bindings connect them.

**Detailed answer**
When you call `fs.readFile`, the JavaScript frame calls a Node.js binding, which submits work to libuv. libuv either performs the work on its thread pool or registers the operation with the operating system. When the operation completes, libuv queues a callback and the event loop eventually returns it to V8 for execution.

V8 itself has no concept of files, sockets, or timers. Those are embedder capabilities exposed by Node.js.

**Follow-up questions**
1. At which point does the call stack clear before an I/O callback runs?
2. Why does `JSON.parse` block the event loop but a network read does not?
3. What role do native addons play in this layering?

**Common mistakes**
- Saying libuv executes JavaScript.
- Assuming V8 schedules timers.
- Forgetting that completed I/O callbacks still run on the main thread.

## When should CPU-bound work move out of the main Node.js thread?

**Difficulty:** intermediate
**Tags:** node, workers, cpu

**Options**
- [x] When work runs for more than a few milliseconds and delays timers, I/O callbacks, or health checks; move it to a worker or separate service.
- [ ] Whenever a function is marked `async`, because async functions always run off-thread.
- [ ] Only when the work performs network requests.
- [ ] Never; the event loop automatically parallelizes CPU work.

**Short answer**
When the work can run for more than a few milliseconds and would delay timers, I/O callbacks, or health checks. Move it to a worker thread or a separate service.

**Detailed answer**
Async APIs solve waiting, not computation. A synchronous compression, image resize, or large parse still occupies the single JavaScript thread, so every request waits behind it. Worker threads provide real parallelism inside the process; separate services provide stronger isolation and independent scaling.

The decision is about latency and isolation, not code style. Measure event-loop delay and CPU time before choosing a pool size.

**Follow-up questions**
1. Why does `Promise.all` not parallelize CPU work?
2. When is a separate service better than a worker thread?
3. How would you bound a worker queue?

**Common mistakes**
- Wrapping synchronous work in a promise and calling it non-blocking.
- Creating a worker per request.
- Moving I/O-bound work to workers instead of using async APIs.
