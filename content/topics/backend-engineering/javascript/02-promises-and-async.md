---
title: Promises, async/await, and asynchronous error handling
summary: Promise states and combinators, async/await pitfalls, microtasks, timeouts, retries, and error handling patterns for backend code.
difficulty: intermediate
catalogTracks: [nodejs-javascript]
tags: [javascript, promises, async-await, microtasks, error-handling, concurrency]
objectives:
  - Explain promise states and the microtask queue
  - Choose the right promise combinator
  - Avoid unhandled rejections and sequential-await mistakes
  - Add timeouts and retries safely
---

## Overview

A promise represents a future value in one of three states: **pending**, **fulfilled**, or **rejected**. It settles once. `async` functions always return a promise; `await` pauses the function, not the whole runtime.

## Promise states

```mermaid title="Promise lifecycle"
stateDiagram-v2
  [*] --> Pending
  Pending --> Fulfilled: resolve(value)
  Pending --> Rejected: reject(error)
  Fulfilled --> [*]
  Rejected --> [*]
```

Once settled, a promise cannot change state. Returning a value from `.then` creates a new promise.

## Microtasks

Promise callbacks run in the microtask queue, before timers and I/O callbacks. That is why this prints `sync`, then `promise`, then `timer`:

```js title="ordering.js"
setTimeout(() => console.log("timer"), 0);
Promise.resolve().then(() => console.log("promise"));
console.log("sync");
```

A long promise chain delays the next event-loop phase. Do not create unbounded recursive microtasks.

## async/await

```js title="async-await.js"
async function loadUser(id) {
  const response = await fetch(`/api/users/${id}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function main() {
  try {
    const user = await loadUser("42");
    console.log(user.name);
  } catch (error) {
    console.error("failed to load user", error);
  }
}
```

Common pitfalls:

- **Forgetting `await`** — the function returns a promise, and errors become unhandled rejections.
- **Sequential awaits** — awaiting independent operations one by one is slower than `Promise.all`.
- **`await` inside `forEach`** — it does not wait. Use `for...of` or `Promise.all(map(...))`.
- **Lost errors** — a rejected promise without a handler crashes the process in modern Node.

## Combinators

| Combinator | Resolves when | Rejects when |
| --- | --- | --- |
| `Promise.all` | All fulfill | Any rejects |
| `Promise.allSettled` | All settle | Never |
| `Promise.race` | First settles | First settles (if rejected) |
| `Promise.any` | First fulfills | All reject |

```js title="combinators.js"
const [user, orders, flags] = await Promise.all([
  loadUser(id),
  loadOrders(id),
  loadFlags(id),
]);

const results = await Promise.allSettled([charge(), sendEmail()]);
const failed = results.filter((result) => result.status === "rejected");
```

Use `all` when every result is required, `allSettled` when partial success is acceptable, `race` for timeouts, and `any` for redundant sources.

## Timeouts and cancellation

```js title="timeout.js"
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("TIMEOUT")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
```

For `fetch`, prefer `AbortController` so the request is actually cancelled, not just ignored.

## Retries

```js title="retry.js"
export async function retry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt + Math.random() * 50));
    }
  }
  throw lastError;
}
```

Retry only transient failures and only idempotent operations. Use exponential backoff with jitter to avoid synchronized retry storms.

## Error handling guidelines

- Throw `Error` objects with context, not strings.
- Preserve the original error with `cause`.
- Handle errors at the boundary that can act on them.
- Log once, with a request id, and do not leak secrets.
- Convert library errors into domain errors before returning them.

## Common mistakes

- Using `await` in `forEach` and assuming it waits.
- Starting independent requests sequentially.
- Ignoring promise rejections.
- Retrying non-idempotent writes.
- Using `Promise.race` for timeouts without cancelling the underlying work.

## Key takeaways

- Promises settle once; `async` functions always return a promise.
- Microtasks run before timers and I/O.
- Choose the combinator from the failure semantics you want.
- Cancel, bound, and back off asynchronous work.

## Next

Return to the [guided lesson hub](/topics) or continue with [Node.js runtime architecture](/topics/what-is-node-js-and-how-does-it-work-internally).
