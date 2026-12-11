---
lesson: streams-and-buffers
---

## What is backpressure, and how do streams apply it?

**Difficulty:** intermediate
**Tags:** node, streams, backpressure

**Options**
- [x] A signal that the consumer is slower than the producer; streams pause reads or buffer a bounded amount until the destination catches up.
- [ ] A way to make every stream write synchronous.
- [ ] The process of increasing `highWaterMark` until memory is exhausted.
- [ ] A network protocol that only applies to HTTP responses.

**Short answer**
Backpressure is the signal that a consumer is slower than a producer. Streams apply it by pausing reads or buffering a bounded amount until the destination catches up.

**Detailed answer**
Every stream has an internal buffer measured in bytes or objects (`highWaterMark`). When a writable's buffer is full, `write()` returns `false` and the readable side is asked to pause. A custom transform cooperates by checking the return value of `push()` and waiting for `_read` before producing more.

Without backpressure, a fast producer and slow consumer accumulate data in memory until the process crashes.

**Follow-up questions**
1. What does `highWaterMark` control?
2. What should a custom `_transform` do when `push()` returns `false`?
3. How does `pipeline()` handle backpressure across stages?

**Common mistakes**
- Ignoring the return value of `write()` or `push()`.
- Calling a stream "non-blocking" and assuming memory is bounded automatically.
- Setting a huge `highWaterMark` to avoid pausing.

## Why should you use pipeline() instead of pipe()?

**Difficulty:** beginner
**Tags:** node, streams, errors

**Options**
- [x] `pipeline()` propagates errors, destroys all stages on failure, and resolves when the destination finishes; `pipe()` does not forward errors reliably.
- [ ] `pipe()` propagates errors and cleans up all stages; `pipeline()` only forwards data.
- [ ] They behave identically, but `pipeline()` is only for object-mode streams.
- [ ] `pipeline()` is synchronous and cannot be awaited.

**Short answer**
`pipeline()` propagates errors, destroys all stages when one fails, and resolves when the destination finishes. `pipe()` does not forward errors reliably and can leak resources.

**Detailed answer**
With plain `.pipe()`, an error on the source does not automatically destroy the destination, and an error on the destination does not always stop the source. Listeners must be attached manually and cleanup is easy to get wrong.

The promise version, `stream/promises` `pipeline`, makes the whole chain a single awaitable operation with correct teardown. Use it for files, compression, encryption, and HTTP responses.

**Follow-up questions**
1. What happens to the other stages when the middle transform throws?
2. Does `pipeline` apply to object-mode streams?
3. How do you handle a client aborting a streamed response?

**Common mistakes**
- Using `.pipe()` and forgetting error handlers.
- Not awaiting the pipeline, so callers think the write is complete.
- Leaving file descriptors open after an error.

## Buffers vs streams: when would you choose each?

**Difficulty:** beginner
**Tags:** node, buffers, streams

**Options**
- [x] Buffers hold finite data already in memory; streams process data incrementally and keep memory bounded.
- [ ] Buffers are for large files; streams are only for small fixed values.
- [ ] Streams load the entire payload before processing; buffers process chunks.
- [ ] They are interchangeable; buffers are just a stream implementation.

**Short answer**
Buffers are for finite binary values already in memory. Streams are for data that should be processed incrementally, especially when it is large or arrives over time.

**Detailed answer**
A buffer is a contiguous byte array. It is the right tool for a small file, a hash digest, an image thumbnail, or a protocol frame. A stream is an interface over a sequence of chunks; it keeps memory bounded and lets processing begin before all data arrives.

If the data is small and you need random access, buffer it. If it is large, unbounded, or produced/consumed gradually, stream it. Do not accumulate every stream chunk into an array unless you explicitly need the whole payload.

**Follow-up questions**
1. How does a `Buffer` relate to `Uint8Array`?
2. When is `Buffer.allocUnsafe` appropriate?
3. Why can chunk boundaries break a line-based parser?

**Common mistakes**
- Treating a stream chunk as a complete message.
- Using `readFile` for user uploads.
- Forgetting that object-mode streams count objects, not bytes, for backpressure.
