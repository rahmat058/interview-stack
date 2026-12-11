---
title: Node.js runtime architecture
summary: How V8, libuv, and the Node.js bindings cooperate to run JavaScript and asynchronous I/O.
difficulty: beginner
topic: what-is-node-js-and-how-does-it-work-internally
catalogTracks: [nodejs-javascript]
tags: [node, runtime, v8, libuv]
objectives:
  - Separate what V8 executes from what libuv schedules
  - Trace how a JavaScript call reaches an operating-system API
  - Explain why Node.js is called single-threaded even though it uses threads
---

## Overview

Node.js is not a programming language and it is not a virtual machine. It is a **runtime** that combines Google's V8 JavaScript engine with a set of native libraries, the most important of which is **libuv**. Your JavaScript executes on a single main thread inside V8, while operating-system work such as file reads, DNS lookups, and cryptography is delegated to the operating system or to libuv's thread pool.

The result is a runtime where JavaScript code runs one statement at a time without races, but a single process can still keep thousands of network requests in flight.

## Why it matters

Every Node.js performance and correctness question eventually lands on the same boundary: **which part of the runtime is doing the work?**

- If V8 is busy, the event loop cannot advance, and every request waits.
- If libuv's thread pool is saturated, asynchronous file and crypto operations queue up behind each other.
- If a callback throws, the error propagates through the same runtime that is serving other requests.

Understanding the architecture is what lets you choose between a promise, a worker thread, a child process, or a separate service.

## How the runtime fits together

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

### V8: parse, compile, execute, collect

V8 turns JavaScript into machine code and runs it. It also owns the heap and garbage collection. Everything you write in a `.js` or `.ts` file — promise callbacks, `Array.map`, `JSON.parse` — executes inside V8 on the main thread.

V8 does **not** know how to read a file or open a socket. It only exposes the JavaScript language and a set of embedder APIs that Node.js binds to native code.

### libuv: the event loop and the thread pool

libuv provides the event loop that you hear about in every Node.js interview. It also provides a small thread pool (four threads by default) used for operations that cannot be performed non-blockingly or that are expensive enough to offload:

- file system operations
- DNS resolution (`dns.lookup`)
- cryptography (`crypto.pbkdf2`, `crypto.randomBytes`, some TLS work)
- compression (`zlib`)

Network I/O is different: libuv registers sockets with the operating system's readiness mechanism (epoll on Linux, kqueue on macOS, IOCP on Windows) and avoids a thread per connection.

### Bindings: the bridge

Node.js ships C++ bindings that expose native capabilities to JavaScript. For example, `fs.readFile` eventually calls into a native binding that submits work to libuv. When the work completes, libuv queues a callback, and the event loop hands it back to V8.

This is why the call stack empties before your callback runs: the JavaScript frame that called `fs.readFile` has already returned.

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

1. The file read is submitted to libuv and does not block the main thread.
2. The promise callback is a microtask, so it runs before libuv gets another turn, even if the file read is already complete.

> [!NOTE]
> The exact ordering of the I/O callback and the timer can vary with timing. The stable rule is that all microtasks drain before the next event-loop phase.

## Runtime facts you can inspect

```js
import os from "node:os";

console.log(process.versions.node); // e.g. 24.x
console.log(process.versions.v8);
console.log(os.cpus().length); // cores available to cluster
console.log(process.env.UV_THREADPOOL_SIZE ?? "4"); // default libuv pool size
```

These values are useful in incident reviews: a container limited to one CPU behaves very differently from a machine with sixteen cores, even though the JavaScript looks identical.

## Trade-offs

| Decision | Benefit | Cost |
| --- | --- | --- |
| Single JavaScript thread | No data races in application code | A CPU-heavy function blocks every request |
| libuv thread pool | File, DNS, and crypto work off the main thread | Pool exhaustion creates latency spikes |
| Event-driven network I/O | High concurrency per process | Backpressure and error handling are your responsibility |
| Native bindings | Access to the operating system | Native addons can crash the process |

## Common mistakes

- **Saying "Node.js is single-threaded."** JavaScript execution is single-threaded; the runtime uses several helper threads and the operating system.
- **Assuming every async operation uses the thread pool.** Network sockets use OS readiness notifications, not a thread per request.
- **Blocking the main thread with CPU work.** A large synchronous loop delays timers, I/O callbacks, and health checks. Move CPU work to a worker thread or another process.
- **Ignoring container CPU limits.** `os.cpus()` can report host cores while the container is restricted, so cluster sizing and worker counts must respect the actual limit.

## Key takeaways

- V8 executes JavaScript; libuv schedules asynchronous work; bindings connect the two.
- Node.js achieves concurrency through an event loop, not by running your JavaScript in parallel.
- The thread pool is a shared resource. Saturating it looks like a slow application even when the main thread is idle.
- Knowing which layer owns a task tells you whether to use a promise, a worker, or a separate service.

## Next

Continue with [the event loop and microtasks](/topics/what-is-the-event-loop) to see exactly when each callback runs.
