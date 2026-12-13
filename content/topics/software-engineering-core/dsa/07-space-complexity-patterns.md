---
title: 30 space-complexity patterns
summary: Worked JavaScript derivations for auxiliary arrays, frequency tables, hash sets, recursion stacks, buffered recursion, tree and graph traversal, backtracking output, and bitmask tables, with a 30-row reference and the peak-live-memory method.
difficulty: advanced
catalogTracks: [software-engineering-core]
tags: [dsa, space-complexity, recursion, call-stack, memory, backtracking, graphs, bitmask]
objectives:
  - Distinguish input, auxiliary, call-stack, and output space
  - Derive peak live memory instead of total allocations over time
  - Read recursion depth and branching into a stack bound
  - Recognize when the output dominates the space complexity
---

## Why this matters in production

Time complexity decides whether a request finishes; space complexity decides how many requests fit. A service that allocates a new `O(n)` array per request can survive a benchmark and then trigger garbage-collection pauses or an out-of-memory restart under concurrency. The usual culprit is not a giant data structure; it is a small allocation inside a hot path multiplied by in-flight requests.

Space analysis has one extra rule that time analysis does not: you must name what you are counting. Auxiliary space excludes the input and sometimes excludes the output. Total space includes everything the process holds at peak. Interviews usually ask for auxiliary space; production usually cares about peak live memory per request.

## Mental model

```mermaid title="What counts as space"
flowchart TD
  Input[Input] -->|usually excluded from auxiliary| Total[Total space]
  Aux[Auxiliary arrays, maps, buffers] -->|included| Total
  Stack[Call stack frames] -->|included| Total
  Output[Output the caller receives] -->|include only if stated| Total
  Total --> Peak[Peak live memory]
  Peak --> Budget[Per-request budget x concurrency]
```

> [!INFO]
> State the convention out loud: “`O(n)` auxiliary space, excluding the output” or “`O(n)` total space including the returned array”. Many disagreements in interviews are two people counting different things.

> [!WARNING]
> “In place” means no `O(n)` auxiliary array, not `O(1)` total space. Quick sort's recursion stack is `O(log n)` average and `O(n)` worst case; a recursive traversal of a linked list is `O(n)` stack even when it allocates no nodes.

## The 30-pattern reference

| # | Pattern | Code shape | Result | Group |
| --- | --- | --- | --- | --- |
| 01 | Loop only | `sum and loop variable` | O(1) | Storage |
| 02 | One extra 1D array | `const prefix = new Array(n)` | O(n) | Storage |
| 03 | Two-dimensional array | `Array.from({ length: n }, () => new Array(m))` | O(n × m) | Storage |
| 04 | Triangular jagged array | `1 + 2 + ... + n slots` | O(n²) | Storage |
| 05 | Fixed-size frequency array | `new Array(26).fill(0)` | O(1) | Storage |
| 06 | Range-based frequency array | `new Array(maxValue + 1).fill(0)` | O(k) | Storage |
| 07 | Set of distinct values | `d distinct elements` | O(d) | Storage |
| 08 | Two sequential collections | `Set + Array of n` | O(n) | Storage |
| 09 | Linear recursion | `n active stack frames` | O(n) | Call stack |
| 10 | Recursive binary search | `log n stack frames` | O(log n) | Call stack |
| 11 | Naive Fibonacci stack | `maximum depth n` | O(n) | Call stack |
| 12 | Decreasing arrays in recursion | `n + (n - 1) + ... + 1` | O(n²) | Call stack |
| 13 | Sequential halving recursion | `n + n/2 + n/4 buffers` | O(n) | Call stack |
| 14 | DFS on a binary tree | `stack depth = height h` | O(h) | Call stack |
| 15 | BFS on a binary tree | `queue width w` | O(w) | Call stack |
| 16 | Nested loops without storage | `two primitive indices` | O(1) | Storage |
| 17 | Temporary array in a loop | `one Array(n) alive per iteration` | O(n) | Storage |
| 18 | Store every loop array | `n arrays of size n` | O(n²) | Storage |
| 19 | In-place quick sort | `recursion stack only` | O(log n) avg | Sorting & backtracking |
| 20 | Subsets without output | `path + recursion depth n` | O(n) | Sorting & backtracking |
| 21 | Subsets with output | `2ⁿ subsets of average n/2` | O(n × 2ⁿ) | Sorting & backtracking |
| 22 | Permutations with output | `n! permutations of length n` | O(n × n!) | Sorting & backtracking |
| 23 | DFS graph traversal | `visited + recursion path` | O(V) | Graphs |
| 24 | Adjacency list graph | `V lists + 2E entries` | O(V + E) | Graphs |
| 25 | Square-root space | `new Array(Math.floor(Math.sqrt(n)))` | O(√n) | Extreme |
| 26 | n log n recursive buffers | `log n levels × n buffer` | O(n log n) | Extreme |
| 27 | Cubic 3D array | `Array.from({ length: n }, () => Array.from({ length: n }, () => new Array(n)))` | O(n³) | Extreme |
| 28 | Adjacency matrix graph | `V × V matrix` | O(V²) | Graphs |
| 29 | Bitmask DP table | `new Array(1 << n)` | O(2ⁿ) | Extreme |
| 30 | Factorial space | `one flag per permutation` | O(n!) | Extreme |

## Worked derivations

### 02. One extra 1D array

```js
function prefixSums(values) {
  const prefix = new Array(values.length + 1).fill(0);
  for (let index = 0; index < values.length; index++) {
    prefix[index + 1] = prefix[index] + values[index];
  }
  return prefix;
}
```

The input is excluded from auxiliary space. The `prefix` array has `n + 1` entries, so auxiliary space is `O(n)`. If the caller keeps the returned array, the total space includes it as well.

### 03 and 04. Rectangular and jagged arrays

```js
function grid(rows, columns) {
  return Array.from({ length: rows }, () => new Array(columns).fill(0));
}

function triangle(rows) {
  return Array.from({ length: rows }, (_, row) => new Array(row + 1).fill(0));
}
```

The grid holds `rows × columns` cells: `O(n × m)`. The triangle holds `1 + 2 + … + n = n(n+1)/2` cells: `O(n²)`. A jagged structure is not automatically smaller asymptotically.

### 05 and 06. Frequency arrays

```js
function letterFrequency(text) {
  const counts = new Array(26).fill(0);
  for (const char of text) {
    counts[char.charCodeAt(0) - 97]++;
  }
  return counts;
}
```

If the alphabet is fixed, the array is `O(1)` with respect to the input size. If the key range grows with the input (`new Array(maxValue + 1)`), the space is `O(k)` where `k` is the range, not `O(1)`.

### 07 and 08. Hash-based collections

```js
function unique(values) {
  return new Set(values);
}
```

A set of `d` distinct values is `O(d)`. Two collections alive at the same time add: a `Set` plus an `Array` of `n` is still `O(n)` with a larger constant. Peak live memory is the sum of everything alive at one moment, not the sum of every allocation over the request.

### 09 and 10. Linear and logarithmic recursion depth

```js
function sumTo(n) {
  if (n === 0) return 0;
  return n + sumTo(n - 1); // depth n
}

function binarySearch(values, target, left = 0, right = values.length - 1) {
  if (left > right) return -1;
  const middle = Math.floor((left + right) / 2);
  if (values[middle] === target) return middle;
  if (values[middle] < target) return binarySearch(values, target, middle + 1, right);
  return binarySearch(values, target, left, middle - 1); // depth log n
}
```

`sumTo` has `n` active frames. Recursive binary search has `log n` frames because each call halves the range. Each frame is constant-size in these examples.

### 11. Naive Fibonacci stack

```js
function fib(n) {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2);
}
```

The time is exponential, but the space is not. The call stack follows one branch at a time, so the maximum depth is `n`: `O(n)` stack space. This is a common interview trap.

### 12. Decreasing arrays in recursion

```js
function collectSuffixes(values) {
  if (!values.length) return [];
  return [values.slice(), ...collectSuffixes(values.slice(1))];
}
```

At depth `k`, there is an array of size `n - k` alive. The total live memory is `n + (n - 1) + … + 1 = O(n²)`. The call stack alone is `O(n)`; the arrays dominate.

### 13. Sequential halving buffers

```js
function halveBuffers(values) {
  if (values.length <= 1) return values;
  const half = Math.floor(values.length / 2);
  return halveBuffers(values.slice(half)); // n + n/2 + n/4 + ... = O(n)
}
```

Each recursive call creates a smaller copy, but only one branch is live at a time. The geometric series is bounded by `2n`: `O(n)` total auxiliary space.

### 14 and 15. Tree DFS and BFS

```js
function dfs(node) {
  if (!node) return;
  dfs(node.left);
  dfs(node.right);
}

function bfs(root) {
  const queue = [root];
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    if (node.left) queue.push(node.left);
    if (node.right) queue.push(node.right);
  }
}
```

DFS holds one path from the root to a leaf: `O(h)`, where `h` is the height. BFS holds one level: `O(w)`, where `w` is the maximum width. For a balanced tree, `h = log n` and `w = n/2`; the two bounds are very different in practice.

### 17 and 18. Temporary arrays

```js
function processOneAtATime(values) {
  for (const value of values) {
    const buffer = new Array(values.length).fill(value);
    console.log(buffer[0]);
  }
}

function storeAll(values) {
  const buffers = [];
  for (const value of values) {
    buffers.push(new Array(values.length).fill(value));
  }
  return buffers;
}
```

The first function has `O(n)` peak auxiliary space, even though it allocates `n` arrays over time: each buffer is released before the next. The second keeps every buffer alive, so the peak is `O(n²)`. Peak live memory is the correct model, not total allocation count.

### 19. In-place quick sort

```js
function quickSort(values, left = 0, right = values.length - 1) {
  if (left >= right) return values;
  const pivot = values[right];
  let store = left;

  for (let index = left; index < right; index++) {
    if (values[index] < pivot) {
      [values[store], values[index]] = [values[index], values[store]];
      store++;
    }
  }

  [values[store], values[right]] = [values[right], values[store]];
  quickSort(values, left, store - 1);
  quickSort(values, store + 1, right);
  return values;
}
```

The sort is in place, but the recursion stack is not free: `O(log n)` on average and `O(n)` in the worst case. “In place” means no `O(n)` auxiliary array, not `O(1)` total space.

### 20, 21, and 22. Subsets and permutations

```js
function subsets(values) {
  const result = [];
  const path = [];

  function walk(index) {
    if (index === values.length) {
      result.push([...path]);
      return;
    }
    walk(index + 1);
    path.push(values[index]);
    walk(index + 1);
    path.pop();
  }

  walk(0);
  return result;
}
```

Without the output, the `path` plus the recursion depth is `O(n)`. With the output, there are `2^n` subsets of average length `n/2`, so the output space is `O(n · 2^n)`. Permutations are `O(n · n!)`. Always state whether the output is included.

### 23 and 24. Graph traversals

```js
function adjacencyList(edges, vertexCount) {
  const graph = Array.from({ length: vertexCount }, () => []);
  for (const [from, to] of edges) {
    graph[from].push(to);
    graph[to].push(from);
  }
  return graph;
}
```

An adjacency list stores `V` lists plus `2E` entries: `O(V + E)`. DFS adds a `visited` set of `O(V)` and a recursion path of `O(V)`. An adjacency matrix stores `V²` cells: `O(V²)`. The right choice depends on density, not on fashion.

### 27, 28, and 29. Extreme shapes

```js
function cube(n) {
  return Array.from({ length: n }, () =>
    Array.from({ length: n }, () => new Array(n).fill(0))
  );
}

function matrix(v) {
  return Array.from({ length: v }, () => new Array(v).fill(0));
}

function bitmaskTable(n) {
  return new Array(1 << n).fill(0);
}
```

A 3D array is `O(n³)`, an adjacency matrix is `O(V²)`, and a bitmask table is `O(2^n)`. The bitmask table is only viable for `n ≤ 20`–`22`; beyond that the allocation dominates even if the time were acceptable.

## Complexity derivation

1. **Name the counts.** Input size `n`, distinct values `d`, key range `k`, tree height `h`, tree width `w`, vertices `V`, edges `E`, subset count `2^n`, permutation count `n!`.
2. **List what is alive at the peak.** Auxiliary structures, call frames, and output if it is kept.
3. **Multiply dimensions.** A 2D array is `rows × columns`; a jagged triangle is a sum.
4. **Separate stack from heap.** Recursion depth and allocated buffers add.
5. **State the convention.** Auxiliary versus total, output included or excluded.

| Shape | Peak live space |
| --- | --- |
| Loop with primitives | `O(1)` |
| One array of `n` | `O(n)` |
| `n × m` grid | `O(n × m)` |
| Triangular jagged array | `O(n²)` |
| Fixed alphabet frequency | `O(1)` |
| Frequency by value range `k` | `O(k)` |
| Linear recursion | `O(n)` stack |
| Binary-search recursion | `O(log n)` stack |
| Balanced-tree DFS | `O(log n)` stack |
| Balanced-tree BFS | `O(n)` queue |
| Subsets with output | `O(n · 2^n)` |
| Permutations with output | `O(n · n!)` |
| Adjacency list | `O(V + E)` |
| Adjacency matrix | `O(V²)` |

## Production notes

- Peak live memory per request times concurrency is the number that matters. `O(n)` at `n = 1 MB` with 1,000 concurrent requests is 1 GB before overhead.
- Reuse buffers across iterations where the contract allows it; a new array per request is GC pressure.
- Prefer an index pointer to `shift()` for queues; `shift` is time-expensive, and rebuilding arrays increases allocation.
- For large outputs, stream or paginate instead of materializing `O(n · 2^n)` results.
- Watch closures that capture large objects; they extend the lifetime of data you thought was released.

## Bottlenecks

- Per-request copies of large arrays or strings.
- Recursion depth on linked lists, chains, or skewed trees.
- BFS queues that hold an entire wide level.
- Backtracking output that materializes every subset.
- Adjacency matrices for sparse graphs.
- Memo tables keyed by full input strings.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| In-place mutation | Low auxiliary space | Caller-visible side effects |
| Copy before mutation | Safer contract | `O(n)` extra space |
| DFS | `O(h)` stack | Deep recursion risk |
| BFS | Level-order answers | `O(w)` queue |
| Memoization | Removes repeated time | `O(states)` memory |
| Streaming output | Bounded memory | More complex API and client |

## Common mistakes

- Counting input space as auxiliary.
- Forgetting the recursion stack in an “in-place” algorithm.
- Summing every allocation instead of peak live memory.
- Calling a fixed-size frequency array `O(1)` when the key range grows with the input.
- Omitting the output size in subset and permutation problems.
- Assuming BFS uses less space than DFS; the width can dominate.

## Signals to verify

- You can state the convention before giving the bound.
- You can identify the largest structure alive at the peak.
- You can separate stack depth from heap allocations.
- You can explain why naive Fibonacci is `O(2^n)` time but `O(n)` space.
- You can name when the output changes the space class.

## Key takeaways

- Auxiliary space excludes input; total space includes everything.
- Peak live memory beats total allocation count.
- Recursion depth is space, even when the data is “in place”.
- The output can dominate subsets and permutations.
- Graph representation is a density decision.

## Next

Apply both analyses to the array and string patterns in [Arrays and strings master sheet](/topics/arrays-and-strings-master-sheet).
