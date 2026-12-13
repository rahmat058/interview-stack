---
lesson: time-complexity-cheatsheet
---

## How many times does `for (let i = 1; i <= n; i *= 2)` iterate?

**Difficulty:** beginner
**Tags:** loops, logarithmic, big-o

**Options**
- [x] O(log n), because the index doubles each step.
- [ ] O(n), because the bound is n.
- [ ] O(n log n), because the index grows.
- [ ] O(1), because the loop is short.

**Short answer**
Doubling reaches `n` in `log₂ n` steps, so the loop is `O(log n)`.

**Detailed answer**
The values are `1, 2, 4, 8, ...`, and the loop stops when the value exceeds `n`. That is `floor(log₂ n) + 1` iterations. The bound `n` sets the stopping point, not the count.

**Follow-up questions**
1. What is the count for `i *= 3`?
2. How does the base of the logarithm affect Big-O?
3. What is the cost of a loop that halves `n`?

**Common mistakes**
- Reading the bound as the iteration count.
- Calling it `O(n)` because the condition mentions `n`.
- Forgetting the `+1` when the exact count matters.

---

## What is the cost of the recurrence T(n) = 2T(n/2) + O(n)?

**Difficulty:** intermediate
**Tags:** recurrence, divide-and-conquer, merge-sort

**Options**
- [x] O(n log n), because there are log n levels with O(n) work each.
- [ ] O(n), because the halves shrink.
- [ ] O(n²), because there are two recursive calls.
- [ ] O(log n), because the input halves.

**Short answer**
Each level costs `O(n)` and the recursion has `log n` levels, giving `O(n log n)`.

**Detailed answer**
Level 0 has one call with `n` work; level 1 has two calls with `n/2` work each, still `n`; level `k` has `2^k` calls with `n/2^k` work each, still `n`. There are `log n` levels, so the total is `n log n`. Merge sort and average quick sort follow this form.

**Follow-up questions**
1. What changes if the combine step is `O(1)`?
2. Which recurrence gives `O(n²)` for quick sort?
3. How does the master theorem classify this case?

**Common mistakes**
- Multiplying the two calls without the merge cost.
- Assuming two recursive calls always mean `O(n²)`.
- Forgetting the number of levels.

---

## Which operation is amortized O(1) on a JavaScript array?

**Difficulty:** intermediate
**Tags:** arrays, amortized, javascript

**Options**
- [x] `push` at the end, because the array doubles occasionally.
- [ ] `shift` from the front, because it removes one element.
- [ ] `splice` in the middle, because it edits in place.
- [ ] `sort`, because it uses an optimized algorithm.

**Short answer**
`push` is amortized `O(1)`; `shift`, middle `splice`, and `sort` are not.

**Detailed answer**
A dynamic array grows by reallocating and copying when capacity is exhausted. The copy costs `O(n)`, but it happens geometrically less often, so the amortized cost per push is `O(1)`. `shift` moves every remaining element, and middle `splice` does the same: `O(n)` per call.

**Follow-up questions**
1. What is the worst-case cost of a single `push`?
2. Why is a loop of `shift()` calls `O(n²)`?
3. How would you implement an `O(1)` queue?

**Common mistakes**
- Calling every array operation constant time.
- Confusing amortized with worst case.
- Using `shift` inside a BFS loop.

---

## How should you describe a hash map lookup?

**Difficulty:** intermediate
**Tags:** hashing, average-case, worst-case

**Options**
- [x] O(1) average and O(n) worst case when all keys collide.
- [ ] O(log n) always, because the map is ordered.
- [ ] O(1) worst case, because hashing is deterministic.
- [ ] O(n) average, because it stores n entries.

**Short answer**
Hash maps are `O(1)` average and `O(n)` worst case; the average assumes a good hash and bounded collisions.

**Detailed answer**
A good hash distributes keys across buckets, so lookup inspects a constant number of entries on average. A pathological hash or adversarial input can put every key in one bucket, making lookup linear. Ordered structures such as a balanced tree give `O(log n)` guaranteed, which is a different trade-off.

**Follow-up questions**
1. What makes a hash function good for string keys?
2. How does a JavaScript `Map` handle collisions?
3. When would you choose a sorted structure over a hash map?

**Common mistakes**
- Promising `O(1)` worst case.
- Ignoring the memory cost of the table.
- Using mutable objects as keys without a stable identity.
