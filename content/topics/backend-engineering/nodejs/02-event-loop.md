---
title: The event loop, microtasks, and timer ordering
summary: How Node.js turns one JavaScript thread into ordered phases, microtasks, and predictable callback timing — and how a 400 ms catalogue parse took every pod out of rotation during a flash sale.
difficulty: intermediate
topic: what-is-the-event-loop
catalogTracks: [nodejs-javascript]
tags: [node, event-loop, async, microtasks, latency, monitoring]
objectives:
  - Name the phases of a Node.js event-loop tick
  - Explain why nextTick and promises run before timers
  - Predict callback ordering in an interview-style output puzzle
  - Measure event-loop delay and turn it into an alert
  - Move work off the loop without changing behaviour
---

## Overview

`shop.example.com` ran a flash sale at 12:00. Six API pods sat behind a load balancer with a readiness probe of 200 ms and a 1 s timeout. At 12:00:03 every pod was removed from the pool at once and stayed out for four minutes, so users saw 503s even though CPU peaked at 45 percent and every database call was fast.

The cause was one endpoint. `GET /api/catalog` read a 14 MB JSON snapshot and ran `JSON.parse` plus a sort over 60,000 products directly in the request handler. On a warm pod that is about 420 ms of pure JavaScript execution. During the sale, catalog requests arrived 300 times per second. Each one queued behind the previous one's parse, so the last request in a burst waited seconds — and the readiness probe, which is also a JavaScript callback, waited with them. The probe timed out, the load balancer concluded the pod was dead, and removed a perfectly healthy process.

```mermaid title="One blocking parse delays every other request on the pod"
sequenceDiagram
  participant LB as Load balancer
  participant L as Event loop
  participant P as Catalogue parse
  LB->>L: catalog request A
  L->>P: JSON.parse runs for 420 ms
  LB->>L: catalog request B
  LB->>L: readiness probe with a 200 ms budget
  Note over L,P: no other callback runs until the parse returns
  P-->>L: parse finished
  L-->>LB: response for A
  L->>L: then B and the probe from the backlog
```

Nothing was broken in the sense of throwing an error. One handler simply spent longer than the loop's tolerance inside a single callback. That is the failure mode this lesson is about: the event loop is a scheduler with no preemption, so every callback you write is a promise to finish quickly.

### Why it matters

Most "why is this slow?" and "why is this order wrong?" bugs in Node.js are event-loop bugs:

- A synchronous loop delays timers, health checks, and every other request.
- A recursive `process.nextTick` starves I/O completely.
- A promise chain can run before a file callback even when the file operation finished first.
- A microtask that reschedules itself prevents the loop from ever reaching the poll phase.

Interviewers use output-ordering puzzles because the answer reveals whether you understand the runtime rather than memorised APIs. Production uses the same knowledge to decide where a piece of work belongs.

## What the event loop does — and what it does not do

| The event loop does | Why it matters |
| --- | --- |
| Run ready callbacks one at a time on the main thread | Predictable, race-free application code |
| Advance through defined phases in a fixed order | Timers, I/O, and immediate callbacks have documented placement |
| Drain the `nextTick` and promise queues between callbacks | Promise chains settle before the next task |
| Block in the poll phase when there is nothing to do | An idle process costs no CPU instead of spinning |
| Wake on file descriptor readiness from the kernel | One thread can serve tens of thousands of sockets |
| Keep timers in a min-heap ordered by expiry | `setTimeout` costs are logarithmic, not a scan |
| Retain handles to decide whether the process should stay alive | `server.close()` plus no handles means a clean exit |

| The event loop does not do | Use instead |
| --- | --- |
| Preempt a running callback | Short handlers and explicit chunking with `setImmediate` |
| Run JavaScript in parallel | `worker_threads` or separate processes |
| Give timers millisecond accuracy | Timers are best-effort; the loop fires them when it gets there |
| Provide fairness between requests | A queue with a concurrency limit, or a worker pool |
| Interrupt a synchronous `JSON.parse` | Precompute, cache, or parse off-thread |
| Measure its own health | `perf_hooks.monitorEventLoopDelay` and `eventLoopUtilization` |
| Recover from an uncaught exception in a callback | `uncaughtException` is a last resort; crash and restart |
| Order independent I/O completions deterministically | Explicit sequencing through `await` and data flow |

> [!INFO]
> "Event-loop delay" is not the same as latency. It measures how late a timer fired compared with its scheduled time, which is the cleanest single signal of main-thread congestion. A service can have 40 ms of event-loop delay and 4 s of latency — that pattern points at the thread pool or a downstream dependency, not at the loop.

## How it works

```mermaid title="One event-loop iteration and where microtasks drain"
flowchart TD
  TIMERS[1 · Timers] --> PENDING[2 · Pending callbacks]
  PENDING --> POLL[3 · Poll]
  POLL --> CHECK[4 · Check]
  CHECK --> CLOSE[5 · Close callbacks]
  CLOSE --> DRAIN[6 · Drain nextTick then microtasks]
  DRAIN -->|next iteration| TIMERS
```

The exact internals have more detail, but the interview-level model is:

1. **Timers** — callbacks whose time has elapsed.
2. **Pending callbacks** — deferred system callbacks, such as a TCP error reported on a later iteration.
3. **Poll** — retrieve new I/O events and run I/O callbacks. If nothing is ready and there are no timers, the loop can block here.
4. **Check** — `setImmediate` callbacks.
5. **Close callbacks** — close events such as `socket.on("close")`.

After each callback and between phases, Node.js drains the **nextTick queue** and then the **microtask queue** (promises, `queueMicrotask`). The loop also runs an idle/prepare step that application code never sees, and it recalculates how long it may block in poll from the nearest timer.

The important asymmetry: phases run one at a time and each phase processes its own queue, while microtasks run to completion in between. That is why a microtask that schedules another microtask can prevent the loop from ever advancing to the next phase, whereas a timer that schedules another timer only costs you one timer phase each iteration.

### `process.nextTick` versus promises

Both run before the event loop continues, but they are separate queues:

1. `process.nextTick` callbacks
2. native promise / `queueMicrotask` callbacks
3. the next event-loop phase

Code scheduled from inside these queues is processed before leaving the queue. A recursive `nextTick` can therefore starve I/O entirely. Promises have the same risk, though it is rarer in normal application code.

The distinction exists for compatibility: `nextTick` was part of Node.js before promises were fast, and its queue is drained before promises so that legacy code keeps running "immediately after the current operation". In new code, prefer `queueMicrotask` for deferral and `setImmediate` for yielding to I/O.

## Predict the order

```js title="ordering.mjs"
import { readFile } from "node:fs/promises";

setTimeout(() => console.log("timer"), 0);
setImmediate(() => console.log("immediate"));

Promise.resolve().then(() => console.log("promise"));
process.nextTick(() => console.log("nextTick"));

readFile(new URL(import.meta.url), "utf8").then(() => {
  console.log("file read");
});

console.log("sync");
```

A reliable output on an idle machine:

```text title="Output"
sync
nextTick
promise
timer
immediate
file read
```

The file read can land before the timer if it completes quickly, because the poll phase may run before timers in that tick. The ordering between `timer` and `file read` is timing-dependent; the stable part is that `sync`, `nextTick`, and `promise` run first.

> [!WARNING]
> Do not build production behavior around `setTimeout(fn, 0)` versus `setImmediate` races. Use explicit sequencing, queues, or promises when order matters. At the top level the winner depends on how long process startup took; inside an I/O callback `setImmediate` always wins, which is exactly the kind of context sensitivity that turns a working test into a flaky incident.

## Ordering you can rely on

There is one place where the timer-versus-immediate question has a deterministic answer, and it is the one worth remembering:

```js tab="At top level" group="phase" groupTitle="setTimeout versus setImmediate, and why context decides"
setTimeout(() => console.log("timeout"), 0);
setImmediate(() => console.log("immediate"));

// Order is not guaranteed. If the 1 ms timer has already expired when the
// loop starts, timers wins; otherwise the loop reaches check first.
```

```js tab="Inside an I/O callback" group="phase"
import { readFile } from "node:fs";

readFile("config.json", "utf8", () => {
  setTimeout(() => console.log("timeout"), 0);
  setImmediate(() => console.log("immediate"));

  // Always: immediate, then timeout.
  // The poll callback runs before the check phase, and the timer needs a full
  // loop iteration before its phase comes around again.
});
```

```js tab="Yielding from a loop" group="phase"
// Cooperative chunking: give the loop a turn between slices.
async function yieldToLoop() {
  await new Promise((resolve) => setImmediate(resolve));
}

for (let index = 0; index < rows.length; index += 500) {
  processRows(rows.slice(index, index + 500));
  await yieldToLoop(); // health checks and other requests run here
}
```

## The catalogue endpoint, three ways

The flash-sale failure has three standard fixes. They trade latency, freshness, and operational complexity against each other, so the right answer depends on how often the catalogue changes.

```ts tab="Naive" group="catalog" groupTitle="Serving a large catalogue without stalling the loop"
import { readFile } from "node:fs/promises";
import express from "express";

const app = express();
const byRank = (a: Product, b: Product) => a.rank - b.rank;

app.get("/api/catalog", async (_request, response) => {
  // Pool thread, fine.
  const raw = await readFile("/srv/shop/catalog.json", "utf8");
  // Main thread: roughly 400 ms for 60k products. Every other request waits.
  const catalogue = JSON.parse(raw);
  response.json(catalogue.products.sort(byRank));
});
```

```ts tab="Precomputed snapshot" group="catalog"
import { readFile } from "node:fs/promises";
import express from "express";

const app = express();
const byRank = (a: Product, b: Product) => a.rank - b.rank;

// Parsed and serialised once, outside any request. The handler only copies bytes.
let snapshot = { version: "0", body: "[]" };

export async function refreshCatalogue() {
  const raw = await readFile("/srv/shop/catalog.json", "utf8");
  const parsed = JSON.parse(raw) as { version: string; products: Product[] };
  snapshot = {
    version: parsed.version,
    body: JSON.stringify(parsed.products.sort(byRank)),
  };
}

app.get("/api/catalog", (_request, response) => {
  response
    .type("application/json")
    .set("ETag", `"${snapshot.version}"`)
    .send(snapshot.body); // content-length known, no re-serialisation
});

// Refresh on a timer, not on a request. A single 400 ms parse per minute is
// invisible; 300 of them per second is the incident.
setInterval(() => {
  refreshCatalogue().catch((error) => console.error("catalogue refresh", error));
}, 60_000).unref();
```

```ts tab="Worker thread" group="catalog"
import { Worker } from "node:worker_threads";
import express from "express";
import path from "node:path";

const app = express();
const worker = new Worker(path.join(import.meta.dirname, "catalogue-worker.js"));

let latest: Buffer = Buffer.from("[]");
worker.on("message", (body: Buffer) => {
  latest = body; // ready-to-send JSON, parsed off the main thread
});

app.get("/api/catalog", (_request, response) => {
  response.type("application/json").send(latest.toString("utf8"));
});
```

The precomputed snapshot is the cheapest fix and the one that survived: the catalogue changes every few minutes, so serving a version that is up to 60 seconds old is acceptable, and the endpoint now costs a `send` call instead of a parse. The worker variant is the answer when the data genuinely must be rebuilt per request but the parse is still too expensive for the main thread.

> [!WARNING]
> Raising a health-check timeout to hide event-loop stalls is the most common wrong fix. The probe was telling the truth: a pod whose loop is blocked for 420 ms cannot serve a request in 200 ms. Fix the blocking work, then revisit the probe budget.

## Starving the loop

```js title="starvation.mjs"
function spin() {
  process.nextTick(spin);
}

spin();
```

This process will accept signals but cannot make progress on timers, sockets, or file callbacks, because the nextTick queue is never empty. The same pattern with synchronous CPU work blocks the loop differently: timers do not even get a chance to run, and health checks time out. Only a signal handler that calls `process.exit` gets through, because signal handling happens in the kernel and libuv wakes the loop for it.

The equivalent microtask version behaves the same way and is easier to write by accident:

```js title="microtask-starvation.mjs"
async function spin() {
  await null;
  return spin();
}

spin(); // the promise queue never empties; poll never runs
```

## Production notes

- Keep individual callbacks short. A budget of 50 ms per synchronous block keeps p99 event-loop delay in single digits; 400 ms is an outage during a burst.
- Never run `JSON.parse` on megabyte payloads inside a request handler. Parse at startup, on a timer, or in a worker.
- Instrument the loop in every service: `monitorEventLoopDelay` for delay percentiles, `eventLoopUtilization` for saturation.
- Make readiness probes cheap and independent: a probe that reads from a cache, not one that triggers work.
- Do not use `process.nextTick` recursively. Prefer `setImmediate` when you want to yield to I/O.
- Treat promise chains that resolve thousands of times per request as a scheduling cost, not free work.
- When a blocking operation is unavoidable, move it to a worker thread or a separate service.
- Bound the work per tick: a cron-style loop that iterates 200,000 rows should yield every few hundred rows and check whether it should still be running.
- On `SIGTERM`, stop accepting connections first. A loop that is blocked in a parse cannot respond to the graceful-shutdown handler either.

### Monitoring the loop as a real metric

The two APIs below are the ones worth wiring into every service. The histogram needs to be sampled, and the utilizations need a scrape interval, so both land naturally in a metrics endpoint.

```ts tab="Express" group="loop-metrics" groupTitle="Event-loop delay in both frameworks"
import express from "express";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";

const app = express();

// 10 ms resolution: fine enough to catch stalls, cheap enough to leave on.
const loopDelay = monitorEventLoopDelay({ resolution: 10 });
loopDelay.enable();

const loopUtilization = performance.eventLoopUtilization();

app.get("/internal/loop", (_request, response) => {
  const current = performance.eventLoopUtilization();

  response.json({
    delayMs: {
      p50: loopDelay.percentile(50) / 1e6,
      p95: loopDelay.percentile(95) / 1e6,
      p99: loopDelay.percentile(99) / 1e6,
      max: loopDelay.max / 1e6,
    },
    utilizationSinceStart: loopUtilization.utilization,
    utilizationNow: current.utilization,
  });

  // Reset the histogram so each scrape covers its own window.
  loopDelay.reset();
});
```

```ts tab="NestJS" group="loop-metrics"
import { Controller, Get } from "@nestjs/common";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";

@Controller("internal/loop")
export class LoopController {
  private readonly delay = monitorEventLoopDelay({ resolution: 10 });

  constructor() {
    this.delay.enable();
  }

  @Get()
  snapshot() {
    const result = {
      p50: this.delay.percentile(50) / 1e6,
      p99: this.delay.percentile(99) / 1e6,
      max: this.delay.max / 1e6,
      utilization: performance.eventLoopUtilization().utilization,
    };

    this.delay.reset();
    return result;
  }
}
```

## Bottlenecks

- **Main-thread CPU.** Event-loop delay rising with CPU is the signature. Find it with `node --cpu-prof` rather than guessing.
- **Synchronous serialisation.** `JSON.stringify` of a large response is as expensive as the parse that produced it; stream or precompute it.
- **Regex backtracking.** One catastrophic pattern can occupy the loop for seconds with no CPU profile highlighting a big function.
- **Microtask floods.** Thousands of promise resolutions per request delay the next phase even though each one is individually trivial.
- **GC pauses.** Large heaps extend stop-the-world pauses; watch pause time alongside loop delay.
- **Blocking probes and logging.** A synchronous logger writing to stdout on a full pipe blocks the loop, which is why high-volume `console.log` shows up as latency.
- **One hot handler.** A single slow endpoint consumes the loop for everyone; per-route loop delay is worth measuring when traffic is mixed.

## Trade-offs

| Choice | Strength | Cost |
| --- | --- | --- |
| `process.nextTick` | Runs before I/O and promises | Can starve the loop if recursive |
| Promises / microtasks | Composable error handling | Long chains delay the next phase |
| `setImmediate` | Yields until the check phase | Still runs on the same thread |
| Worker threads | Real parallelism for CPU work | Message passing and lifecycle overhead |
| Precomputed snapshots | Near-zero per-request cost | Staleness bounded by the refresh interval |
| Extra processes | Isolation and per-core scheduling | Duplicated memory and connections |
| Larger health-check timeout | Fewer false removals | Real stalls are detected later |
| Per-request chunking | Keeps the loop responsive | More code and slower single-request latency |

## Common mistakes

- Calling the event loop "the thing that runs JavaScript in parallel." It schedules callbacks sequentially on one thread.
- Assuming promise callbacks always run before `setTimeout` from a later phase. Queue draining contexts matter.
- Using `setTimeout(..., 0)` as a precise ordering primitive.
- Forgetting that synchronous code inside a request handler blocks every other request.
- Parsing or serialising megabyte payloads per request because "it works on my laptop".
- Adding a `setInterval` without `unref()` in a CLI or test, so the process never exits.
- Logging every request with `console.log` and wondering why p99 tracks log volume.
- Treating a readiness-probe timeout as a probe problem rather than a loop problem.

## Metrics to watch

- Event-loop delay p50, p95, and p99, plus the maximum over the scrape window.
- `performance.eventLoopUtilization()` — sustained values above 0.9 mean the loop is the bottleneck.
- Loop delay split by route or operation, using a histogram reset per window.
- Timer drift: scheduled versus actual firing time for cron-style jobs.
- GC pause duration and major-GC count per minute.
- Request concurrency in flight per process; unbounded concurrency amplifies every stall.
- Readiness-probe failures and pod removals counted separately from 5xx responses.
- CPU throttling at the container level, which looks like loop stalls but is a quota problem.

## Key takeaways

- The event loop advances through phases; microtasks and `nextTick` drain between phases.
- `nextTick` runs before promise microtasks.
- One long callback or an endlessly recursive microtask delays everything else.
- If order is important, express it with data flow and promises, not timer races.
- A blocked loop is a health-check failure, not just a slow response — which is how one endpoint removed six pods.

## Next

Continue with [blocking vs non-blocking I/O](/topics/what-is-blocking-vs-non-blocking-i-o) to see which work leaves the main thread, and with [streams and buffers](/topics/what-are-streams-and-buffers) to keep memory bounded.
