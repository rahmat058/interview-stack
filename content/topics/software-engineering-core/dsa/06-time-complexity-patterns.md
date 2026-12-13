---
title: 25 time-complexity patterns
summary: Worked JavaScript derivations for the loop shapes, series, logarithms, square roots, and recurrences that appear in interviews, with a 25-row reference table and the counting method behind every result.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [dsa, time-complexity, series, logarithms, recursion, recurrence, big-o]
objectives:
  - Derive 25 common code shapes from their loop bounds
  - Expand triangular, harmonic, geometric, and logarithmic series
  - Read a recurrence tree and collapse it to a closed form
  - Defend the result line by line in an interview
---

## Why this matters in production

The 25 shapes in this lesson are the ones engineers accidentally write. A triangular inner loop in a report builder, a nested log in a retry tree, a harmonic loop in a cleanup job, or a permutation generator behind an unbounded input are all small code decisions with large operational consequences. The cost model is the same in an interview and in a code review: count the work, name the growth, and decide whether the input bound makes it safe.

## Mental model

```mermaid title="From loop to closed form"
flowchart TD
  Bounds[Read start, bound, step] --> Count[Count iterations]
  Count --> Series{Is it a series}
  Series -->|arithmetic| Arithmetic[n + (n-1) + ... = n(n+1)/2]
  Series -->|geometric| Geometric[n + n/2 + n/4 + ... = 2n]
  Series -->|harmonic| Harmonic[n/1 + n/2 + ... + n/n = n log n]
  Series -->|none| Product[Multiply independent bounds]
  Arithmetic --> Result[Keep dominant term]
  Geometric --> Result
  Harmonic --> Result
  Product --> Result
```

> [!INFO]
> Write the iteration count, not the loop body. `for (let i = 0; i < n; i++)` runs `n` times. `for (let i = 1; i <= n; i *= 2)` runs `floor(log₂ n) + 1` times. The step is the whole story.

## The 25-pattern reference

| # | Pattern | Code shape | Result | Group |
| --- | --- | --- | --- | --- |
| 01 | Single linear loop | `for (let i = 1; i <= n; i++)` | O(n) | Linear |
| 02 | Quadratic nested loops | `for (let i = 0; i < n; i++), for (let j = 0; j < n; j++)` | O(n²) | Nested |
| 03 | Cubic triple loops | `for (let i = 0; i < n; i++), for (let j = 0; j < n; j++), for (let k = 0; k < n; k++)` | O(n³) | Nested |
| 04 | Multiplicative loop | `for (let i = 1; i <= n; i *= 2)` | O(log n) | Logarithmic |
| 05 | Dependent triangular loop | `for (let j = 1; j <= i; j++)` | O(n²) | Nested |
| 06 | Divisive loop | `for (let i = n; i > 0; i = Math.floor(i / 2))` | O(log n) | Logarithmic |
| 07 | Constant step increment | `for (let i = 1; i <= n; i += 3)` | O(n) | Linear |
| 08 | Nested logarithmic loops | `i *= 2 inside i *= 2` | O(log² n) | Logarithmic |
| 09 | Linear outer + log inner | `for (let i = 0; i < n; i++), for (let j = 1; j <= n; j *= 2)` | O(n log n) | Logarithmic |
| 10 | Halving outer + linear inner | `for (let i = n; i > 0; i = Math.floor(i / 2)), inner j <= i` | O(n) | Logarithmic |
| 11 | Cubic outer + log while | `three n-loops then while (x <= k) x *= 2` | O(n³ log n) | Logarithmic |
| 12 | Triangular accumulator | `let s = 1; while (s <= n) { i++; s += i }` | O(√n) | Root & harmonic |
| 13 | Square-root condition | `for (let i = 1; i * i <= n; i++)` | O(√n) | Root & harmonic |
| 14 | Triangular + constant inner | `for (let j = 1; j <= i; j++) then k <= 11` | O(n²) | Nested |
| 15 | Quadratic inner bound | `for (let i = 0; i < n; i++), for (let j = 1; j <= i * i; j++)` | O(n³) | Nested |
| 16 | Half-range + log inner | `n/2 outer, n/2 middle, for (let k = 1; k <= n; k *= 2)` | O(n² log n) | Logarithmic |
| 17 | Constant-iteration outer | `for (let i = n / 2; i <= n; i += 2 * i)` | O(n log n) | Logarithmic |
| 18 | While loop halving input | `while (n > 1) n = Math.floor(n / 2)` | O(log n) | Logarithmic |
| 19 | Harmonic series loop | `for (let j = 1; j <= n; j += i)` | O(n log n) | Root & harmonic |
| 20 | Naive Fibonacci recursion | `fib(n - 1) + fib(n - 2)` | O(2ⁿ) | Recursive |
| 21 | String permutations | `permute(str, answer)` | O(n · n!) | Recursive |
| 22 | Recursive sum | `sum(n - 1) + n` | O(n) | Recursive |
| 23 | Recursive factorial | `n * factorial(n - 1)` | O(n) | Recursive |
| 24 | Merge sort | `T(n) = 2T(n / 2) + O(n)` | O(n log n) | Recursive |
| 25 | Quick sort average | `T(n) = 2T(n / 2) + O(n)` | O(n log n) | Recursive |

## Worked derivations

### 05. Triangular loop

```js
function triangle(n) {
  let count = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) count++;
  }
  return count;
}
```

The inner loop runs `1, 2, 3, …, n` times. The sum is `n(n + 1) / 2`, which is `O(n²)`. The `1/2` is a constant and disappears.

### 04 and 06. Multiplicative and divisive loops

```js
function multiplicative(n) {
  let count = 0;
  for (let i = 1; i <= n; i *= 2) count++;
  return count;
}

function divisive(n) {
  let count = 0;
  for (let i = n; i > 0; i = Math.floor(i / 2)) count++;
  return count;
}
```

Both halve or double the state, so the number of iterations is the number of times you must multiply or divide to reach the bound: `floor(log₂ n) + 1`, or `O(log n)`. The base of the logarithm changes only the constant.

### 08. Nested logarithmic loops

```js
function nestedLog(n) {
  let count = 0;
  for (let i = 1; i <= n; i *= 2) {
    for (let j = 1; j <= n; j *= 2) count++;
  }
  return count;
}
```

The outer loop runs `log n` times and the inner loop runs `log n` times for each outer iteration. `log n × log n = log² n`.

### 09. Linear outer, logarithmic inner

```js
function linearLog(n) {
  let count = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 1; j <= n; j *= 2) count++;
  }
  return count;
}
```

`n` outer iterations times `log n` inner iterations is `O(n log n)`. This is the shape behind “for each item, do a binary search”.

### 10. Halving outer with a linear inner loop

```js
function halvingLinear(n) {
  let count = 0;
  for (let i = n; i > 0; i = Math.floor(i / 2)) {
    for (let j = 0; j < i; j++) count++;
  }
  return count;
}
```

The work is `n + n/2 + n/4 + … + 1`, a geometric series bounded by `2n`. The result is `O(n)`, not `O(n log n)`. The decreasing inner bound is what collapses the cost.

### 12 and 13. Square-root shapes

```js
function squareRootLoop(n) {
  let count = 0;
  for (let i = 1; i * i <= n; i++) count++;
  return count;
}

function triangularAccumulator(n) {
  let count = 0;
  let i = 0;
  let sum = 1;
  while (sum <= n) {
    i++;
    sum += i;
  }
  return count;
}
```

The first loop stops when `i > √n`, so it runs `√n` times. The second adds `1 + 2 + … + i` until the triangular number exceeds `n`; that happens when `i ≈ √(2n)`, so it is also `O(√n)`.

### 15. Quadratic inner bound

```js
function quadraticInner(n) {
  let count = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 1; j <= i * i; j++) count++;
  }
  return count;
}
```

The inner count is `i²`, and the sum is `1² + 2² + … + n² = n(n+1)(2n+1)/6`, which is `O(n³)`. This is the subtle one: a quadratic bound inside a linear loop produces a cubic total, not a quartic one.

> [!WARNING]
> A quadratic inner bound is not automatically `O(n⁴)`. `Σ i²` is `O(n³)`. An `O(n⁴)` shape needs two independent `n` scales, such as `for (i < n) for (j < n) for (k <= i * i)`. Derive the sum instead of multiplying the visible exponents.

### 19. Harmonic loop

```js
function harmonic(n) {
  let count = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j < n; j += i) count++;
  }
  return count;
}
```

The inner loop runs `n / i` times. The total is `n(1 + 1/2 + 1/3 + … + 1/n)`, and the harmonic sum is `O(log n)`, so the result is `O(n log n)`.

### 20. Naive Fibonacci

```js
function fib(n) {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2);
}
```

Each call branches twice and the depth is `n`, so the call tree has up to `2^n` nodes. The tighter bound is `O(φ^n)` where `φ ≈ 1.618`, but interviews accept `O(2^n)`. Memoizing the result reduces it to `O(n)` states.

### 21. Permutations

```js
function permutations(values) {
  const result = [];

  function walk(path, remaining) {
    if (!remaining.length) {
      result.push(path);
      return;
    }
    for (let index = 0; index < remaining.length; index++) {
      walk([...path, remaining[index]], [
        ...remaining.slice(0, index),
        ...remaining.slice(index + 1),
      ]);
    }
  }

  walk([], values);
  return result;
}
```

There are `n!` leaves. Each leaf stores an array of length `n`, so the output cost is `O(n · n!)`. The recursion itself also has `n!` internal nodes.

### 24 and 25. Merge sort and quick sort

```js
function mergeSort(values) {
  if (values.length <= 1) return values;
  const middle = Math.floor(values.length / 2);
  const left = mergeSort(values.slice(0, middle));
  const right = mergeSort(values.slice(middle));
  return merge(left, right);
}
```

`T(n) = 2T(n/2) + O(n)` gives `log n` levels with `O(n)` merge work per level: `O(n log n)`. Quick sort has the same average recurrence, but a bad pivot produces `T(n) = T(n-1) + O(n)`, which is `O(n²)`.

## Complexity derivation

| Shape | Iterations | Result |
| --- | --- | --- |
| Independent nested loops | `n × n` | `O(n²)` |
| Triangular | `n(n+1)/2` | `O(n²)` |
| Geometric halving | `n + n/2 + … + 1 < 2n` | `O(n)` |
| Harmonic | `n(1 + 1/2 + … + 1/n)` | `O(n log n)` |
| Multiplicative | `log₂ n` | `O(log n)` |
| Sum of squares | `n(n+1)(2n+1)/6` | `O(n³)` |
| Branching recursion | `2^n` nodes | `O(2^n)` |
| Permutations | `n!` leaves × `n` output | `O(n · n!)` |

## Production notes

- The input bound is part of the algorithm choice. `O(n²)` at `n = 2,000` is fine; at `n = 200,000` it is an outage.
- Watch for hidden quadratics: `includes`, `indexOf`, `shift`, `splice(0, …)`, and repeated string concatenation.
- A geometric series is your friend: halving the work at each level is linear, not linearithmic.
- Measure the real input distribution; the average case is the one production sees most days.

## Bottlenecks

- Triangular loops inside per-request handlers.
- Nested logarithms in retry or batch trees.
- Permutation or subset generation over unbounded input.
- Naive recursive Fibonacci in a hot path.
- Quick sort with a first-element pivot on already-sorted data.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| `O(n²)` baseline | Simple and correct | Fails on large inputs |
| `O(n log n)` sort | Predictable | More work than a linear scan |
| Memoization | Removes repeated states | `O(states)` memory |
| Permutation output | Complete answer | `O(n · n!)` time and space |
| Square-root scan | Simple primality check | Still linear for many queries |

## Common mistakes

- Treating a decreasing inner bound as a full `n` bound.
- Forgetting that a geometric sum is dominated by its first term.
- Calling a branching recursion `O(n)` because the depth is `n`.
- Forgetting the output cost of permutations and subsets.
- Trusting a memorized label instead of re-deriving the sum.

## Signals to verify

- You can write the iteration count for each loop before naming the result.
- You can expand a recurrence one level and see the pattern.
- You can explain why `n + n/2 + n/4 + … = O(n)`.
- You can distinguish `O(n log n)` from `O(n²)` by the inner bound.
- You can spot a harmonic loop in a cleanup or divisor problem.

## Key takeaways

- Count iterations, then sum the series.
- Triangular is `O(n²)`; halving is `O(n)`; harmonic is `O(n log n)`.
- Branching recursion is exponential unless states repeat.
- Output size counts in the complexity.
- Always re-derive the shape you actually wrote.

## Next

Analyze memory with the same rigor in [30 space-complexity patterns](/topics/space-complexity-patterns).
