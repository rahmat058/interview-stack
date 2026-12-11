---
lesson: event-loop
---

## Why does process.nextTick() run before a resolved promise?

**Difficulty:** advanced
**Tags:** node, event-loop, microtasks

**Options**
- [x] Node drains the `nextTick` queue before the promise microtask queue after the current operation.
- [ ] Promises always run before `nextTick` because they are microtasks.
- [ ] `nextTick` callbacks run in the timers phase, after promises.
- [ ] `nextTick` and promise callbacks run in the same FIFO queue.

**Short answer**
Node.js drains the `nextTick` queue before the promise microtask queue after the current operation. Both run before the event loop advances to the next phase.

**Detailed answer**
`process.nextTick` callbacks are stored in a dedicated queue. After the current JavaScript stack unwinds, Node.js processes that queue completely, then drains the microtask queue used by native promises and `queueMicrotask()`. Only after both queues are empty does the event loop continue with the next phase.

The distinction matters when a promise and a `nextTick` are scheduled in the same turn: `nextTick` wins. It also matters for starvation: a `nextTick` that schedules another `nextTick` prevents promises and I/O from running.

**Follow-up questions**
1. Where do `queueMicrotask()` callbacks run relative to `process.nextTick()`?
2. Can a `nextTick` callback starve promise callbacks?
3. When is `setImmediate` a better yield point than `nextTick`?

**Common mistakes**
- Treating `nextTick` as a timer.
- Assuming promise callbacks always run before `nextTick`.
- Using recursive `nextTick` calls as a loop.

## What are the phases of the Node.js event loop?

**Difficulty:** intermediate
**Tags:** node, event-loop, phases

**Options**
- [x] Timers, pending callbacks, poll, check, and close callbacks, with nextTick and microtask queues drained between phases.
- [ ] Parse, compile, execute, and garbage-collect, with promises in a dedicated phase.
- [ ] Request, middleware, handler, response, and error phases.
- [ ] Timers, promises, I/O, and `setImmediate`, in that exact order always.

**Short answer**
Timers, pending callbacks, poll, check, and close callbacks, with the nextTick and microtask queues drained between phases.

**Detailed answer**
The timers phase runs elapsed `setTimeout` and `setInterval` callbacks. Pending callbacks handle some deferred system events. The poll phase retrieves I/O events and runs their callbacks; it can block waiting for work when there are no timers. The check phase runs `setImmediate` callbacks, and close callbacks handle events such as socket closure.

The exact phase count is less important than the model: callbacks are grouped by source, and nextTick/microtasks run before the loop moves on.

**Follow-up questions**
1. Which phase can block, and why is that useful?
2. Where does file I/O completion fit in the model?
3. Why can timer and file-read ordering vary between runs?

**Common mistakes**
- Naming only "timers and callbacks" without the poll/check distinction.
- Claiming promises run in a dedicated event-loop phase.
- Assuming the loop spins constantly even when there is nothing to do.

## How can the event loop be starved, and how do you prevent it?

**Difficulty:** intermediate
**Tags:** node, event-loop, performance

**Options**
- [x] Long synchronous work or recursive microtask/`nextTick` queues prevent timers, I/O, and health checks; keep callbacks short and move CPU work off-thread.
- [ ] The event loop cannot be starved as long as promises are used.
- [ ] Starvation only happens when the thread pool is larger than four.
- [ ] Calling `setTimeout` more often prevents starvation.

**Short answer**
Long synchronous work or an endlessly recursive microtask/nextTick queue prevents timers, I/O, and health checks from running. Prevent it by keeping callbacks short and moving CPU work off the main thread.

**Detailed answer**
Synchronous CPU work blocks the thread for its entire duration. Recursive `process.nextTick` or promise chains block the loop differently: the queues never empty, so phases never advance. Both look like a frozen service even though the process is alive.

Prevention is workload-specific: split large synchronous work into chunks with `setImmediate`, move CPU-heavy tasks to worker threads or separate services, and add monitoring for event-loop delay.

**Follow-up questions**
1. How does `perf_hooks.monitorEventLoopDelay()` help diagnose this?
2. Why does `setImmediate` yield but `nextTick` does not?
3. Which production signals indicate event-loop starvation?

**Common mistakes**
- Wrapping CPU work in a promise and calling it non-blocking.
- Using `process.nextTick` as a general-purpose loop.
- Scaling out instead of fixing a synchronous hot path.

## When does setImmediate run compared with setTimeout?

**Difficulty:** intermediate
**Tags:** node, timers, event-loop

**Options**
- [x] `setImmediate` runs in the check phase; `setTimeout(fn, 0)` runs in timers when due, so ordering can vary at the top level.
- [ ] `setTimeout(fn, 0)` always runs before `setImmediate` in every context.
- [ ] `setImmediate` runs in the timers phase and `setTimeout` runs in the check phase.
- [ ] Both run synchronously before the current stack unwinds.

**Short answer**
`setImmediate` runs in the check phase, after poll. `setTimeout(fn, 0)` runs in the timers phase when its timer is due, which can be before or after the current tick depending on timing.

**Detailed answer**
Inside an I/O callback, `setImmediate` is deterministic relative to timers: the check phase runs before the loop returns to timers, so the immediate callback usually runs first. At the top level, the ordering between `setTimeout(fn, 0)` and `setImmediate` is not guaranteed because timer resolution and poll timing vary.

Use `setImmediate` when you specifically want to yield until after I/O polling. Do not use either one as a synchronization primitive.

**Follow-up questions**
1. Why is the order deterministic inside a file-read callback?
2. Does `setTimeout(fn, 0)` mean zero milliseconds?
3. What is the difference between `setImmediate` and `process.nextTick`?

**Common mistakes**
- Relying on top-level ordering between `setTimeout` and `setImmediate`.
- Using `setImmediate` for CPU work and assuming it runs in parallel.
- Forgetting that a busy poll phase can delay timers.
