---
title: Streams and buffers
summary: Process large data incrementally with Node.js streams, backpressure, and bounded buffers — and why a 3.8 GB CSV import killed three pods while the event loop looked healthy.
difficulty: intermediate
topic: what-are-streams-and-buffers
catalogTracks: [nodejs-javascript]
tags: [node, streams, buffers, backpressure, memory, http, csv]
objectives:
  - Explain the difference between a buffer and a stream
  - Build a pipeline with backpressure and error handling
  - Frame messages correctly when chunk boundaries are arbitrary
  - Stream request and response bodies without buffering
  - Know when streams are the wrong abstraction
---

## Overview

`data-api.shop.example.com` ingests a nightly catalogue CSV from every merchant. A large merchant uploaded a 3.8 GB file with four million rows at 02:00. The import handler read it with `readFile`, split it into lines, and inserted the rows in one batch.

Three things happened in order. `readFile` allocated the whole file as a single external `Buffer`, which pushed RSS from 400 MB to about 3.9 GB. `toString("utf8")` then materialised a second full copy as a JavaScript string. The container limit was 2 GB, so the kernel killed the process with exit code 137 before the first insert ran. The job retry policy tried three more times on three different pods, with the same result, and the merchant's import had to be loaded by hand.

Nothing in that handler was a bug in the ordinary sense: no race, no null dereference, no slow query. It buffered data whose size it did not control against a memory limit it did not respect. That is the entire failure class this lesson covers, and the fix is the same every time: process the data in chunks, and let **backpressure** decide how fast.

A **buffer** is a fixed chunk of binary data in memory. A **stream** is an interface for moving data in chunks over time. Buffers are the unit; streams are the flow.

### Why it matters

`readFile` loads the entire file into memory. For a 2 GB upload or a 50 GB log archive, that is an outage waiting to happen. Streams keep memory bounded by processing a chunk at a time and applying backpressure when the destination is slower than the source.

Streams also compose: a read stream can feed a transform, which feeds a write stream, with errors and cleanup handled in one place. Almost every large-data path in a Node.js service — uploads, downloads, archiving, log shipping, proxies, parsers — is a stream problem whether or not the code uses streams yet.

## What streams do — and what they do not do

| Streams do | Why it matters |
| --- | --- |
| Keep memory proportional to the buffer, not the payload | A 100 GB download costs a few hundred KB |
| Move data while it is still being produced | Time to first byte beats time to full body |
| Apply backpressure through `write()` returning `false` and `drain` | A slow consumer cannot exhaust memory |
| Compose transformations in one pipeline | gzip, encryption, parsing, and hashing chain cleanly |
| Propagate errors and destroy every stage | One failure cannot leave half-open sockets |
| Decode text incrementally with `setEncoding` or `StringDecoder` | Multi-byte characters are not split across chunks |
| Connect CPU-light transforms to the event loop | Parsing runs while I/O waits |

| Streams do not do | What actually does |
| --- | --- |
| Make the disk, CPU, or network faster | Throughput is bounded by the slowest stage |
| Keep the data on the main thread | A CPU-heavy transform still blocks the loop |
| Give you message boundaries | You add framing: length prefixes, delimiters, or a parser |
| Apply backpressure to code that ignores it | Custom producers must respect `push()` returning `false` |
| Handle retries or resumability | Byte ranges, offsets, and idempotent consumers |
| Replace database batching | Batch sizes and transaction boundaries are your design |
| Survive a client disconnect automatically | A `pipeline` with an abort signal, or explicit `destroy()` |
| Make object mode cheap | Per-object overhead dominates at volume |

> [!INFO]
> `highWaterMark` is the threshold at which a stream stops accepting data — 64 KB for byte streams since Node.js 12, 16 KB for object mode. It is a threshold, not a chunk size: a file stream will still hand you whatever the operating system returns per read, which can be smaller or larger than you expect.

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
- `buffer.subarray()` and the deprecated `buffer.slice()` return a **view** over the same memory, not a copy. Holding a small slice of a huge buffer keeps the whole allocation alive — a classic slow leak.
- Buffer memory is outside the V8 heap. It shows up as `external` and `arrayBuffers` in `process.memoryUsage()`, and `--max-old-space-size` does nothing about it. Container RSS is the metric that matters.

That last point is why the CSV import died by `SIGKILL` rather than a heap error: 3.8 GB of buffers is not a heap problem, so V8 never complained.

## Streams

```mermaid title="A three-stage pipeline with backpressure"
flowchart LR
  SOURCE[Readable source] --> T1[Transform 1]
  T1 --> T2[Transform 2]
  T2 --> SINK[Writable sink]
  SINK -. "buffer full" .-> T2
  T2 -. "pause" .-> SOURCE
```

The dashed path is backpressure: when the writable side's internal buffer is full, it signals the readable side to pause instead of buffering without limit. The mechanism is small enough to state exactly:

```mermaid title="Backpressure between a producer and a slow consumer"
sequenceDiagram
  participant S as Readable source
  participant T as Transform
  participant W as Writable sink
  S->>T: chunk of bytes
  T->>W: write transformed chunk
  W-->>T: false when the buffer is full
  T-->>S: pause reads
  Note over W: consumer drains at its own pace
  W-->>T: drain event
  T->>S: resume reads
```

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

Using `.pipe()` alone does not forward errors reliably and can leak descriptors. `.pipe()` also does not pause the source on its own in every error case, which is how a failed upload leaves a file descriptor and a socket open until the garbage collector notices.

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

Two subtleties are worth flagging because they show up in every real parser. `chunk.toString("utf8")` can split a multi-byte character across chunks and corrupt it; use `setEncoding("utf8")` on the source or a `StringDecoder` inside the transform. And the last line only appears after `_flush`, which is exactly why the class has one.

## Importing four million rows without holding them

The same import, written three ways. Only the second and third survive a file larger than the container's memory.

```ts tab="Naive buffering" group="import" groupTitle="The nightly CSV import"
import { readFile } from "node:fs/promises";

// 3.8 GB of CSV. readFile allocates the entire file as one external Buffer,
// then toString makes a second full copy as a JS string, then split makes a
// third as an array of lines. RSS passes the container limit and the kernel
// sends SIGKILL, so there is no stack trace and no heap error to alert on.
export async function importCsv(path: string) {
  const raw = await readFile(path, "utf8");
  const rows = raw.split("\n").slice(1).map(parseRow);
  await insertRows(rows);
  return rows.length;
}
```

```ts tab="Streaming" group="import"
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

const BATCH = 500;

// Memory stays near one chunk plus one batch. The async iterator applies
// backpressure: the next line is requested only after the batch insert returns.
export async function importCsv(path: string) {
  const lines = createInterface({
    input: createReadStream(path, { highWaterMark: 64 * 1024 }),
    crlfDelay: Infinity,
  });

  let batch: Row[] = [];
  let imported = 0;
  let header = true;

  for await (const line of lines) {
    if (header) {
      header = false;
      continue; // column titles
    }
    if (line.length === 0) continue;

    batch.push(parseRow(line));

    if (batch.length >= BATCH) {
      await insertRows(batch); // the await is the backpressure point
      imported += batch.length;
      batch = [];
    }
  }

  if (batch.length > 0) {
    await insertRows(batch);
    imported += batch.length;
  }

  return imported;
}
```

```ts tab="Cancellable" group="import"
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

const BATCH = 500;

// Same loop, but the upload can be cancelled: the abort signal destroys the
// file stream, which ends the readline iterator and runs the finally block.
export async function importCsv(path: string, signal: AbortSignal) {
  const file = createReadStream(path, { signal });
  const lines = createInterface({ input: file, crlfDelay: Infinity });

  let batch: Row[] = [];
  let imported = 0;

  try {
    for await (const line of lines) {
      batch.push(parseRow(line));
      if (batch.length >= BATCH) {
        await insertRows(batch);
        imported += batch.length;
        batch = [];
      }
    }
    if (batch.length > 0) {
      await insertRows(batch);
      imported += batch.length;
    }
    return imported;
  } finally {
    lines.close();
    file.destroy(); // releases the descriptor even on the error path
  }
}
```

Even streaming, the import is not "safe" by default. It needs a maximum row count or byte budget, a per-merchant rate limit, and a `Content-Length` check at the edge, because a stream protects memory against size, not against a hostile file.

> [!WARNING]
> A stream does not make an unbounded result set safe. `for await` over a query that returns ten million rows, or a `readline` loop that appends to an array for later processing, rebuilds the exact memory problem you just removed. Every streaming loop needs a bound: batch size, row limit, or a time budget.

## Streaming HTTP

Streaming a response does not make the disk faster. It does keep memory flat and lets the client start receiving bytes before the file is fully read.

```ts title="download.ts"
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";

export async function sendFile(response: ServerResponse, path: string) {
  response.setHeader("Content-Type", "application/octet-stream");
  await pipeline(createReadStream(path), response);
}
```

The production version of that handler adds the headers that make a large download behave: a `Content-Length` so the client can show progress, a `Content-Disposition` so it saves instead of rendering, and an abort path so a cancelled download does not keep reading from disk.

```ts tab="Express" group="export" groupTitle="Large downloads in both frameworks"
import express from "express";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

const app = express();

app.get("/reports/:id.csv", async (request, response) => {
  const path = resolveReportPath(request.params.id);
  const { size } = await stat(path);

  response.setHeader("Content-Type", "text/csv; charset=utf-8");
  response.setHeader("Content-Length", String(size));
  response.setHeader(
    "Content-Disposition",
    `attachment; filename="${request.params.id}.csv"`
  );

  try {
    // pipeline destroys the file stream when the client disconnects, so a
    // cancelled download stops reading from disk immediately.
    await pipeline(createReadStream(path, { highWaterMark: 128 * 1024 }), response);
  } catch (error) {
    // A client that closes early is normal, not a server error.
    if ((error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE") {
      console.error("report download failed", { id: request.params.id, error });
      response.destroy();
    }
  }
});
```

```ts tab="NestJS" group="export"
import { Controller, Get, Header, Param, StreamableFile } from "@nestjs/common";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";

@Controller("reports")
export class ReportController {
  @Get(":id.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  async download(@Param("id") id: string) {
    const path = resolveReportPath(id);
    const { size } = await stat(path);

    // StreamableFile streams from disk; returning a Buffer here would load the
    // whole report into memory and into the response at once.
    return new StreamableFile(createReadStream(path), {
      type: "text/csv; charset=utf-8",
      disposition: `attachment; filename="${id}.csv"`,
      length: size,
    });
  }
}
```

### Where buffering is still the right answer

| Approach | Memory | Complexity | Best for |
| --- | --- | --- | --- |
| Read whole file | O(file size) | Low | Small files, startup config |
| Stream pipeline | O(buffer size) | Medium | Large files, uploads, proxies |
| Object-mode stream | O(chunk count) | Higher | Event-like records at low volume |
| Worker plus stream | O(buffer size) | High | CPU-heavy transforms |

JSON is the awkward case. A 200 MB JSON export cannot be validated by a streaming parser without a real parser, and `JSON.stringify` on an array of 500,000 objects builds the whole string in memory. Pagination with a cursor and newline-delimited JSON both stream; a single monolithic JSON document has to be built somewhere, so export it through a worker into object storage rather than through a request handler.

## Production notes

- Prefer `pipeline` over manual `.pipe()` chains.
- Set explicit limits on upload streams and parsers. A stream is still an attack surface if you buffer each chunk indefinitely.
- Handle `error` on every stage; a destroyed source does not automatically stop a custom sink.
- Set `highWaterMark` for workloads where the default 64 KB (16 KB for object mode) is too small or too large.
- Avoid object-mode streams for high-volume data; per-object overhead dominates.
- When a request is aborted, destroy the pipeline so file descriptors and sockets are released.
- Set `Content-Length` whenever you know it; chunked responses break download progress reporting and cannot be cached by range.
- Cap request bodies at the edge as well as in the application. A `client_max_body_size` or API-gateway limit is a cheaper first line than a streaming guard.
- Put imports on a queue with a per-merchant lock, so a retry cannot start a second import of the same file.
- Watch `process.memoryUsage().external` and `arrayBuffers`, not just the heap. Buffer growth is invisible to `--max-old-space-size`.
- In Kubernetes, a memory limit slightly above the observed peak is kinder than a very tight one: an OOM kill loses the whole batch, a slow import can be cancelled.

## Bottlenecks

- **The slowest stage.** A gzip at level 9, an encryption transform, or a synchronous parser sets the ceiling for the whole pipeline.
- **Main-thread transforms.** `JSON.parse` per chunk, zod validation of every row, and regex work all run on the loop; a stream moves the I/O but not the CPU.
- **Disk throughput and IOPS.** Streaming does not parallelise reads; ten concurrent imports on one volume are still one disk.
- **Database round trips.** A batch of 1 is latency-bound, a batch of 100,000 is memory-bound. The insert path, not the stream, is often the real limit.
- **Descriptor exhaustion.** Every pipeline holds at least two descriptors, and a socket plus a file per request adds up quickly under concurrency.
- **Missing backpressure in custom code.** A producer that ignores `push()` returning `false` will grow memory exactly like `readFile` did.
- **Slow clients.** A response stream blocks on a client that reads at 10 KB/s; without Nginx buffering in front, that connection holds a pipeline open for the whole transfer.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Buffer the whole payload | Simplest code, whole-document validation | Memory scales with payload size |
| Stream with `pipeline` | Bounded memory, early first byte, clean errors | More code, harder debugging |
| Tiny batches | Low memory, frequent checkpoints | Latency-bound, slow overall |
| Huge batches | Fast inserts, fewer round trips | Memory spikes and long transactions |
| Object-mode streams | Natural for records | Per-object overhead, poor for volume |
| Sync compression in the request path | One less moving part | Blocks the loop for every byte |
| Compression on the fly | Smaller responses | CPU cost per request and per byte |
| Worker plus stream | CPU work off the loop | Serialisation and lifecycle complexity |

## Common mistakes

- Calling a stream "non-blocking" in a way that implies zero CPU cost. Transform functions still run on the main thread unless offloaded.
- Ignoring `push()` backpressure in custom transforms.
- Using `.pipe()` and forgetting that errors do not propagate to the destination.
- Assuming the last chunk is a complete record. Chunk boundaries do not align with lines, JSON documents, or messages.
- Keeping a reference to every chunk, which defeats the purpose of streaming.
- Forgetting that `slice()` and `subarray()` share memory, so a 1 KB view pins a 100 MB allocation.
- Decoding bytes to a string per chunk and splitting a multi-byte character in half.
- Streaming an upload into a `Buffer.concat` accumulator "to simplify the parser".
- Returning a `Buffer` from a controller for a file download and calling it streaming.
- Expecting a stream to bound an unbounded query result set.

## Metrics to watch

- `process.memoryUsage().external` and RSS against the container limit; the gap between heap and RSS is buffer memory.
- OOM kills and exit code 137 counts, which never appear as application errors.
- Stream error rates by code, especially `ERR_STREAM_PREMATURE_CLOSE` and `ECONNRESET`.
- Bytes in and out per second per endpoint, split from request count.
- Import and export duration p50 and p99, plus rows per second, which exposes batch-size regressions.
- Batch size and database round-trips per import.
- Open file descriptors per process against `ulimit -n`.
- Response time to first byte for downloads, the clearest signal that streaming is actually happening.
- Transform CPU time, which shows whether compression or parsing, not I/O, is the ceiling.

## Key takeaways

- Buffers hold bytes; streams move bytes over time.
- Backpressure is the mechanism that keeps memory bounded.
- `pipeline` is the default composition API.
- Chunk boundaries are arbitrary; parsing requires explicit framing.
- Buffer memory lives outside the V8 heap, so container RSS and OOM kills are the signal that matters.

## Next

Continue with [worker threads and clustering](/topics/what-are-worker-threads) when a stream's transform is CPU-bound, or revisit [blocking vs non-blocking I/O](/topics/what-is-blocking-vs-non-blocking-i-o) for the thread-pool boundary.
