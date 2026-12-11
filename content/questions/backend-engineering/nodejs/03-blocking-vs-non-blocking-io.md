---
lesson: blocking-vs-non-blocking-io
---

## Which Node.js operations use libuv's thread pool?

**Difficulty:** intermediate
**Tags:** node, libuv, thread-pool

**Options**
- [x] File system operations, `dns.lookup`, CPU-heavy crypto, and compression; network I/O uses OS readiness instead.
- [ ] Every asynchronous API, including network sockets and HTTP requests.
- [ ] Only network sockets, because files are synchronous.
- [ ] Only `fetch` and database drivers.

**Short answer**
File system operations, `dns.lookup`, CPU-heavy crypto such as `pbkdf2`, and compression via `zlib`. Network I/O uses operating-system readiness instead.

**Detailed answer**
libuv's pool exists for work that is blocking or expensive but does not map cleanly to socket readiness. Reading and writing files, resolving DNS names through the system resolver, deriving keys, and compressing data are typical examples. The default pool size is four threads.

Network sockets are registered with epoll, kqueue, or IOCP. The operating system reports readiness, so a server can hold thousands of connections without a thread per connection.

**Follow-up questions**
1. Why does `dns.lookup` use the pool while `fetch` does not?
2. What does `UV_THREADPOOL_SIZE` change?
3. Which operation would you expect to starve a password-hashing endpoint?

**Common mistakes**
- Saying every asynchronous operation uses the pool.
- Believing the pool makes CPU-bound work free.
- Setting the pool size larger than the available CPU without measuring.

## What happens when libuv's thread pool is saturated?

**Difficulty:** advanced
**Tags:** node, thread-pool, latency

**Options**
- [x] New native work queues behind busy threads; JavaScript stays responsive but file, DNS, crypto, and compression latency rises.
- [ ] The event loop stops accepting JavaScript callbacks until a thread frees up.
- [ ] Node.js automatically creates more threads to keep latency flat.
- [ ] The process crashes immediately when the pool is full.

**Short answer**
New native work queues behind the busy threads. The event loop remains responsive for JavaScript, but file, DNS, crypto, and compression operations wait, so request latency rises.

**Detailed answer**
Each pool request takes a slot until it completes. With four slots and eight simultaneous password hashes, four hashes wait. Under sustained load the queue grows, latency compounds, and timeouts appear even though CPU may not be fully utilized.

The symptom is often misleading: event-loop delay is normal, CPU is moderate, and yet dependent operations are slow. Per-operation latency metrics reveal the queueing.

**Follow-up questions**
1. How would you detect pool starvation without direct queue metrics?
2. Why can adding more pool threads make things worse?
3. How do worker threads differ from pool threads?

**Common mistakes**
- Blaming the event loop for every latency spike.
- Increasing concurrency on an already saturated pool.
- Ignoring DNS and crypto when profiling.

## Is await enough to make CPU work non-blocking?

**Difficulty:** beginner
**Tags:** node, async, cpu

**Options**
- [x] No; `await` yields only while waiting for a promise, and synchronous computation still blocks the main thread.
- [ ] Yes; any `async` function runs on a worker thread.
- [ ] Yes; `await` automatically moves computation to libuv's pool.
- [ ] No, but `Promise.all` makes CPU work parallel.

**Short answer**
No. `await` only yields while waiting for a promise. If the awaited work is synchronous computation, the main thread is still blocked for its duration.

**Detailed answer**
`await somePromise` suspends the async function and lets the event loop run other callbacks until the promise settles. But `await Promise.resolve(expensiveLoop())` still runs `expensiveLoop()` synchronously before the promise exists. The CPU work blocks the thread exactly as it would without `await`.

To make CPU work non-blocking, move it to a worker thread, split it into chunks with explicit yields, or run it in a separate service.

**Follow-up questions**
1. What is the difference between I/O concurrency and CPU parallelism?
2. How can chunking a large computation help?
3. When is a worker thread preferable to chunking?

**Common mistakes**
- Marking a handler `async` and assuming it cannot block.
- Using `Promise.all` for CPU work and calling it parallel.
- Forgetting that JSON serialization of huge payloads is CPU work too.
