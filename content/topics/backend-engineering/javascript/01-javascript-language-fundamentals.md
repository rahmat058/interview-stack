---
title: JavaScript language fundamentals for backend interviews
summary: Scope, hoisting, the temporal dead zone, closures, this binding, array methods, copying, and CommonJS versus ES modules — with the production bugs each one causes, the runtime mechanism behind them, and a review checklist of the signals that predict them.
difficulty: intermediate
catalogTracks: [nodejs-javascript]
tags: [javascript, scope, closures, this, array-methods, modules, deep-copy, nodejs]
objectives:
  - Explain var, let, and const with hoisting and the temporal dead zone
  - Use closures and lexical scope correctly, including the loop bug
  - Predict this binding in common call sites and fix lost context
  - Choose between shallow and deep copies deliberately
  - Choose a module system and recognize interop hazards
---

## Overview

Backend JavaScript interviews reuse the language fundamentals: scope, closures, `this`, copying, and modules. The answers reveal whether you understand the runtime, not just syntax.

The scenario is the billing reconciler behind `api.shop.example.com`. It is a Node 22 worker in a four-process cluster that reads roughly 2.1 million order events per day from a queue, aggregates them per merchant, and writes a settlement row per merchant per day. Three production bugs from that worker are the reason this lesson exists:

- **The `var` loop.** A retry step built callbacks in a `for (var i = 0; i < batch.length; i++)` loop. Every callback closed over the same `i`, so all three settlement batches were posted with the last merchant's id. The ledger ended up with 120 duplicate rows and a 40-minute reconciliation against the payment provider.
- **Lost `this`.** A refactor changed `items.map((item) => formatter.format(item))` into `items.map(formatter.format)`. The formatter's `this` was `undefined` inside a module, so `this.currency` threw, and 8% of settlements failed with a 500 for an hour.
- **A leak disguised as a cache.** A per-merchant memoization closure captured the full event array for every merchant. The heap climbed from 300 MB to 2.4 GB over three days, then the process was OOM-killed and the queue replayed the same messages.

None of these are syntax errors, and all of them are language-fundamentals errors. That is what an interviewer is testing when they ask about hoisting or closures.

## What these fundamentals solve — and what they do not

| These fundamentals solve | Where they show up in production |
| --- | --- |
| Why a binding exists before its declaration | Startup crashes from `undefined` configuration reads |
| Why a loop callback sees the last value | Duplicate work, wrong ids, retried batches |
| Why a method loses context when passed around | `this` undefined errors in callbacks and event handlers |
| Why a copy still shares nested state | Config and cache objects mutated across requests |
| Why a closure keeps memory alive | Slow heap growth and OOM kills |
| Why a module import is or is not live | Stale configuration snapshots in long-running processes |
| Why `sort` reorders the caller's array | Sort mutations that corrupt a shared cache |

| These fundamentals do not solve | Use instead |
| --- | --- |
| Type safety at the boundary | TypeScript plus a runtime schema |
| Async ordering, promise semantics, or unhandled rejections | The event loop and promise lessons |
| Memory diagnosis with evidence | Heap snapshots, `--inspect`, and allocation profiles |
| Cross-process shared state | Redis or a database; a closure is per process |
| Module resolution and packaging strategy | `package.json` `type`, `exports`, and a build step |
| Numeric precision for money | Integer minor units or a decimal library |
| Performance of hot property access | Measurement with `--prof` or a benchmark, never intuition |

> [!INFO]
> A closure captures the **binding**, not a snapshot of the value. That is why the `var` loop prints the final `i`: all callbacks share one function-scoped binding. It is also why a closure over a large array keeps that array alive even after the outer function returned — the environment record is reachable as long as any closure references it.

## How it works

### Execution context: two passes, not one

Each function call creates an execution context and runs it in two passes.

1. **Instantiation.** The scope is created, function declarations are fully initialized, `var` bindings are created and set to `undefined`, and `let`/`const` bindings are created but left **uninitialized**.
2. **Evaluation.** Statements run top to bottom and initialize the remaining bindings.

The temporal dead zone is the gap between those passes for one binding. It is not about source position in a loose sense; it is the exact window in which the binding exists but cannot be read.

```mermaid title="Binding state across the two passes"
flowchart TD
  CALL[Function call] --> INST[Instantiation pass]
  INST --> FV[Function declaration initialized]
  INST --> VV[var binding set to undefined]
  INST --> LD[let and const uninitialized]
  FV --> EVAL[Evaluation pass]
  VV --> EVAL
  LD --> EVAL
  EVAL --> INIT[Declaration statement initializes the binding]
  LD -->|read before init| TDZ[ReferenceError]
```

- `var` is function-scoped and hoisted with the value `undefined`.
- `let` and `const` are block-scoped and hoisted but stay in the **temporal dead zone** until initialization.
- `const` prevents reassignment of the binding, not mutation of the object.

```js title="scope.js"
console.log(a); // undefined
var a = 1;

try {
  console.log(b); // ReferenceError: cannot access before initialization
} catch (error) {
  console.log(error.name);
}
let b = 2;

const user = { name: "Ada" };
user.name = "Grace"; // allowed
// user = {};        // TypeError
```

Function declarations are hoisted with their body; function expressions and arrow functions follow the variable rules. `typeof` is not a safe probe either: `typeof b` inside the dead zone throws a `ReferenceError`, unlike `typeof undeclaredName`, which returns `"undefined"`.

### Closures and lexical scope

A closure is a function plus the lexical environment it captured. Closures power private state, factories, and callbacks.

```mermaid title="Closure environment"
flowchart LR
  Call["createCounter call"] --> Env["Lexical environment: count"]
  Env --> Inc["increment closes over count"]
  Env --> Cur["current closes over count"]
  Inc --> Mut["count is mutated"]
  Mut --> Cur
```

```js title="closures.js"
function createCounter() {
  let count = 0;
  return {
    increment: () => ++count,
    current: () => count,
  };
}

const counter = createCounter();
counter.increment();
counter.increment();
console.log(counter.current()); // 2
```

The classic loop bug:

```js title="loop-scope.js"
for (var i = 0; i < 3; i += 1) {
  setTimeout(() => console.log(i), 0); // 3, 3, 3
}

for (let j = 0; j < 3; j += 1) {
  setTimeout(() => console.log(j), 0); // 0, 1, 2
}
```

`var` shares one function-scoped binding; `let` creates a new binding per iteration. The `let` behavior is specified, not an accident: the loop copies the binding value into a fresh environment before each iteration's body runs.

### `this` binding

`this` depends on how a function is called:

| Call site | `this` |
| --- | --- |
| `obj.method()` | `obj` |
| `fn()` in non-strict mode | global object |
| `fn()` in strict mode or modules | `undefined` |
| `fn.call(x)` / `fn.apply(x)` | `x` |
| `fn.bind(x)` | `x` |
| Arrow function | lexical `this` from the enclosing scope |

```js title="this-binding.js"
const user = {
  name: "Ada",
  greet() {
    return `Hello, ${this.name}`;
  },
};

const greet = user.greet;
console.log(greet()); // Hello, undefined
console.log(user.greet()); // Hello, Ada
```

Arrow functions are useful for callbacks precisely because they do not rebind `this`.

Two consequences matter in backend code. First, every ES module and every CommonJS file that declares `"use strict"` runs in strict mode, so an unattached call gives `undefined` rather than the global object — which is why the lost-context bug throws instead of silently reading `globalThis.name`. Second, `bind` returns a **new** function, so `removeListener(user.greet.bind(user))` does not remove the original listener. Keep a reference to the bound function if you need to unregister it.

### Modules: CommonJS and ES modules

CommonJS runs each file inside a wrapper function that receives `require`, `module`, `exports`, `__filename`, and `__dirname`. Exports are an object built at run time, `require` is synchronous, and results are cached by resolved filename — so a module body runs once per process, and a partial `module.exports` is visible to a circular import.

ES modules are linked before evaluation. Imports are hoisted, bindings are live and read-only from the importer's side, the loader can analyze the graph statically, and top-level `await` is allowed. A live binding means an exported `let` that changes later is observed by the importer, while a CommonJS export destructured at import time is a snapshot.

```mermaid title="Import evaluation order"
sequenceDiagram
  participant Entry as Entry module
  participant A as Module A
  participant B as Module B
  Entry->>A: link
  A->>B: link dependency
  B-->>A: bindings ready
  A-->>Entry: evaluate after B
  Note over Entry,B: ESM links the graph first and evaluates depth first
```

## Production code

Scope is the cheapest bug to fix and the most expensive to debug. The tab group below is the exact shape of the incident at the top: a retry step that builds one closure per item.

```js tab="Naive" group="scope" groupTitle="One closure per item, not per loop"
// Every callback shares the function-scoped i, so all retries
// use the last merchant id. This shipped and duplicated 120 rows.
const callbacks = [];
for (var i = 0; i < merchants.length; i += 1) {
  callbacks.push(() => postSettlement(merchants[i].id));
}
await Promise.all(callbacks.map((run) => run()));
```

```js tab="Production" group="scope"
// A block-scoped binding per iteration, and the work is bounded.
const results = [];
for (const merchant of merchants) {
  try {
    results.push({ id: merchant.id, ...(await postSettlement(merchant.id)) });
  } catch (error) {
    results.push({ id: merchant.id, error });
  }
}
// If concurrency matters, chunk the array and use Promise.all per chunk
// instead of firing every retry at once.
```

Lost context is the second recurring bug. Passing a method as a callback drops the receiver; the fix is to keep the call shape explicit.

```js tab="Naive" group="this" groupTitle="Passing a method without its receiver"
// formatter.format is a bare function reference: this is undefined in a module.
const lines = items.map(formatter.format);

// Same trap with timers and event emitters.
setTimeout(formatter.flush, 1000);
```

```js tab="Production" group="this"
// Keep the receiver in the call site.
const lines = items.map((item) => formatter.format(item));

// Or bind once and keep the reference so it can be removed later.
const flush = formatter.flush.bind(formatter);
setTimeout(flush, 1000);
```

Copy semantics decide whether a cache is safe to hand out. A spread is one level deep; anything nested is still shared with the original.

```js tab="Shallow" group="copy" groupTitle="Copying configuration and payloads"
// One level: nested objects and arrays are still shared.
const requestConfig = { ...baseConfig };
requestConfig.retries = 1;        // safe
requestConfig.headers.timeout = 5; // mutates baseConfig.headers

// Array spread and slice behave the same way.
const copy = [...orders]; // order objects are shared
```

```js tab="Deep" group="copy"
const requestConfig = structuredClone(baseConfig);
requestConfig.headers.timeout = 5; // baseConfig is untouched

// Limitations: functions and symbols throw DataCloneError, class instances
// come back as plain objects, and prototypes are lost. JSON round-tripping
// is worse: Date becomes a string and Map, Set, and undefined disappear.
```

```js tab="Immutable update" group="copy"
// Copy only the path that changes; everything else stays shared by design.
const nextConfig = {
  ...baseConfig,
  headers: { ...baseConfig.headers, timeout: 5 },
};
```

Module choice is a compatibility decision, and mixing systems is where startups lose a day.

```js tab="CommonJS" group="modules" groupTitle="CommonJS and ES modules in one monorepo"
// package.json without "type": "module"
const path = require("node:path");
const { createPool } = require("./db/pool.cjs");

module.exports = { join: path.join, createPool };
// require is synchronous and cached; destructuring snapshots the value.
```

```js tab="ES modules" group="modules"
// package.json: { "type": "module" }
import path from "node:path";
import { createPool } from "./db/pool.js";

export const join = path.join;
export { createPool };
// Imports are hoisted and live; top-level await is allowed.
```

## Production notes

- Set `"type": "module"` in `package.json` for new services, and keep file extensions in relative imports (`./pool.js`). ESM requires the extension; CommonJS resolution does not.
- Never mix `require` and `import` casually. `require` of an ESM package is only supported in recent Node versions and returns a namespace with interop caveats.
- Treat module-level mutable state as a per-process singleton. In a four-process cluster it is four copies, so it cannot hold a rate-limit counter or a cache that must be consistent.
- Keep configuration objects frozen at the boundary. `Object.freeze` is shallow, so freeze the nested objects that matter or deep-freeze in development.
- Prefer `structuredClone` for test fixtures and request copies, but not in a hot loop over large payloads; the algorithm walks the whole graph.
- Use `toSorted`, `toReversed`, and `toSpliced` when the caller must not observe mutation, and `sort` only when the array is owned.
- Add `"use strict"` implicitly by using modules. In a CommonJS file without it, an accidental global assignment silently creates a property on `globalThis`.
- When a closure must outlive the call, make the retained data explicit: capture an id, not the whole row.

> [!WARNING]
> `structuredClone` is not a general-purpose deep copy. It throws `DataCloneError` for functions and symbols, drops prototypes so a `class Merchant` instance becomes a plain object, and cannot clone promise, WeakMap, or Node stream instances. Cloning an object with a connection pool inside it will fail at run time, not at review time.

## Bottlenecks

- **Retained closures.** A closure keeps its entire reachable environment alive. A memoizer that keys by merchant and captures the full event array is the leak from the overview; the heap profile shows the array as the retainer.
- **Hidden-class churn.** Adding properties after construction, `delete`-ing a property, or mixing shapes in one array makes V8 fall back to slower property access. Build complete objects up front.
- **String concatenation in loops.** Repeated `+=` on large strings creates intermediate strings; collect into an array and `join`, or write into a stream.
- **Deep copy cost.** `structuredClone` and JSON round-tripping are both linear in payload size and allocate twice. On a 10 MB payload this is tens of milliseconds of event-loop blocking.
- **JSON in the hot path.** `JSON.parse` and `JSON.stringify` are synchronous CPU work. Large serializations belong off the request path or behind a worker thread.
- **Comparator-free sort.** `Array.prototype.sort` without a comparator sorts lexicographically, so `[10, 9, 100].sort()` gives `[10, 100, 9]` — a correctness bug that looks like a data bug.
- **Unbounded `map` over a million rows.** Array methods materialize intermediates. A filter-map-reduce chain over a huge result set allocates three arrays; a single loop or a generator does not.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| `let` and `const` | Block scope and no `undefined` window | A `var` habit in old code needs rewriting |
| Closures for private state | No classes, minimal surface | Retains the captured environment |
| `this` with methods | Familiar object model | Context depends on the call site |
| Arrow functions | Lexical `this`, shorter callbacks | No `arguments`, not constructible |
| Shallow copy | Cheap and predictable | Nested state stays shared |
| `structuredClone` | Correct deep copy for cloneable data | Fails on functions and class instances |
| CommonJS | Synchronous, easy circular handling | No static analysis, no top-level await |
| ES modules | Static graph, live bindings, top-level await | Stricter resolution rules and interop friction |

## Common mistakes

- Using `var` in loops with asynchronous callbacks.
- Losing `this` by passing a method as a callback.
- Mutating an array while iterating over it.
- Assuming a spread operator deep-copies nested data.
- Mixing module systems in one package.
- Expecting `typeof` to be safe before a `let` declaration; it throws inside the dead zone.
- Reading `this` at the top level of a module: it is `undefined`, unlike CommonJS where it is `module.exports`.
- Calling `sort()` without a comparator and getting string order.
- Destructuring a CommonJS export once and expecting later mutations to be visible.
- Freezing an object and believing the nested objects are frozen too.
- Capturing an entire row in a closure when only an id is needed, then wondering why memory never drops.

## Metrics to watch

- Heap used and heap total after a forced GC, sampled continuously; a staircase that never returns to baseline is a retention bug.
- GC time as a share of wall clock, and the rate of major GCs.
- Event loop lag, which rises whenever a synchronous parse, clone, or sort grows with payload size.
- Resident memory versus heap, which separates a JavaScript leak from a native or buffer accumulation.
- Retained size of the top constructors in a heap snapshot, taken before and after a suspected leak reproduction.
- Wall time of the reconciliation job per run, compared against the queue lag it is meant to clear.
- Review signals: any `var` in asynchronous code, any bare method reference passed as a callback, any `JSON.parse(JSON.stringify(...))`, and any mixed `require`/`import` in one package.

## Key takeaways

- `let`/`const` are block-scoped; `var` is function-scoped.
- Closures capture bindings, not values.
- `this` is determined by the call site; arrows inherit it.
- Use `structuredClone` for deep copies of cloneable data.
- Prefer ES modules for new code.
- Hoisting is a two-pass execution model, and the dead zone is the gap between the passes.
- A retained closure is a memory decision, not a stylistic one.

## Next

Read [Promises and async/await](/topics/promises-and-async) for the asynchronous half of the language.
