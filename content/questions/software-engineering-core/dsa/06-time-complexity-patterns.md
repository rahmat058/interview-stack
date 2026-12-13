---
lesson: time-complexity-patterns
---

## What is the sum 1 + 2 + 3 + ... + n?

**Difficulty:** beginner
**Tags:** series, triangular, complexity

**Options**
- [x] O(n²), because the sum is n(n+1)/2.
- [ ] O(n), because there are n terms.
- [ ] O(n log n), because the terms grow.
- [ ] O(2^n), because each term is independent.

**Short answer**
The arithmetic series sums to `n(n+1)/2`, which is `O(n²)` after dropping the constant factor.

**Detailed answer**
A triangular loop runs `1, 2, ..., n` iterations. The total is `n(n+1)/2 = (n² + n)/2`. The quadratic term dominates, so the result is `O(n²)`. The number of terms is not the cost; the size of each term matters.

**Follow-up questions**
1. What is the sum of the first n odd numbers?
2. How does the result change for `n² + n + 1`?
3. Why does the `1/2` disappear in Big-O?

**Common mistakes**
- Calling a triangular loop `O(n)`.
- Forgetting the quadratic term.
- Confusing the number of terms with their total size.

---

## What is the growth of n + n/2 + n/4 + n/8 + ...?

**Difficulty:** intermediate
**Tags:** series, geometric, halving

**Options**
- [x] O(n), because the geometric series is bounded by 2n.
- [ ] O(n log n), because there are log n terms.
- [ ] O(log n), because the input halves.
- [ ] O(n²), because the terms add up.

**Short answer**
The geometric series is dominated by its first term and is bounded by `2n`, so the cost is `O(n)`.

**Detailed answer**
The number of terms is `log n`, but the work per level shrinks by half. The sum is `n(1 + 1/2 + 1/4 + ...) < 2n`. Multiplying the number of levels by the first level overcounts this shape; the decreasing bound is what collapses it to linear.

**Follow-up questions**
1. What is the sum if the ratio is 1/3?
2. Why is a halving outer loop with a linear inner loop linear?
3. What shape does produce `O(n log n)`?

**Common mistakes**
- Multiplying `n` by `log n` without checking the per-level work.
- Treating a geometric series as harmonic.
- Forgetting the bound on the infinite series.

---

## What is the growth of the harmonic sum n(1 + 1/2 + 1/3 + ... + 1/n)?

**Difficulty:** advanced
**Tags:** harmonic, series, logarithms

**Options**
- [x] O(n log n), because the harmonic sum grows like log n.
- [ ] O(n), because the series converges.
- [ ] O(log n), because the harmonic sum is logarithmic.
- [ ] O(n²), because there are n terms.

**Short answer**
The harmonic sum is `Θ(log n)`, so multiplying by `n` gives `O(n log n)`.

**Detailed answer**
The harmonic series `1 + 1/2 + ... + 1/n` grows like `ln n + γ`. A loop `for (j = 0; j < n; j += i)` runs `n/i` times, so the total is `n` times the harmonic sum: `O(n log n)`. This shape appears in divisor enumeration and some sieve-like algorithms.

**Follow-up questions**
1. How would you prove the harmonic bound with integrals?
2. What is the cost of the harmonic loop alone, without the outer `n` factor?
3. Which sieve loops are harmonic?

**Common mistakes**
- Assuming the series converges to a constant.
- Forgetting the outer `n` factor.
- Confusing `O(log n)` with the full product.

---

## What is the time and stack cost of naive Fibonacci?

**Difficulty:** advanced
**Tags:** recursion, fibonacci, exponential, call-stack

**Options**
- [x] O(2^n) time and O(n) stack, because only one branch is live at a time.
- [ ] O(n) time and O(2^n) stack, because the tree is wide.
- [ ] O(n log n) time and O(log n) stack.
- [ ] O(n²) time and O(n²) stack.

**Short answer**
Naive Fibonacci is exponential in time but linear in stack depth, because the call tree is traversed depth-first.

**Detailed answer**
Each call branches into two, and the depth is `n`, so the number of calls is exponential (about `φ^n`, commonly written `O(2^n)`). The stack does not hold the whole tree; it holds one root-to-leaf path, so the maximum depth is `n`. Memoization changes the time to `O(n)` and adds `O(n)` table space.

**Follow-up questions**
1. Why is the stack not proportional to the number of calls?
2. What does memoization change and what does it not change?
3. What is the exact base of the exponential growth?

**Common mistakes**
- Assuming exponential time implies exponential stack.
- Forgetting the memo table in the space analysis.
- Calling the call tree balanced.
