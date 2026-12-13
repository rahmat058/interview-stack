---
title: Time-complexity cheat sheet
summary: A reference for deriving Big-O from loops, recurrences, divide-and-conquer, dynamic programming, graphs, sorting, and combinatorial brute force, with JavaScript code shapes and the counting method behind each result.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [dsa, time-complexity, big-o, loops, recursion, sorting, graphs, dynamic-programming]
objectives:
  - Count the innermost operation instead of guessing from the shape
  - Derive the cost of linear, quadratic, logarithmic, and nested loops
  - Read a recurrence and expand it into a closed form
  - Recognize the standard costs of sorting, graphs, and DP
---

## Why this matters in production

Complexity is how engineers predict behavior before production tells them. A p99 jump from 180 ms to 2.4 s at 3,000 requests per second is often a complexity regression: an accidental `O(n²)` scan inside a request, a `shift()` on a large queue, or a per-request sort over a result set that should have been ordered at write time. The difference between `O(n)` and `O(n²)` at `n = 100,000` is roughly 10^5 versus 10^10 operations; no amount of hardware tuning closes that gap.

This lesson is the lookup table. The next two lessons are the derivations. Use this page when you need the cost quickly, and use the derivations when you need to defend the answer in an interview.

## Mental model

```mermaid title="How to read a cost"
flowchart TD
  Code[Look at the code] --> Loop{Is it a loop}
  Loop -->|yes| Count[How many times does the body run]
  Count --> Multiply[Multiply nested bounds]
  Loop -->|no| Rec{Is it recursive}
  Rec -->|yes| Recurrence[Write T(n) from the calls]
  Recurrence --> Expand[Expand or use a known form]
  Rec -->|no| Constant[Constant work]
  Multiply --> Result[Keep the dominant term]
  Expand --> Result
  Constant --> Result
```

> [!INFO]
> Big-O counts how the work grows, not seconds. Drop constants and lower-order terms only after you have counted the actual operations. `2n + 5` becomes `O(n)`; `n² + n` becomes `O(n²)`.

## 1. Loop-based patterns

| Pattern | JavaScript shape | Time |
| --- | --- | --- |
| Single loop | `for (let i = 0; i < n; i++)` | `O(n)` |
| Nested loops | `for (i < n) for (j < n)` | `O(n²)` |
| Triple nested | three `n` loops | `O(n³)` |
| Multiplicative | `for (let i = 1; i < n; i *= 2)` | `O(log n)` |
| Divisive | `for (let i = n; i > 0; i = Math.floor(i / 2))` | `O(log n)` |
| Triangular | `for (i < n) for (j <= i)` | `O(n²)` |
| Constant step | `for (let i = 1; i <= n; i += 3)` | `O(n)` |
| Nested logarithmic | `i *= 2` inside `j *= 2` | `O(log² n)` |
| Linear outer, log inner | `for (i < n) for (j = 1; j <= n; j *= 2)` | `O(n log n)` |
| Halving outer, linear inner | outer `i /= 2`, inner `j <= i` | `O(n)` |
| Harmonic | `for (j = 1; j <= n; j += i)` | `O(n log n)` |
| Square root | `for (let i = 1; i * i <= n; i++)` | `O(√n)` |
| Triangular accumulator | `while (s <= n) { i++; s += i }` | `O(√n)` |

### The four shapes you must be able to derive

```js tab="Linear" group="loops" groupTitle="Linear, triangular, logarithmic, and nested-log loops"
function sum(values) {
  let total = 0;
  for (const value of values) total += value; // n iterations
  return total;
}
```

```js tab="Triangular" group="loops"
function triangle(n) {
  let count = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) count++; // 1 + 2 + ... + n
  }
  return count; // n(n + 1) / 2 -> O(n²)
}
```

```js tab="Logarithmic" group="loops"
function halve(n) {
  let steps = 0;
  for (let value = n; value > 1; value = Math.floor(value / 2)) {
    steps++; // n -> n/2 -> n/4 -> ... -> 1
  }
  return steps; // floor(log2 n) -> O(log n)
}
```

```js tab="Nested logarithmic" group="loops"
function nestedLog(n) {
  let steps = 0;
  for (let i = 1; i < n; i *= 2) {
    for (let j = 1; j < n; j *= 2) steps++; // log n * log n
  }
  return steps; // O(log² n)
}
```

## 2. Recursive patterns

| Pattern | Recurrence | Time |
| --- | --- | --- |
| Linear recursion | `T(n) = T(n - 1) + O(1)` | `O(n)` |
| Binary tree recursion | `T(n) = 2T(n / 2) + O(1)` | `O(n)` |
| Divide and conquer | `T(n) = 2T(n / 2) + O(n)` | `O(n log n)` |
| Naive Fibonacci | `T(n) = T(n - 1) + T(n - 2)` | `O(2^n)` |
| Memoized Fibonacci | one solve per state | `O(n)` |
| Permutations | `T(n) = n · T(n - 1)` | `O(n · n!)` |

```js tab="Linear recursion" group="rec" groupTitle="Three recurrences, three costs"
function sumTo(n) {
  if (n === 0) return 0;
  return n + sumTo(n - 1); // n frames, O(1) each
}
```

```js tab="Naive Fibonacci" group="rec"
function fib(n) {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2); // the call tree branches twice per level
}
```

```js tab="Memoized Fibonacci" group="rec"
function fib(n, memo = new Map()) {
  if (n <= 1) return n;
  if (memo.has(n)) return memo.get(n);
  const value = fib(n - 1, memo) + fib(n - 2, memo);
  memo.set(n, value);
  return value; // n states, O(1) work per state
}
```

## 3. Divide-and-conquer algorithms

| Algorithm | Recurrence | Time |
| --- | --- | --- |
| Binary search | `T(n) = T(n / 2) + O(1)` | `O(log n)` |
| Merge sort | `T(n) = 2T(n / 2) + O(n)` | `O(n log n)` |
| Quick sort, average | `T(n) = 2T(n / 2) + O(n)` | `O(n log n)` |
| Quick sort, worst (sorted pivot) | `T(n) = T(n - 1) + O(n)` | `O(n²)` |
| Quickselect, average | one side only | `O(n)` |

The merge step is what separates `O(n log n)` from `O(n)`: if the combine step is `O(n)`, each level costs `O(n)` and there are `log n` levels.

## 4. Dynamic-programming patterns

| Pattern | Example | Time |
| --- | --- | --- |
| 1D memo or tabulation | Fibonacci, climbing stairs | `O(n)` |
| 2D table | LCS, edit distance, knapsack | `O(n × m)` |
| Interval DP | matrix-chain multiplication | `O(n³)` |
| Subset or bitmask DP | TSP over `n ≤ 20` | `O(2^n · n)` |
| Tree DP | diameter, house robber III | `O(n)` |

The cost is the number of states multiplied by the work per state. `dp[i][j]` over `n × m` states with an `O(1)` transition is `O(n × m)`. An interval DP over all `(left, right)` ranges with an `O(n)` split loop is `O(n³)`.

## 5. Graph algorithms

| Algorithm | Time |
| --- | --- |
| BFS / DFS, adjacency list | `O(V + E)` |
| BFS / DFS, adjacency matrix | `O(V²)` |
| Dijkstra, binary heap | `O((V + E) log V)` |
| Bellman-Ford | `O(V · E)` |
| Floyd-Warshall | `O(V³)` |
| Prim or Kruskal MST | `O(E log V)` or `O(E log E)` |
| Topological sort | `O(V + E)` |
| Union-find with path compression and rank | `O(α(n))` per operation |

## 6. Sorting algorithms

| Algorithm | Best | Average | Worst | Extra space |
| --- | --- | --- | --- | --- |
| Bubble / insertion | `O(n)` | `O(n²)` | `O(n²)` | `O(1)` |
| Selection | `O(n²)` | `O(n²)` | `O(n²)` | `O(1)` |
| Merge sort | `O(n log n)` | `O(n log n)` | `O(n log n)` | `O(n)` |
| Quick sort | `O(n log n)` | `O(n log n)` | `O(n²)` | `O(log n)` stack |
| Heap sort | `O(n log n)` | `O(n log n)` | `O(n log n)` | `O(1)` |
| Counting sort | `O(n + k)` | `O(n + k)` | `O(n + k)` | `O(k)` |
| Radix sort | `O(d(n + k))` | `O(d(n + k))` | `O(d(n + k))` | `O(n + k)` |

## 7. Logarithmic and amortized costs

| Operation | Cost | Why |
| --- | --- | --- |
| Binary search | `O(log n)` | Halves the range each step |
| Heap push/pop | `O(log n)` | Bubble up or down the tree height |
| Heap peek | `O(1)` | Root access |
| Balanced BST insert/delete/search | `O(log n)` | Height stays logarithmic |
| Hash map get/set, average | `O(1)` | Direct bucket access |
| Hash map worst case | `O(n)` | All keys collide |
| Union-find with compression | `O(α(n))` | Inverse Ackermann, effectively constant |
| Dynamic array push, amortized | `O(1)` | Doubling spreads the copy cost |

## 8. Combinatorial and brute-force cases

| Case | Time |
| --- | --- |
| All subsets | `O(2^n)` |
| All permutations | `O(n · n!)` |
| All pairs | `O(n²)` |
| All triples | `O(n³)` |
| Grid with four directions | `O(rows × cols)` |
| Backtracking with pruning | Output-dependent; state the bound |

> [!WARNING]
> `O(2^n)` is fine for `n ≤ 20` and unacceptable for `n = 60`. Always read the constraint before choosing an exhaustive approach. A constraint of `n ≤ 20` is the interviewer telling you that exponential is expected.

## Complexity derivation

1. **Find the innermost statement.** That is the operation you count.
2. **Write how many times each loop runs.** Use the initial value, the bound, and the step.
3. **Multiply nested loops.** Add sequential loops.
4. **For recursion, write the recurrence.** Calls × work per call, plus the base case.
5. **Keep the dominant term.** Drop constants and lower-order terms only at the end.
6. **Name the variable.** `n` is the input size; if there are two inputs, use `n` and `m`. State what each means.

| Code | Count | Result |
| --- | --- | --- |
| `for (i < n) sum += a[i]` | `n` | `O(n)` |
| `for (i < n) for (j < n) count++` | `n²` | `O(n²)` |
| `for (i < n) for (j <= i) count++` | `n(n+1)/2` | `O(n²)` |
| `for (i = 1; i < n; i *= 2) count++` | `log₂ n` | `O(log n)` |
| `for (i < n) for (j = 1; j < n; j *= 2)` | `n log n` | `O(n log n)` |
| `while (n > 1) n = Math.floor(n / 2)` | `log n` | `O(log n)` |
| `for (i * i <= n) count++` | `√n` | `O(√n)` |

## Production notes

- Measure with production-sized data. A micro-benchmark on ten rows cannot show allocation pressure or cache misses.
- A lower Big-O with a large constant can lose at small `n`; merge sort versus insertion sort is the classic example.
- The hidden cost is often allocation: a new array or set inside a loop changes constants and GC pressure even when the Big-O is unchanged.
- Bound the input before the algorithm runs. An unbounded request body turns a linear pass into an outage.
- State the complexity in the pull request or design doc, not only in the interview.

## Bottlenecks

- Accidental `O(n²)` from `includes`, `indexOf`, `shift`, `splice`, or nested filters.
- Re-sorting the same collection on every request.
- Rebuilding a Set or Map inside a loop.
- Using an adjacency matrix for a sparse graph.
- Treating an average-case hash lookup as a guaranteed constant.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| `O(n log n)` sort | Predictable and simple | More work than a linear scan |
| `O(n)` hash pass | Fast average lookup | Extra memory and collision risk |
| `O(log n)` binary search | Tiny search cost | Requires sorted or monotonic input |
| `O(n²)` brute force | Simple and obviously correct | Fails at scale; useful as a baseline |
| Memoization | Removes repeated states | Memory proportional to states |

## Common mistakes

- Counting the outer loop and ignoring the inner bound.
- Calling a nested loop `O(n)` because the inner loop “usually breaks early”.
- Forgetting the `log n` merge cost in divide and conquer.
- Writing `O(2^n)` for a memoized recursion.
- Using the wrong variable in a two-input problem.
- Reporting the best case as the complexity.

## Signals to verify

- You can derive the cost of a loop without running it.
- You can write the recurrence for a recursive function.
- You can explain why merge sort is `O(n log n)` and quick sort worst case is `O(n²)`.
- You can name the state count and transition cost in a DP solution.
- You can spot a hidden quadratic in JavaScript array and string operations.

## Key takeaways

- Count operations, then keep the dominant term.
- Nested bounds multiply; sequential blocks add.
- Recursion cost is calls × work per call.
- DP cost is states × transition cost.
- Read the constraint before choosing the complexity.

## Next

Work through the derivations in [25 time-complexity patterns](/topics/time-complexity-patterns), then analyze memory in [30 space-complexity patterns](/topics/space-complexity-patterns).
