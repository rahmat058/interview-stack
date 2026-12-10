---
title: Streams and buffers
summary: Process large data incrementally with Node.js streams, backpressure, and bounded buffers.
difficulty: intermediate
topic: what-are-streams-and-buffers
catalogTracks: [nodejs-javascript]
tags: [node, streams, buffers, backpressure]
objectives:
  - Explain the difference between a buffer and a stream
  - Build a pipeline with backpressure and error handling
  - Know when streams are the wrong abstraction
---

## Overview

A **buffer** is a fixed chunk of binary data in memory. A **stream** is an interface for moving data in chunks over time. Buffers are the unit; streams are the flow.

Node.js uses streams for files, HTTP requests and responses, compression, encryption, and child-process pipes. They are how the runtime handles data that is larger than a comfortable in-memory allocation.

## Why it matters

`readFile` loads the entire file into memory. For a 2 GB upload or a 50 GB log archive, that is an outage waiting to happen. Streams keep memory bounded by processing a chunk at a time and applying **backpressure** when the destination is slower than the source.

Streams also compose: a read stream can feed a transform, which feeds a write stream, with errors and cleanup handled in one place.

## Buffers

```js title="buffers.mjs"
import { Buffer } from "node:buffer";

const fromString = Buffer.from("hello", "utf8");
const allocated = Buffer.alloc(4); // zero-filled
const unsafe = Buffer.allocUnsafe(4); // fast, may contain old bytes

console.log(fromString.toString("base64"));
console.log(allocated);
console.log(unsafe.length);
```

Key facts:

- `Buffer` extends `Uint8Array`.
- `Buffer.from` copies data; `Buffer.allocUnsafe` does not zero memory and must be filled before use.
- `buffer.toString("utf8")` decodes; arbitrary binary data should stay as bytes.
- A `Uint8Array` and a `Buffer` can usually be used interchangeably at APIs that accept binary data.

## Streams

```mermaid title="A three-stage pipeline with backpressure"
flowchart LR
  SOURCE[Readable source] --> T1[Transform 1]
  T1 --> T2[Transform 2]
  T2 --> SINK[Writable sink]
  SINK -. "buffer full" .-> T2
  T2 -. "pause" .-> SOURCE
```

The dashed path is backpressure: when the writable side's internal buffer is full, it signals the readable side to pause instead of buffering without limit.

### The four stream types

| Type | Role | Example |
| --- | --- | --- |
| Readable | Produces chunks | `fs.createReadStream`, HTTP request |
| Writable | Consumes chunks | `fs.createWriteStream`, HTTP response |
| Duplex | Both, independent sides | TCP socket |
| Transform | Duplex that rewrites chunks | `zlib.createGzip`, custom parser |

### A complete pipeline

```ts title="compress.ts"
import { createGzip } from "node:zlib";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";

await pipeline(
  createReadStream("access.log"),
  createGzip(),
  createWriteStream("access.log.gz")
);
```

`pipeline` is the important API. It:

1. connects the streams,
2. propagates errors backwards,
3. destroys every stage when one fails,
4. resolves when the destination finishes.

Using `.pipe()` alone does not forward errors reliably and can leak descriptors.

### A custom transform with backpressure

```ts title="line-splitter.ts"
import { Transform } from "node:stream";

class LineSplitter extends Transform {
  #remainder = "";

  _transform(chunk: Buffer, _encoding: BufferEncoding, callback: () => void) {
    const text = this.#remainder + chunk.toString("utf8");
    const lines = text.split("\n");
    this.#remainder = lines.pop() ?? "";

    for (const line of lines) {
      this.push(`${line}\n`);
    }
    callback();
  }

  _flush(callback: () => void) {
    if (this.#remainder) this.push(`${this.#remainder}\n`);
    callback();
  }
}
```

Do not call `this.push` in an unbounded loop without checking the return value. If `push` returns `false`, stop producing until `_read` is called again. `pipeline` handles much of this for built-in streams; custom producers must cooperate.

## Streaming HTTP

```ts title="download.ts"
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";

export async function sendFile(response: ServerResponse, path: string) {
  response.setHeader("Content-Type", "application/octet-stream");
  await pipeline(createReadStream(path), response);
}
```

Streaming a response does not make the disk faster. It does keep memory flat and lets the client start receiving bytes before the file is fully read.

## Production notes

- Prefer `pipeline` over manual `.pipe()` chains.
- Set explicit limits on upload streams and parsers. A stream is still an attack surface if you buffer each chunk indefinitely.
- Handle `error` on every stage; a destroyed source does not automatically stop a custom sink.
- Set `highWaterMark` for workloads where the default 64 KB (16 KB for object mode) is too small or too large.
- Avoid object-mode streams for high-volume data; per-object overhead dominates.
- When a request is aborted, destroy the pipeline so file descriptors and sockets are released.

## Trade-offs

| Approach | Memory | Complexity | Best for |
| --- | --- | --- | --- |
| Read whole file | O(file size) | Low | Small files, startup config |
| Stream pipeline | O(buffer size) | Medium | Large files, uploads, proxies |
| Object-mode stream | O(chunk count) | Higher | Event-like records at low volume |
| Worker + stream | O(buffer size) | High | CPU-heavy transforms |

## Common mistakes

- Calling a stream "non-blocking" in a way that implies zero CPU cost. Transform functions still run on the main thread unless offloaded.
- Ignoring `push()` backpressure in custom transforms.
- Using `.pipe()` and forgetting that errors do not propagate to the destination.
- Assuming the last chunk is a complete record. Chunk boundaries do not align with lines, JSON documents, or messages.
- Keeping a reference to every chunk, which defeats the purpose of streaming.

## Key takeaways

- Buffers hold bytes; streams move bytes over time.
- Backpressure is the mechanism that keeps memory bounded.
- `pipeline` is the default composition API.
- Chunk boundaries are arbitrary; parsing requires explicit framing.

## Next

Continue with [worker threads and clustering](/topics/what-are-worker-threads) when a stream's transform is CPU-bound, or revisit [blocking vs non-blocking I/O](/topics/what-is-blocking-vs-non-blocking-i-o) for the thread-pool boundary.
