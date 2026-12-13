---
lesson: pattern-identification
---

## Contiguous subarray, longest, and a validity condition. Which pattern?

**Difficulty:** beginner
**Tags:** sliding-window, contiguous, pattern-identification

**Options**
- [x] Variable sliding window, because the range is contiguous and the condition defines validity.
- [ ] Two pointers from opposite ends, because both ends move.
- [ ] Binary search, because the answer is a length.
- [ ] Backtracking, because every subarray is a choice.

**Short answer**
A contiguous range with a longest/shortest validity condition is a variable sliding window.

**Detailed answer**
The window expands the right edge and shrinks the left edge until the condition is valid again. The invariant is the condition itself. Two pointers from opposite ends do not preserve contiguity, binary search needs a monotone predicate on indices, and backtracking enumerates combinations rather than ranges.

**Follow-up questions**
1. When does the condition break a sliding window?
2. What changes for a fixed window size k?
3. What is the time and space cost?

**Common mistakes**
- Using a window with negative values and a sum condition.
- Forgetting to update the window state when shrinking.
- Treating a subsequence as contiguous.

---

## Fewest edges from a source to a target in an unweighted graph. Which tool?

**Difficulty:** beginner
**Tags:** graph, bfs, shortest-path

**Options**
- [x] BFS, because the first time it reaches a node it has the fewest edges.
- [ ] Dijkstra, because it also finds shortest paths.
- [ ] Bellman-Ford, because it handles every graph.
- [ ] Floyd-Warshall, because it computes all pairs.

**Short answer**
BFS gives the fewest-edge path in an unweighted graph in `O(V + E)`.

**Detailed answer**
BFS explores by distance, so the first arrival has the minimum number of edges. Dijkstra works but adds a heap cost with no benefit when every edge has the same weight. Bellman-Ford is for negative weights, and Floyd-Warshall is for all-pairs queries on small graphs.

**Follow-up questions**
1. What changes when edges have non-negative weights?
2. When would you use DFS instead?
3. Why is marking visited at enqueue time important?

**Common mistakes**
- Using DFS for fewest edges.
- Using Dijkstra with negative weights.
- Marking visited on dequeue and bloating the queue.

---

## Top-k terms from an unbounded stream. Which structure?

**Difficulty:** intermediate
**Tags:** heap, top-k, streaming

**Options**
- [x] A heap of size k, because it keeps only the current best candidates.
- [ ] A full sort after every item, because it guarantees order.
- [ ] A hash map, because counts are needed.
- [ ] A trie, because the items are strings.

**Short answer**
A bounded heap gives `O(n log k)` time and `O(k)` space for a stream.

**Detailed answer**
Keep a min-heap of size `k`; push each item and pop when the size exceeds `k`. The heap holds the best candidates seen so far, so the memory does not grow with the stream. A full sort per item is `O(n log n)` per refresh and a hash map alone does not maintain the top-k order.

**Follow-up questions**
1. What changes for k-th largest instead of top-k?
2. How would you handle ties?
3. When is a full sort simpler and fast enough?

**Common mistakes**
- Using an unbounded heap.
- Sorting the whole stream on every update.
- Forgetting the `O(log k)` update cost.

---

## All valid subsets or permutations. Which paradigm?

**Difficulty:** beginner
**Tags:** backtracking, subsets, permutations

**Options**
- [x] Backtracking, because every step has multiple choices and all answers are required.
- [ ] Greedy, because each choice is locally best.
- [ ] Binary search, because the answer space is ordered.
- [ ] Two pointers, because the input is an array.

**Short answer**
All valid combinations or orderings point to backtracking with choose, explore, and unchoose.

**Detailed answer**
Backtracking enumerates the decision tree and prunes invalid branches. The output is exponential by definition: `2^n` subsets or `n!` permutations. Greedy commits to one path, binary search needs a monotone predicate, and two pointers do not enumerate choices.

**Follow-up questions**
1. What pruning would you add for a constraint problem?
2. How do you avoid duplicate subsets?
3. When is DP a better fit than backtracking?

**Common mistakes**
- Forgetting to undo the choice.
- Counting when only an optimum is required.
- Ignoring duplicate inputs.

---

## The same state is solved repeatedly and optimal substructure holds. Which paradigm?

**Difficulty:** intermediate
**Tags:** dynamic-programming, memoization, pattern-identification

**Options**
- [x] Dynamic programming, because caching each state removes the repeated work.
- [ ] Divide and conquer, because the problem splits.
- [ ] Greedy, because the best local choice is enough.
- [ ] Sliding window, because the state is contiguous.

**Short answer**
Repeated states plus optimal substructure is the DP signal; the state variables choose the DP type.

**Detailed answer**
Define the state, write the recurrence, and cache it with memoization or tabulation. Divide and conquer has independent subproblems with no overlap; greedy commits to a local choice without exploring alternatives; a sliding window maintains a contiguous range. If the state repeats, DP is the direct fit.

**Follow-up questions**
1. How do the state variables choose the DP table shape?
2. When can you reduce the table to one dimension?
3. What is the difference between memoization and tabulation?

**Common mistakes**
- Using greedy without a proof.
- Defining a state that does not capture the decision.
- Forgetting the base case.

---

## Subarray with Given XOR

Count the subarrays whose XOR equals k. Example: `arr = [4,2,2,6,4], k = 6` returns `4`.

**Difficulty:** intermediate
**Tags:** array, prefix-xor-hashmap, interview

**Options**
- [x] Prefix XOR + HashMap: A prefix XOR seen before means the middle XOR equals k. (O(n) time)
- [ ] Max product subarray: Track both the maximum and minimum product because a negative flips them. (O(n) time)
- [ ] Two pointers — palindrome: Compare from both ends, skipping non-alphanumeric characters. (O(n) time)
- [ ] Two pointer — opposite ends: Move the shorter wall inward. A taller wall can only improve the area. (O(n) time)

**Short answer**
Use prefix xor + hashmap. The optimized solution runs in O(n) time and O(n) space. A prefix XOR seen before means the middle XOR equals k.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(1) | Every start/end pair is XORed. |
| Optimized | O(n) | O(n) | Store prefix XOR frequencies in a Map. |

```js tab="Brute force" group="solution-subarray-xor" groupTitle="Subarray with Given XOR: brute force vs optimized"
function countSubarraysWithXor(arr, k) {
  let count = 0;

  for (let start = 0; start < arr.length; start++) {
    let xor = 0;
    for (let end = start; end < arr.length; end++) {
      xor ^= arr[end];
      if (xor === k) count++;
    }
  }

  return count;
}
```

```js tab="Optimized" group="solution-subarray-xor"
function countSubarraysWithXor(arr, k) {
  const seen = new Map([[0, 1]]);
  let prefix = 0;
  let count = 0;

  for (const value of arr) {
    prefix ^= value;
    count += seen.get(prefix ^ k) ?? 0;
    seen.set(prefix, (seen.get(prefix) ?? 0) + 1);
  }

  return count;
}
```

Invariant: A prefix XOR seen before means the middle XOR equals k. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

**Follow-up questions**
1. What invariant does the optimized loop maintain, and where would you state it in code?
2. Which input shape makes the brute force unacceptable at production scale?
3. What edge case would you test before shipping this solution?

**Common mistakes**
- Jumping to the optimized pattern without stating the brute force and its complexity.
- Moving a pointer or shrinking a window without proving the invariant still holds.
- Testing only the happy path and missing empty, single-element, or duplicate inputs.
- Claiming the asymptotic bound without checking the actual loop or pointer movement.

---

## Maximum Product Subarray

Find the contiguous subarray with the largest product and return that product. Example: `nums = [2,3,-2,4]` returns `6`.

**Difficulty:** intermediate
**Tags:** array, max-product-subarray, interview

**Options**
- [x] Max product subarray: Track both the maximum and minimum product because a negative flips them. (O(n) time)
- [ ] Binary search — answer: The hours needed decrease as speed increases, so binary search the speed. (O(n log max pile) time)
- [ ] Pattern matching — KMP: The LPS table avoids rechecking characters after a mismatch. (O(n + m) time)
- [ ] Sliding window — fixed: Slide the window by adding one value and removing one value. (O(n) time)

**Short answer**
Use max product subarray. The optimized solution runs in O(n) time and O(1) space. Track both the maximum and minimum product because a negative flips them.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(1) | Every subarray product is computed. |
| Optimized | O(n) | O(1) | Maximum and minimum products are updated together. |

```js tab="Brute force" group="solution-max-product-subarray" groupTitle="Maximum Product Subarray: brute force vs optimized"
function maxProduct(nums) {
  let best = -Infinity;

  for (let start = 0; start < nums.length; start++) {
    let product = 1;
    for (let end = start; end < nums.length; end++) {
      product *= nums[end];
      best = Math.max(best, product);
    }
  }

  return best;
}
```

```js tab="Optimized" group="solution-max-product-subarray"
function maxProduct(nums) {
  let max = nums[0];
  let min = nums[0];
  let best = nums[0];

  for (let i = 1; i < nums.length; i++) {
    const candidates = [nums[i], max * nums[i], min * nums[i]];
    max = Math.max(...candidates);
    min = Math.min(...candidates);
    best = Math.max(best, max);
  }

  return best;
}
```

Invariant: Track both the maximum and minimum product because a negative flips them. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

**Follow-up questions**
1. What invariant does the optimized loop maintain, and where would you state it in code?
2. Which input shape makes the brute force unacceptable at production scale?
3. What edge case would you test before shipping this solution?

**Common mistakes**
- Jumping to the optimized pattern without stating the brute force and its complexity.
- Moving a pointer or shrinking a window without proving the invariant still holds.
- Testing only the happy path and missing empty, single-element, or duplicate inputs.
- Claiming the asymptotic bound without checking the actual loop or pointer movement.

---

## Longest Subarray with 0 Sum

Return the length of the longest contiguous subarray whose sum is zero. Example: `nums = [15,-2,2,-8,1,7,10,23]` returns `5`.

**Difficulty:** intermediate
**Tags:** array, subarray-xor-sum, interview

**Options**
- [x] Subarray XOR / sum: The first time a prefix sum appears fixes the best start index. (O(n) time)
- [ ] Sliding window — longest: Jump the left edge past the last occurrence of a repeated character. (O(n) time)
- [ ] Pattern matching — Rabin-Karp: A 20-bit rolling mask replaces full string comparisons. (O(n) time)
- [ ] Sliding window — variable: Grow the right edge, then shrink the left edge while valid. (O(n) time)

**Short answer**
Use subarray xor / sum. The optimized solution runs in O(n) time and O(n) space. The first time a prefix sum appears fixes the best start index.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(1) | Every subarray is summed. |
| Optimized | O(n) | O(n) | A Map stores the first index of each prefix sum. |

```js tab="Brute force" group="solution-longest-zero-sum" groupTitle="Longest Subarray with 0 Sum: brute force vs optimized"
function longestZeroSumSubarray(nums) {
  let best = 0;

  for (let start = 0; start < nums.length; start++) {
    let sum = 0;
    for (let end = start; end < nums.length; end++) {
      sum += nums[end];
      if (sum === 0) best = Math.max(best, end - start + 1);
    }
  }

  return best;
}
```

```js tab="Optimized" group="solution-longest-zero-sum"
function longestZeroSumSubarray(nums) {
  const firstIndex = new Map([[0, -1]]);
  let sum = 0;
  let best = 0;

  for (let i = 0; i < nums.length; i++) {
    sum += nums[i];

    if (!firstIndex.has(sum)) {
      firstIndex.set(sum, i);
    } else {
      best = Math.max(best, i - firstIndex.get(sum));
    }
  }

  return best;
}
```

Invariant: The first time a prefix sum appears fixes the best start index. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

**Follow-up questions**
1. What invariant does the optimized loop maintain, and where would you state it in code?
2. Which input shape makes the brute force unacceptable at production scale?
3. What edge case would you test before shipping this solution?

**Common mistakes**
- Jumping to the optimized pattern without stating the brute force and its complexity.
- Moving a pointer or shrinking a window without proving the invariant still holds.
- Testing only the happy path and missing empty, single-element, or duplicate inputs.
- Claiming the asymptotic bound without checking the actual loop or pointer movement.

---

## Koko Eating Bananas

Find the minimum eating speed that lets Koko finish all piles within h hours. Example: `piles = [3,6,7,11], h = 8` returns `4`.

**Difficulty:** intermediate
**Tags:** array, binary-search-answer, interview

**Options**
- [x] Binary search — answer: The hours needed decrease as speed increases, so binary search the speed. (O(n log max pile) time)
- [ ] Sliding window — minimum: Expand until valid, then shrink while the window stays valid. (O(n + m) time)
- [ ] Pattern matching — Z-algorithm: Build the Z array for pattern + separator + text, then read full matches. (O(n + m) time)
- [ ] Monotonic window: A monotonic deque keeps candidate indices in decreasing value order. (O(n) time)

**Short answer**
Use binary search — answer. The optimized solution runs in O(n log max pile) time and O(1) space. The hours needed decrease as speed increases, so binary search the speed.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n·max pile) | O(1) | Every speed is tested linearly. |
| Optimized | O(n log max pile) | O(1) | Binary search over the answer range. |

```js tab="Brute force" group="solution-koko-bananas" groupTitle="Koko Eating Bananas: brute force vs optimized"
function minEatingSpeed(piles, h) {
  const maxPile = Math.max(...piles);

  for (let speed = 1; speed <= maxPile; speed++) {
    let hours = 0;
    for (const pile of piles) hours += Math.ceil(pile / speed);
    if (hours <= h) return speed;
  }

  return maxPile;
}
```

```js tab="Optimized" group="solution-koko-bananas"
function minEatingSpeed(piles, h) {
  let left = 1;
  let right = Math.max(...piles);

  while (left < right) {
    const speed = Math.floor((left + right) / 2);

    let hours = 0;
    for (const pile of piles) hours += Math.ceil(pile / speed);

    if (hours <= h) right = speed;
    else left = speed + 1;
  }

  return left;
}
```

Invariant: The hours needed decrease as speed increases, so binary search the speed. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

**Follow-up questions**
1. What invariant does the optimized loop maintain, and where would you state it in code?
2. Which input shape makes the brute force unacceptable at production scale?
3. What edge case would you test before shipping this solution?

**Common mistakes**
- Jumping to the optimized pattern without stating the brute force and its complexity.
- Moving a pointer or shrinking a window without proving the invariant still holds.
- Testing only the happy path and missing empty, single-element, or duplicate inputs.
- Claiming the asymptotic bound without checking the actual loop or pointer movement.

---

## Trapping Rain Water

Given elevation heights, return how much rain water can be trapped between the bars. Example: `height = [0,1,0,2,1,0,1,3,2,1,2,1]` returns `6`.

**Difficulty:** advanced
**Tags:** array, two-pointer-opposite-ends, interview

**Options**
- [x] Two pointer — opposite ends: Move the side with the smaller wall; the other side is already tall enough. (O(n) time)
- [ ] Prefix sum + HashMap: A prefix sum seen before means the difference equals k. (O(n) time)
- [ ] Binary search — answer: The hours needed decrease as speed increases, so binary search the speed. (O(n log max pile) time)
- [ ] Pattern matching — Z-algorithm: Build the Z array for pattern + separator + text, then read full matches. (O(n + m) time)

**Short answer**
Use two pointer — opposite ends. The optimized solution runs in O(n) time and O(1) space. Move the side with the smaller wall; the other side is already tall enough.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(1) | Each bar rescans both sides. |
| Optimized | O(n) | O(1) | Two pointers and two running maxima. |

```js tab="Brute force" group="solution-trapping-rain-water" groupTitle="Trapping Rain Water: brute force vs optimized"
function trap(height) {
  let water = 0;

  for (let i = 1; i < height.length - 1; i++) {
    let leftMax = 0;
    let rightMax = 0;

    for (let left = 0; left <= i; left++) {
      leftMax = Math.max(leftMax, height[left]);
    }

    for (let right = i; right < height.length; right++) {
      rightMax = Math.max(rightMax, height[right]);
    }

    water += Math.min(leftMax, rightMax) - height[i];
  }

  return water;
}
```

```js tab="Optimized" group="solution-trapping-rain-water"
function trap(height) {
  let left = 0;
  let right = height.length - 1;
  let leftMax = 0;
  let rightMax = 0;
  let water = 0;

  while (left < right) {
    if (height[left] < height[right]) {
      leftMax = Math.max(leftMax, height[left]);
      water += leftMax - height[left];
      left++;
    } else {
      rightMax = Math.max(rightMax, height[right]);
      water += rightMax - height[right];
      right--;
    }
  }

  return water;
}
```

Invariant: Move the side with the smaller wall; the other side is already tall enough. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

**Follow-up questions**
1. What invariant does the optimized loop maintain, and where would you state it in code?
2. Which input shape makes the brute force unacceptable at production scale?
3. What edge case would you test before shipping this solution?

**Common mistakes**
- Jumping to the optimized pattern without stating the brute force and its complexity.
- Moving a pointer or shrinking a window without proving the invariant still holds.
- Testing only the happy path and missing empty, single-element, or duplicate inputs.
- Claiming the asymptotic bound without checking the actual loop or pointer movement.
