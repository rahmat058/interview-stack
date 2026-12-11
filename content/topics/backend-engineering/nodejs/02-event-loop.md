---
title: The event loop, microtasks, and timer ordering
summary: How Node.js turns one JavaScript thread into ordered phases, microtasks, and predictable callback timing.
difficulty: intermediate
topic: what-is-the-event-loop
catalogTracks: [nodejs-javascript]
tags: [node, event-loop, async, microtasks]
objectives:
  - Name the phases of a Node.js event-loop tick
  - Explain why nextTick and promises run before timers
  - Predict callback ordering in an interview-style output puzzle
---

## Overview

The event loop is the scheduler that lets one JavaScript thread serve many connections. It repeatedly asks: is there work whose result is ready? If so, run the associated callback. Between phases it drains microtasks and `process.nextTick` callbacks so that promise chains settle before the next phase begins.

Node.js does not run your callbacks in parallel. It runs them **one at a time, in a defined order**, while native work happens elsewhere.

## Why it matters

Most "why is this slow?" and "why is this order wrong?" bugs in Node.js are event-loop bugs:

- A synchronous loop delays timers and health checks.
- A recursive `process.nextTick` starves I/O.
- A promise chain can run before a file callback even when the file operation finished first.

Interviewers use output-ordering puzzles because the answer reveals whether you understand the runtime rather than memorized APIs.

## The phases of a tick

```mermaid title="One event-loop iteration and where microtasks drain"
flowchart TD
  TIMERS[1 · Timers] --> POLL[2 · Poll]
  POLL --> CHECK[3 · Check]
  CHECK --> DRAIN[4 · Drain microtasks]
  DRAIN -->|next tick| TIMERS
```

The exact internals have more detail, but the interview-level model is:

1. **Timers** — callbacks whose time has elapsed.
2. **Pending callbacks** — deferred system callbacks.
3. **Poll** — retrieve new I/O events and run I/O callbacks. If nothing is ready and there are no timers, the loop can block here.
4. **Check** — `setImmediate` callbacks.
5. **Close callbacks** — close events such as `socket.on("close")`.

After each callback and between phases, Node.js drains the **nextTick queue** and then the **microtask queue** (promises, `queueMicrotask`).

### `process.nextTick` versus promises

Both run before the event loop continues, but they are separate queues:

1. `process.nextTick` callbacks
2. native promise / `queueMicrotask` callbacks
3. the next event-loop phase

Code scheduled from inside these queues is processed before leaving the queue. A recursive `nextTick` can therefore starve I/O entirely. Promises have the same risk, though it is rarer in normal application code.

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
> Do not build production behavior around `setTimeout(fn, 0)` versus `setImmediate` races. Use explicit sequencing, queues, or promises when order matters.

## Starving the loop

```js title="starvation.mjs"
function spin() {
  process.nextTick(spin);
}

spin();
```

This process will accept signals but cannot make progress on timers, sockets, or file callbacks, because the nextTick queue is never empty. The same pattern with synchronous CPU work blocks the loop differently: timers do not even get a chance to run, and health checks time out.

## Production notes

- Keep individual callbacks short. If a handler does CPU work for hundreds of milliseconds, concurrency collapses.
- Do not use `process.nextTick` recursively. Prefer `setImmediate` when you want to yield to I/O.
- Treat promise chains that resolve thousands of times per request as a scheduling cost, not free work.
- Monitor **event-loop delay** (`perf_hooks.monitorEventLoopDelay`) and alert when p99 latency rises.
- When a blocking operation is unavoidable, move it to a worker thread or a separate service.

## Trade-offs

| Choice | Strength | Weakness |
| --- | --- | --- |
| `process.nextTick` | Runs before I/O and promises | Can starve the loop if recursive |
| Promises / microtasks | Composable error handling | Long chains delay the next phase |
| `setImmediate` | Yields until the check phase | Still runs on the same thread |
| Worker threads | Real parallelism for CPU work | Message passing and lifecycle overhead |

## Common mistakes

- Calling the event loop "the thing that runs JavaScript in parallel." It schedules callbacks sequentially on one thread.
- Assuming promise callbacks always run before `setTimeout` from a later phase. Queue draining contexts matter.
- Using `setTimeout(..., 0)` as a precise ordering primitive.
- Forgetting that synchronous code inside a request handler blocks every other request.

## Key takeaways

- The event loop advances through phases; microtasks and `nextTick` drain between phases.
- `nextTick` runs before promise microtasks.
- One long callback or an endlessly recursive microtask delays everything else.
- If order is important, express it with data flow and promises, not timer races.

## Next

Continue with [blocking vs non-blocking I/O](/topics/what-is-blocking-vs-non-blocking-i-o) to see which work leaves the main thread, and with [streams and buffers](/topics/what-are-streams-and-buffers) to keep memory bounded.
