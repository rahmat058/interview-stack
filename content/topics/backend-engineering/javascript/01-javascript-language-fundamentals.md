---
title: JavaScript language fundamentals for backend interviews
summary: Scope, hoisting, the temporal dead zone, closures, this binding, array methods, copying, and CommonJS versus ES modules.
difficulty: intermediate
catalogTracks: [nodejs-javascript]
tags: [javascript, scope, closures, this, array-methods, modules]
objectives:
  - Explain var, let, and const with hoisting and TDZ
  - Use closures and lexical scope correctly
  - Predict this binding in common call sites
  - Choose between shallow and deep copies and module systems
---

## Overview

Backend JavaScript interviews reuse the language fundamentals: scope, closures, `this`, copying, and modules. The answers reveal whether you understand the runtime, not just syntax.

## var, let, const, and hoisting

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

Function declarations are hoisted with their body; function expressions and arrow functions follow the variable rules.

## Closures and lexical scope

A closure is a function plus the lexical environment it captured. Closures power private state, factories, and callbacks.

```mermaid title="Closure environment"
flowchart LR
  Call["createCounter() call"] --> Env["Lexical environment: count"]
  Env --> Inc["increment() closes over count"]
  Env --> Cur["current() closes over count"]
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

`var` shares one function-scoped binding; `let` creates a new binding per iteration.

## this binding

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

## Array methods

`map`, `filter`, and `reduce` are the core transformations. They return new values and do not mutate the input.

```js title="arrays.js"
const orders = [
  { id: "a", total: 1200, status: "paid" },
  { id: "b", total: 800, status: "pending" },
  { id: "c", total: 1500, status: "paid" },
];

const paidTotal = orders
  .filter((order) => order.status === "paid")
  .map((order) => order.total)
  .reduce((sum, total) => sum + total, 0);

console.log(paidTotal); // 2700
```

Use `find` for one match, `some`/`every` for predicates, and `sort` with a comparator. Remember that `sort` mutates by default.

## Shallow versus deep copy

- `{ ...obj }`, `Object.assign`, and `slice()` create shallow copies.
- Nested objects are still shared.
- `structuredClone(value)` is the modern deep copy for cloneable data.
- JSON round-tripping loses `Date`, `Map`, `Set`, `undefined`, and functions.

```js title="copy.js"
const state = { user: { name: "Ada" }, tags: ["a"] };
const shallow = { ...state };
shallow.user.name = "Grace";
console.log(state.user.name); // Grace: nested object shared

const deep = structuredClone(state);
deep.user.name = "Lin";
console.log(state.user.name); // Grace
```

## CommonJS versus ES modules

```js title="commonjs.cjs"
const path = require("node:path");
module.exports = { join: path.join };
```

```js title="esm.mjs"
import path from "node:path";
export const join = path.join;
```

ES modules are statically analyzable, support top-level `await`, and are the modern default. CommonJS is still common in older packages. Do not mix `require` and `import` in the same module without understanding the interop.

## Common mistakes

- Using `var` in loops with asynchronous callbacks.
- Losing `this` by passing a method as a callback.
- Mutating an array while iterating over it.
- Assuming a spread operator deep-copies nested data.
- Mixing module systems in one package.

## Key takeaways

- `let`/`const` are block-scoped; `var` is function-scoped.
- Closures capture bindings, not values.
- `this` is determined by the call site; arrows inherit it.
- Use `structuredClone` for deep copies of cloneable data.
- Prefer ES modules for new code.

## Next

Read [Promises and async/await](/topics/promises-and-async) for the asynchronous half of the language.
