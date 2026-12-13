---
title: Array pattern solutions — 72 interview problems
summary: "The 72-problem array pattern bank solved in JavaScript, grouped by two pointers, Dutch partition, fixed and variable windows, monotonic deques, prefix sums, prefix XOR, 2D prefix sums, Kadane, products, subarray counting, and binary search."
difficulty: advanced
catalogTracks: [software-engineering-core]
tags: [dsa, arrays, patterns, two-pointers, sliding-window, prefix-sum, binary-search, interview]
objectives:
  - Match each array prompt to its pattern before writing code
  - Implement the optimal solution with the invariant stated
  - Compare time and space costs across brute force, window, prefix, and binary-search approaches
---

## How to use this lesson

Read the prompt, name the pattern, then read the solution. Every entry states the invariant that makes the pointers, window, or prefix valid. If you cannot state that invariant in one sentence, the pattern is not ready for an interview.

The problem numbers follow the 72-problem array index; duplicates in that index are split into distinct variants here so each heading and each solution is unique.

## Pattern map

```mermaid title="Choosing an array pattern"
flowchart TD
  Q[Array prompt] --> Sorted{Sorted or orderable?}
  Sorted -->|Yes| TP[Two pointers]
  Sorted -->|No| Window{Contiguous subarray?}
  Window -->|Yes, positive values| SW[Sliding window]
  Window -->|Yes, exact sum or xor| PF[Prefix sum or prefix xor]
  Window -->|No| BS{Monotonic answer space?}
  BS -->|Yes| BA[Binary search on answer]
  BS -->|No| DP[Kadane, product DP, or counting]
```

> [!INFO]
> Prefix sums turn a range query into a subtraction. Prefix XOR turns a range XOR into a constant-time operation because `x ^ x = 0`.

> [!WARNING]
> A sliding window only works when extending the window cannot make an invalid state valid again. That is true for positive numbers and for at-most-k constraints; it is false for arbitrary negative values and exact sums. Use prefix sums there.

## 1. Two pointers — opposite ends

### 1. Two Sum II (sorted input)

Move the left pointer up when the sum is too small and the right pointer down when it is too large.

```js
function twoSumSorted(numbers, target) {
  let left = 0;
  let right = numbers.length - 1;

  while (left < right) {
    const sum = numbers[left] + numbers[right];
    if (sum === target) return [left + 1, right + 1];
    if (sum < target) left++;
    else right--;
  }

  return [-1, -1];
}
```

**Time:** O(n). **Space:** O(1).

### 2. 3Sum

Sort, fix one value, then run the opposite-end two-pointer scan over the rest while skipping duplicate triples.

```js
function threeSum(nums) {
  const values = [...nums].sort((a, b) => a - b);
  const result = [];

  for (let first = 0; first < values.length - 2; first++) {
    if (first > 0 && values[first] === values[first - 1]) continue;

    let left = first + 1;
    let right = values.length - 1;

    while (left < right) {
      const sum = values[first] + values[left] + values[right];

      if (sum === 0) {
        result.push([values[first], values[left], values[right]]);
        left++;
        right--;
        while (left < right && values[left] === values[left - 1]) left++;
        while (left < right && values[right] === values[right + 1]) right--;
      } else if (sum < 0) {
        left++;
      } else {
        right--;
      }
    }
  }

  return result;
}
```

**Time:** O(n²). **Space:** O(1) auxiliary, excluding the output.

### 3. 4Sum

Add a second fixed loop to 3Sum. Sorting and skipping equal values prevents duplicate quadruples.

```js
function fourSum(nums, target) {
  const values = [...nums].sort((a, b) => a - b);
  const result = [];

  for (let first = 0; first < values.length - 3; first++) {
    if (first > 0 && values[first] === values[first - 1]) continue;

    for (let second = first + 1; second < values.length - 2; second++) {
      if (second > first + 1 && values[second] === values[second - 1]) continue;

      let left = second + 1;
      let right = values.length - 1;

      while (left < right) {
        const sum =
          values[first] + values[second] + values[left] + values[right];

        if (sum === target) {
          result.push([
            values[first],
            values[second],
            values[left],
            values[right],
          ]);
          left++;
          right--;
          while (left < right && values[left] === values[left - 1]) left++;
          while (left < right && values[right] === values[right + 1]) right--;
        } else if (sum < target) {
          left++;
        } else {
          right--;
        }
      }
    }
  }

  return result;
}
```

**Time:** O(n³). **Space:** O(1) auxiliary, excluding the output.

### 4. Container With Most Water

The area is limited by the shorter wall, so moving the taller wall inward can never improve the area. Move the shorter wall.

```js
function maxArea(height) {
  let left = 0;
  let right = height.length - 1;
  let best = 0;

  while (left < right) {
    const width = right - left;
    const area = width * Math.min(height[left], height[right]);
    if (area > best) best = area;

    if (height[left] < height[right]) left++;
    else right--;
  }

  return best;
}
```

**Time:** O(n). **Space:** O(1).

### 5. Trapping Rain Water

Track the maximum wall seen from each side. The lower side determines how much water the current column can hold.

```js
function trap(height) {
  let left = 0;
  let right = height.length - 1;
  let leftMax = 0;
  let rightMax = 0;
  let water = 0;

  while (left < right) {
    if (height[left] < height[right]) {
      if (height[left] >= leftMax) leftMax = height[left];
      else water += leftMax - height[left];
      left++;
    } else {
      if (height[right] >= rightMax) rightMax = height[right];
      else water += rightMax - height[right];
      right--;
    }
  }

  return water;
}
```

**Time:** O(n). **Space:** O(1).

### 6. Valid Palindrome

Skip non-alphanumeric characters from both ends, then compare case-insensitively.

```js
function isPalindromeString(value) {
  let left = 0;
  let right = value.length - 1;
  const isAlphanumeric = (character) => /[a-z0-9]/i.test(character);

  while (left < right) {
    while (left < right && !isAlphanumeric(value[left])) left++;
    while (left < right && !isAlphanumeric(value[right])) right--;

    if (value[left].toLowerCase() !== value[right].toLowerCase()) return false;
    left++;
    right--;
  }

  return true;
}
```

**Time:** O(n). **Space:** O(1).

### 7. Reverse a sorted array in place

Swap the ends and walk inward. The sorted order is intentionally destroyed.

```js
function reverseSortedInPlace(values) {
  let left = 0;
  let right = values.length - 1;

  while (left < right) {
    [values[left], values[right]] = [values[right], values[left]];
    left++;
    right--;
  }

  return values;
}
```

**Time:** O(n). **Space:** O(1).

### 8. Minimum difference pair in a sorted array

The closest pair must be adjacent in sorted order. One scan is enough.

```js
function minimumDifferencePair(values) {
  if (values.length < 2) return null;

  let best = Infinity;
  let pair = null;

  for (let index = 1; index < values.length; index++) {
    const difference = values[index] - values[index - 1];
    if (difference < best) {
      best = difference;
      pair = [values[index - 1], values[index]];
    }
  }

  return pair;
}
```

**Time:** O(n). **Space:** O(1).

## 2. Two pointers — same direction

### 9. Remove Duplicates from Sorted Array

`read` scans every value; `write` marks the end of the compacted unique prefix.

```js
function removeDuplicates(nums) {
  if (nums.length === 0) return 0;

  let write = 1;
  for (let read = 1; read < nums.length; read++) {
    if (nums[read] !== nums[write - 1]) {
      nums[write] = nums[read];
      write++;
    }
  }

  return write;
}
```

**Time:** O(n). **Space:** O(1).

### 10. Remove Duplicates from Sorted Array II

Keep at most two copies of each value by comparing the current value with the value two positions behind the write pointer.

```js
function removeDuplicatesAtMostTwice(nums) {
  let write = 0;

  for (let read = 0; read < nums.length; read++) {
    if (write < 2 || nums[write - 2] !== nums[read]) {
      nums[write] = nums[read];
      write++;
    }
  }

  return write;
}
```

**Time:** O(n). **Space:** O(1).

### 11. Remove Element

Every value that is not the target gets written into the compacted prefix.

```js
function removeElement(nums, target) {
  let write = 0;

  for (let read = 0; read < nums.length; read++) {
    if (nums[read] !== target) {
      nums[write] = nums[read];
      write++;
    }
  }

  return write;
}
```

**Time:** O(n). **Space:** O(1).

### 12. Move Zeroes

Write every non-zero value forward, then fill the tail with zeroes. Relative order is preserved.

```js
function moveZeroes(nums) {
  let write = 0;

  for (let read = 0; read < nums.length; read++) {
    if (nums[read] !== 0) {
      nums[write] = nums[read];
      write++;
    }
  }

  while (write < nums.length) {
    nums[write] = 0;
    write++;
  }

  return nums;
}
```

**Time:** O(n). **Space:** O(1).

### 13. Squares of a Sorted Array

The largest square comes from one of the two ends. Fill the output from the back.

```js
function sortedSquares(nums) {
  const result = new Array(nums.length);
  let left = 0;
  let right = nums.length - 1;
  let write = nums.length - 1;

  while (left <= right) {
    const leftSquare = nums[left] * nums[left];
    const rightSquare = nums[right] * nums[right];

    if (leftSquare > rightSquare) {
      result[write] = leftSquare;
      left++;
    } else {
      result[write] = rightSquare;
      right--;
    }
    write--;
  }

  return result;
}
```

**Time:** O(n). **Space:** O(n).

### 14. Find the Duplicate Number

Treat each value as a pointer. The duplicate creates a cycle, so Floyd's tortoise and hare finds the entrance.

```js
function findDuplicate(nums) {
  let slow = nums[0];
  let fast = nums[0];

  do {
    slow = nums[slow];
    fast = nums[nums[fast]];
  } while (slow !== fast);

  slow = nums[0];
  while (slow !== fast) {
    slow = nums[slow];
    fast = nums[fast];
  }

  return slow;
}
```

**Time:** O(n). **Space:** O(1). The input must satisfy `1 <= nums[i] <= n`.

## 3. Partition and Dutch national flag

### 15. Sort Colors

Three regions: zeroes before `low`, ones between `low` and `mid`, and twos after `high`.

```js
function sortColors(nums) {
  let low = 0;
  let middle = 0;
  let high = nums.length - 1;

  while (middle <= high) {
    if (nums[middle] === 0) {
      [nums[low], nums[middle]] = [nums[middle], nums[low]];
      low++;
      middle++;
    } else if (nums[middle] === 1) {
      middle++;
    } else {
      [nums[middle], nums[high]] = [nums[high], nums[middle]];
      high--;
    }
  }

  return nums;
}
```

**Time:** O(n). **Space:** O(1). Each element is inspected once and swapped at most once.

### 16. Partition Array by Odd and Even

Grow the odd prefix with `left` and the even suffix with `right`.

```js
function partitionOddEven(nums) {
  let left = 0;
  let right = nums.length - 1;

  while (left < right) {
    while (left < right && nums[left] % 2 !== 0) left++;
    while (left < right && nums[right] % 2 === 0) right--;

    if (left < right) {
      [nums[left], nums[right]] = [nums[right], nums[left]];
      left++;
      right--;
    }
  }

  return nums;
}
```

**Time:** O(n). **Space:** O(1). This puts odd values first; reverse the parity checks for evens first.

### 17. Partition Array Around a Pivot

Lomuto partitioning: `write` is the first position that is not strictly smaller than the pivot.

```js
function partitionAroundPivot(nums, pivot) {
  let write = 0;

  for (let read = 0; read < nums.length; read++) {
    if (nums[read] < pivot) {
      [nums[write], nums[read]] = [nums[read], nums[write]];
      write++;
    }
  }

  return write;
}
```

**Time:** O(n). **Space:** O(1). The return value is the first index of the `>= pivot` region.

### 18. Wiggle Sort II

Place the reversed lower half at even indices and the reversed upper half at odd indices. Reversing prevents equal values from becoming adjacent.

```js
function wiggleSort(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const middle = Math.floor((sorted.length + 1) / 2);
  const lower = sorted.slice(0, middle).reverse();
  const upper = sorted.slice(middle).reverse();

  let cursor = 0;
  const longer = Math.max(lower.length, upper.length);

  for (let index = 0; index < longer; index++) {
    if (index < lower.length) nums[cursor++] = lower[index];
    if (index < upper.length) nums[cursor++] = upper[index];
  }

  return nums;
}
```

**Time:** O(n log n). **Space:** O(n). The invariant is `nums[0] < nums[1] > nums[2] < nums[3] ...`.

## 4. Fixed-size sliding window

### 19. Maximum Average Subarray I

Maintain the sum of exactly `k` values. Add the entering value and subtract the leaving value.

```js
function findMaxAverage(nums, k) {
  let sum = 0;
  for (let index = 0; index < k; index++) sum += nums[index];

  let best = sum;
  for (let index = k; index < nums.length; index++) {
    sum += nums[index] - nums[index - k];
    if (sum > best) best = sum;
  }

  return best / k;
}
```

**Time:** O(n). **Space:** O(1).

### 20. Maximum Sum of Distinct Subarrays With Length K

Track the window sum and a frequency map. The window is valid only when the map holds exactly `k` distinct values.

```js
function maximumSubarraySum(nums, k) {
  const counts = new Map();
  let sum = 0;
  let best = -Infinity;

  for (let index = 0; index < nums.length; index++) {
    sum += nums[index];
    counts.set(nums[index], (counts.get(nums[index]) ?? 0) + 1);

    if (index >= k) {
      const outgoing = nums[index - k];
      sum -= outgoing;
      const remaining = counts.get(outgoing) - 1;
      if (remaining === 0) counts.delete(outgoing);
      else counts.set(outgoing, remaining);
    }

    if (index >= k - 1 && counts.size === k) {
      if (sum > best) best = sum;
    }
  }

  return best === -Infinity ? 0 : best;
}
```

**Time:** O(n). **Space:** O(k).

### 21. Find All Anagrams in a String

Slide a window the length of the pattern and compare its 26-slot character counts with the pattern counts.

```js
function findAnagrams(source, pattern) {
  const result = [];
  if (pattern.length > source.length) return result;

  const need = new Array(26).fill(0);
  const window = new Array(26).fill(0);
  const code = (character) => character.charCodeAt(0) - 97;

  for (const character of pattern) need[code(character)]++;

  for (let index = 0; index < source.length; index++) {
    window[code(source[index])]++;

    if (index >= pattern.length) {
      window[code(source[index - pattern.length])]--;
    }

    if (index >= pattern.length - 1) {
      let matches = true;
      for (let slot = 0; slot < 26; slot++) {
        if (window[slot] !== need[slot]) {
          matches = false;
          break;
        }
      }
      if (matches) result.push(index - pattern.length + 1);
    }
  }

  return result;
}
```

**Time:** O(26n) = O(n). **Space:** O(1).

### 22. Permutation in String

The same fixed window as anagram search, but return as soon as a matching window exists.

```js
function checkInclusion(pattern, source) {
  if (pattern.length > source.length) return false;

  const need = new Array(26).fill(0);
  const window = new Array(26).fill(0);
  const code = (character) => character.charCodeAt(0) - 97;

  for (const character of pattern) need[code(character)]++;

  for (let index = 0; index < source.length; index++) {
    window[code(source[index])]++;

    if (index >= pattern.length) {
      window[code(source[index - pattern.length])]--;
    }

    if (index >= pattern.length - 1) {
      let matches = true;
      for (let slot = 0; slot < 26; slot++) {
        if (window[slot] !== need[slot]) {
          matches = false;
          break;
        }
      }
      if (matches) return true;
    }
  }

  return false;
}
```

**Time:** O(26n) = O(n). **Space:** O(1).

### 23. Sliding Window Maximum (fixed window)

Store indices in a deque whose values decrease from front to back. The front is always the maximum of the current window.

```js
function maxSlidingWindow(nums, k) {
  const result = [];
  const deque = [];
  let head = 0;

  for (let index = 0; index < nums.length; index++) {
    if (head < deque.length && deque[head] <= index - k) head++;

    while (
      deque.length > head &&
      nums[deque[deque.length - 1]] <= nums[index]
    ) {
      deque.pop();
    }

    deque.push(index);

    if (index >= k - 1) result.push(nums[deque[head]]);
  }

  return result;
}
```

**Time:** O(n) amortized; each index enters and leaves the deque once. **Space:** O(k).

## 5. Variable-size sliding window

### 24. Minimum Size Subarray Sum

Extend `right` until the sum reaches the target, then shrink from `left` while it still does.

```js
function minSubArrayLen(target, nums) {
  let left = 0;
  let sum = 0;
  let best = Infinity;

  for (let right = 0; right < nums.length; right++) {
    sum += nums[right];

    while (sum >= target) {
      best = Math.min(best, right - left + 1);
      sum -= nums[left];
      left++;
    }
  }

  return best === Infinity ? 0 : best;
}
```

**Time:** O(n). **Space:** O(1). Requires non-negative values.

### 25. Longest Substring Without Repeating Characters

Remember the last index of each character. Jump `left` past the previous occurrence when it is inside the window.

```js
function lengthOfLongestSubstring(value) {
  const lastIndex = new Map();
  let left = 0;
  let best = 0;

  for (let right = 0; right < value.length; right++) {
    const character = value[right];

    if (lastIndex.has(character) && lastIndex.get(character) >= left) {
      left = lastIndex.get(character) + 1;
    }

    lastIndex.set(character, right);
    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(min(n, alphabet)).

### 26. Longest Substring with At Most K Distinct Characters

Shrink until the distinct count is at most `k`. Every shrink step removes one left character.

```js
function lengthOfLongestSubstringKDistinct(value, k) {
  if (k === 0) return 0;

  const counts = new Map();
  let left = 0;
  let best = 0;

  for (let right = 0; right < value.length; right++) {
    const character = value[right];
    counts.set(character, (counts.get(character) ?? 0) + 1);

    while (counts.size > k) {
      const outgoing = value[left];
      const remaining = counts.get(outgoing) - 1;
      if (remaining === 0) counts.delete(outgoing);
      else counts.set(outgoing, remaining);
      left++;
    }

    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(k).

### 27. Fruits Into Baskets

This is the at-most-two-distinct window applied to an array of fruit types.

```js
function totalFruit(fruits) {
  const counts = new Map();
  let left = 0;
  let best = 0;

  for (let right = 0; right < fruits.length; right++) {
    counts.set(fruits[right], (counts.get(fruits[right]) ?? 0) + 1);

    while (counts.size > 2) {
      const outgoing = fruits[left];
      const remaining = counts.get(outgoing) - 1;
      if (remaining === 0) counts.delete(outgoing);
      else counts.set(outgoing, remaining);
      left++;
    }

    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(1), because at most two types are stored.

### 28. Binary Subarrays With Sum

Count prefix sums. A subarray ending here has the goal sum when an earlier prefix equals `currentPrefix - goal`.

```js
function numSubarraysWithSum(nums, goal) {
  const counts = new Map([[0, 1]]);
  let prefix = 0;
  let total = 0;

  for (const value of nums) {
    prefix += value;
    total += counts.get(prefix - goal) ?? 0;
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }

  return total;
}
```

**Time:** O(n). **Space:** O(n).

### 29. Subarrays with K Different Integers

The count with exactly `k` distinct values equals the count with at most `k` minus the count with at most `k - 1`.

```js
function subarraysWithKDistinct(nums, k) {
  return atMostKDistinct(nums, k) - atMostKDistinct(nums, k - 1);
}

function atMostKDistinct(nums, k) {
  if (k < 0) return 0;

  const counts = new Map();
  let left = 0;
  let total = 0;

  for (let right = 0; right < nums.length; right++) {
    counts.set(nums[right], (counts.get(nums[right]) ?? 0) + 1);

    while (counts.size > k) {
      const outgoing = nums[left];
      const remaining = counts.get(outgoing) - 1;
      if (remaining === 0) counts.delete(outgoing);
      else counts.set(outgoing, remaining);
      left++;
    }

    total += right - left + 1;
  }

  return total;
}
```

**Time:** O(n). **Space:** O(k).

### 30. Minimum Window Substring

Expand until every required character is present, then shrink while the window remains valid.

```js
function minWindow(source, target) {
  if (target.length === 0 || source.length < target.length) return "";

  const need = new Map();
  for (const character of target) {
    need.set(character, (need.get(character) ?? 0) + 1);
  }

  const window = new Map();
  let required = need.size;
  let formed = 0;
  let left = 0;
  let bestLength = Infinity;
  let bestStart = 0;

  for (let right = 0; right < source.length; right++) {
    const character = source[right];
    window.set(character, (window.get(character) ?? 0) + 1);

    if (need.has(character) && window.get(character) === need.get(character)) {
      formed++;
    }

    while (formed === required) {
      if (right - left + 1 < bestLength) {
        bestLength = right - left + 1;
        bestStart = left;
      }

      const outgoing = source[left];
      const remaining = window.get(outgoing) - 1;
      if (remaining === 0) window.delete(outgoing);
      else window.set(outgoing, remaining);

      if (need.has(outgoing) && remaining < need.get(outgoing)) formed--;
      left++;
    }
  }

  return bestLength === Infinity
    ? ""
    : source.slice(bestStart, bestStart + bestLength);
}
```

**Time:** O(n + m). **Space:** O(m), where m is the alphabet of the target.

### 31. Longest Repeating Character Replacement

A window is valid when `windowLength - maxFrequency <= k`. The stale `maxFrequency` is safe: a later window cannot become valid by lowering it.

```js
function characterReplacement(value, k) {
  const counts = new Array(26).fill(0);
  let left = 0;
  let maxFrequency = 0;
  let best = 0;

  for (let right = 0; right < value.length; right++) {
    const index = value.charCodeAt(right) - 65;
    counts[index]++;
    maxFrequency = Math.max(maxFrequency, counts[index]);

    while (right - left + 1 - maxFrequency > k) {
      counts[value.charCodeAt(left) - 65]--;
      left++;
    }

    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(1). Input is uppercase `A`–`Z`.

## 6. Monotonic deque window

### 32. Sliding Window Maximum (deque with head pointer)

This variant keeps a head index instead of calling `shift`, so every operation is O(1) and the whole run stays O(n).

```js
function maxSlidingWindowWithHead(nums, k) {
  const result = [];
  const deque = [];
  let head = 0;

  for (let index = 0; index < nums.length; index++) {
    while (head < deque.length && deque[head] <= index - k) head++;

    while (
      deque.length > head &&
      nums[deque[deque.length - 1]] <= nums[index]
    ) {
      deque.pop();
    }

    deque.push(index);

    if (index >= k - 1) result.push(nums[deque[head]]);
  }

  return result;
}
```

**Time:** O(n). **Space:** O(k).

### 33. Longest Continuous Subarray With Absolute Diff <= Limit

Maintain two deques: one for the window maximum and one for the window minimum.

```js
function longestSubarrayWithLimit(nums, limit) {
  const maxDeque = [];
  const minDeque = [];
  let maxHead = 0;
  let minHead = 0;
  let left = 0;
  let best = 0;

  for (let right = 0; right < nums.length; right++) {
    while (
      maxDeque.length > maxHead &&
      nums[maxDeque[maxDeque.length - 1]] <= nums[right]
    ) {
      maxDeque.pop();
    }
    maxDeque.push(right);

    while (
      minDeque.length > minHead &&
      nums[minDeque[minDeque.length - 1]] >= nums[right]
    ) {
      minDeque.pop();
    }
    minDeque.push(right);

    while (nums[maxDeque[maxHead]] - nums[minDeque[minHead]] > limit) {
      left++;
      while (maxDeque[maxHead] < left) maxHead++;
      while (minDeque[minHead] < left) minHead++;
    }

    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(n).

### 34. Jump Game VI

`dp[i]` is the best score ending at `i`. A decreasing deque gives the maximum `dp` in the previous `k` positions.

```js
function maxResult(nums, k) {
  const dp = new Array(nums.length);
  dp[0] = nums[0];

  const deque = [0];
  let head = 0;

  for (let index = 1; index < nums.length; index++) {
    while (deque[head] < index - k) head++;
    dp[index] = nums[index] + dp[deque[head]];

    while (deque.length > head && dp[deque[deque.length - 1]] <= dp[index]) {
      deque.pop();
    }
    deque.push(index);
  }

  return dp[nums.length - 1];
}
```

**Time:** O(n). **Space:** O(n) for `dp` plus O(k) for the deque.

### 35. Max Value of Equation

For a current point `(x, y)`, maximize `(y_i - x_i) + y + x` over earlier points with `x - x_i <= k`. Keep `y_i - x_i` decreasing in a deque.

```js
function findMaxValueOfEquation(points, k) {
  const deque = [];
  let head = 0;
  let best = -Infinity;

  for (const [x, y] of points) {
    while (head < deque.length && deque[head][0] < x - k) head++;

    if (head < deque.length) {
      best = Math.max(best, deque[head][1] + y + x);
    }

    const value = y - x;
    while (
      deque.length > head &&
      deque[deque.length - 1][1] <= value
    ) {
      deque.pop();
    }
    deque.push([x, value]);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(n). Points must be sorted by `x`, as the problem guarantees.

## 7. Prefix sum

### 36. Range Sum Query — Immutable

Build `prefix[i + 1] = prefix[i] + nums[i]`; a range sum is the difference of two prefixes.

```js
class NumArray {
  constructor(nums) {
    this.prefix = new Array(nums.length + 1).fill(0);
    for (let index = 0; index < nums.length; index++) {
      this.prefix[index + 1] = this.prefix[index] + nums[index];
    }
  }

  sumRange(left, right) {
    return this.prefix[right + 1] - this.prefix[left];
  }
}
```

**Time:** O(n) construction, O(1) per query. **Space:** O(n).

### 37. Find Pivot Index

The pivot is the first index where the sum to its left equals the sum to its right.

```js
function pivotIndex(nums) {
  let total = 0;
  for (const value of nums) total += value;

  let left = 0;
  for (let index = 0; index < nums.length; index++) {
    if (left === total - left - nums[index]) return index;
    left += nums[index];
  }

  return -1;
}
```

**Time:** O(n). **Space:** O(1).

### 38. Subarray Sum Equals K

Count how many earlier prefixes equal `currentPrefix - k`. The map starts with `{0: 1}` for subarrays starting at index zero.

```js
function subarraySum(nums, k) {
  const counts = new Map([[0, 1]]);
  let prefix = 0;
  let total = 0;

  for (const value of nums) {
    prefix += value;
    total += counts.get(prefix - k) ?? 0;
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }

  return total;
}
```

**Time:** O(n). **Space:** O(n). This handles negative values, unlike a sliding window.

### 39. Continuous Subarray Sum

A subarray has a sum divisible by `k` when two prefixes share the same remainder. The start index must be at least two positions earlier.

```js
function checkSubarraySum(nums, k) {
  const earliest = new Map([[0, -1]]);
  let prefix = 0;

  for (let index = 0; index < nums.length; index++) {
    prefix = (prefix + nums[index]) % k;
    if (prefix < 0) prefix += k;

    if (earliest.has(prefix)) {
      if (index - earliest.get(prefix) >= 2) return true;
    } else {
      earliest.set(prefix, index);
    }
  }

  return false;
}
```

**Time:** O(n). **Space:** O(min(n, k)). Requires `k > 0`.

### 40. Product of Array Except Self

The first pass writes the prefix product; the second pass multiplies in the suffix product.

```js
function productExceptSelf(nums) {
  const result = new Array(nums.length);
  let prefix = 1;

  for (let index = 0; index < nums.length; index++) {
    result[index] = prefix;
    prefix *= nums[index];
  }

  let suffix = 1;
  for (let index = nums.length - 1; index >= 0; index--) {
    result[index] *= suffix;
    suffix *= nums[index];
  }

  return result;
}
```

**Time:** O(n). **Space:** O(1) auxiliary, excluding the output array.

### 41. Count Subarrays with Equal 0s and 1s

Replace `0` with `-1`. Equal zeroes and ones now means a subarray sum of zero, which is the same prefix-balance problem.

```js
function countEqualZeroOne(nums) {
  const counts = new Map([[0, 1]]);
  let balance = 0;
  let total = 0;

  for (const value of nums) {
    balance += value === 0 ? -1 : 1;
    total += counts.get(balance) ?? 0;
    counts.set(balance, (counts.get(balance) ?? 0) + 1);
  }

  return total;
}
```

**Time:** O(n). **Space:** O(n).

### 42. Number of Subarrays with Sum in Range

Count subarrays with sum at most `upper`, then subtract those with sum at most `lower - 1`. A Fenwick tree over compressed prefix sums answers the range count in O(log n).

```js
function countSubarraysInRange(nums, lower, upper) {
  const prefix = [0];
  for (const value of nums) {
    prefix.push(prefix[prefix.length - 1] + value);
  }

  const unique = [...new Set(prefix)].sort((a, b) => a - b);
  const rank = new Map();
  for (let index = 0; index < unique.length; index++) {
    rank.set(unique[index], index + 1);
  }

  const lowerBound = (target) => {
    let left = 0;
    let right = unique.length;
    while (left < right) {
      const middle = left + Math.floor((right - left) / 2);
      if (unique[middle] < target) left = middle + 1;
      else right = middle;
    }
    return left;
  };

  const countAtMost = (limit) => {
    const localTree = new Array(unique.length + 1).fill(0);
    const localAdd = (index) => {
      for (; index < localTree.length; index += index & -index) localTree[index]++;
    };
    const localQuery = (index) => {
      let total = 0;
      for (; index > 0; index -= index & -index) total += localTree[index];
      return total;
    };

    let inserted = 0;
    let total = 0;

    for (const current of prefix) {
      const below = lowerBound(current - limit);
      total += inserted - localQuery(below);
      localAdd(rank.get(current));
      inserted++;
    }

    return total;
  };

  return countAtMost(upper) - countAtMost(lower - 1);
}
```

**Time:** O(n log n). **Space:** O(n). The two passes are independent so each gets a fresh tree.

## 8. Prefix XOR

### 43. XOR Queries of a Subarray

`prefix[i + 1] = prefix[i] ^ arr[i]`; a range XOR is `prefix[right + 1] ^ prefix[left]`.

```js
function xorQueries(arr, queries) {
  const prefix = new Array(arr.length + 1).fill(0);
  for (let index = 0; index < arr.length; index++) {
    prefix[index + 1] = prefix[index] ^ arr[index];
  }

  const result = new Array(queries.length);
  for (let index = 0; index < queries.length; index++) {
    const [left, right] = queries[index];
    result[index] = prefix[right + 1] ^ prefix[left];
  }

  return result;
}
```

**Time:** O(n + q). **Space:** O(n).

### 44. Count Triplets That Can Form Two Arrays of Equal XOR

A triplet `(i, j, k)` is valid when `prefix[i] === prefix[k + 1]`. Maintain left and right frequency maps around each `j`.

```js
function countTriplets(arr) {
  const length = arr.length;
  const prefix = new Array(length + 1).fill(0);
  for (let index = 0; index < length; index++) {
    prefix[index + 1] = prefix[index] ^ arr[index];
  }

  const left = new Map([[prefix[0], 1]]);
  const right = new Map();
  for (let index = 2; index <= length; index++) {
    right.set(prefix[index], (right.get(prefix[index]) ?? 0) + 1);
  }

  let pairs = 0;
  for (const [value, count] of left) {
    pairs += (right.get(value) ?? 0) * count;
  }

  let answer = 0;
  for (let middle = 1; middle < length; middle++) {
    answer += pairs;

    const entering = prefix[middle];
    pairs += right.get(entering) ?? 0;
    left.set(entering, (left.get(entering) ?? 0) + 1);

    const leaving = prefix[middle + 1];
    pairs -= left.get(leaving) ?? 0;
    const remaining = (right.get(leaving) ?? 0) - 1;
    if (remaining === 0) right.delete(leaving);
    else right.set(leaving, remaining);
  }

  return answer;
}
```

**Time:** O(n). **Space:** O(n).

### 45. Single Number

XOR every value. Equal pairs cancel to zero, leaving the unique value.

```js
function singleNumber(nums) {
  let answer = 0;
  for (const value of nums) answer ^= value;
  return answer;
}
```

**Time:** O(n). **Space:** O(1).

### 46. Subarray with Given XOR (count)

Count earlier prefixes equal to `currentPrefix ^ target`.

```js
function countSubarraysWithXor(nums, target) {
  const counts = new Map([[0, 1]]);
  let prefix = 0;
  let total = 0;

  for (const value of nums) {
    prefix ^= value;
    total += counts.get(prefix ^ target) ?? 0;
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }

  return total;
}
```

**Time:** O(n). **Space:** O(n).

## 9. 2D prefix sum

### 47. Range Sum Query 2D — Immutable

A 2D prefix rectangle is built with inclusion–exclusion, and each query reverses it.

```js
class NumMatrix {
  constructor(matrix) {
    const rows = matrix.length;
    const columns = matrix[0]?.length ?? 0;
    this.prefix = Array.from({ length: rows + 1 }, () =>
      new Array(columns + 1).fill(0)
    );

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        this.prefix[row + 1][column + 1] =
          matrix[row][column] +
          this.prefix[row][column + 1] +
          this.prefix[row + 1][column] -
          this.prefix[row][column];
      }
    }
  }

  sumRegion(row1, column1, row2, column2) {
    const prefix = this.prefix;
    return (
      prefix[row2 + 1][column2 + 1] -
      prefix[row1][column2 + 1] -
      prefix[row2 + 1][column1] +
      prefix[row1][column1]
    );
  }
}
```

**Time:** O(mn) construction, O(1) per query. **Space:** O(mn).

### 48. Matrix Block Sum

Each block sum is a rectangle query clamped to the matrix boundaries.

```js
function matrixBlockSum(matrix, k) {
  const rows = matrix.length;
  const columns = matrix[0].length;
  const prefix = Array.from({ length: rows + 1 }, () =>
    new Array(columns + 1).fill(0)
  );

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      prefix[row + 1][column + 1] =
        matrix[row][column] +
        prefix[row][column + 1] +
        prefix[row + 1][column] -
        prefix[row][column];
    }
  }

  const blockSum = (top, left, bottom, right) => {
    const rowStart = Math.max(0, top);
    const columnStart = Math.max(0, left);
    const rowEnd = Math.min(rows - 1, bottom);
    const columnEnd = Math.min(columns - 1, right);

    if (rowStart > rowEnd || columnStart > columnEnd) return 0;

    return (
      prefix[rowEnd + 1][columnEnd + 1] -
      prefix[rowStart][columnEnd + 1] -
      prefix[rowEnd + 1][columnStart] +
      prefix[rowStart][columnStart]
    );
  };

  const result = Array.from({ length: rows }, () =>
    new Array(columns).fill(0)
  );

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      result[row][column] = blockSum(row - k, column - k, row + k, column + k);
    }
  }

  return result;
}
```

**Time:** O(mn). **Space:** O(mn).

### 49. Number of Submatrices That Sum to Target

Fix the top and bottom rows, compress the columns into a 1D column-sum array, then count subarrays with the target sum.

```js
function numSubmatrixSumTarget(matrix, target) {
  const rows = matrix.length;
  const columns = matrix[0].length;
  let total = 0;

  for (let top = 0; top < rows; top++) {
    const columnSums = new Array(columns).fill(0);

    for (let bottom = top; bottom < rows; bottom++) {
      for (let column = 0; column < columns; column++) {
        columnSums[column] += matrix[bottom][column];
      }

      const counts = new Map([[0, 1]]);
      let prefix = 0;

      for (const value of columnSums) {
        prefix += value;
        total += counts.get(prefix - target) ?? 0;
        counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
      }
    }
  }

  return total;
}
```

**Time:** O(m²n). **Space:** O(n).

### 50. Max Side Length of a Square Sum <= Threshold

Binary search the side length. A 2D prefix sum checks every candidate square in O(mn).

```js
function maxSideLength(matrix, threshold) {
  const rows = matrix.length;
  const columns = matrix[0].length;
  const prefix = Array.from({ length: rows + 1 }, () =>
    new Array(columns + 1).fill(0)
  );

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      prefix[row + 1][column + 1] =
        matrix[row][column] +
        prefix[row][column + 1] +
        prefix[row + 1][column] -
        prefix[row][column];
    }
  }

  const exists = (side) => {
    if (side === 0) return true;
    for (let row = side; row <= rows; row++) {
      for (let column = side; column <= columns; column++) {
        const sum =
          prefix[row][column] -
          prefix[row - side][column] -
          prefix[row][column - side] +
          prefix[row - side][column - side];
        if (sum <= threshold) return true;
      }
    }
    return false;
  };

  let low = 0;
  let high = Math.min(rows, columns);
  let best = 0;

  while (low <= high) {
    const middle = low + Math.floor((high - low) / 2);
    if (exists(middle)) {
      best = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return best;
}
```

**Time:** O(mn log(min(m, n))). **Space:** O(mn).

## 10. Kadane and subarray thinking

### 51. Maximum Subarray

End the running sum when it stops helping. `current` is the best sum ending exactly here.

```js
function maxSubArray(nums) {
  let current = nums[0];
  let best = nums[0];

  for (let index = 1; index < nums.length; index++) {
    current = Math.max(nums[index], current + nums[index]);
    best = Math.max(best, current);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(1).

### 52. Maximum Sum Circular Subarray

The best circular subarray is either the ordinary maximum or the total sum minus the minimum subarray. If every value is negative, the second case is empty and must be rejected.

```js
function maxSubarraySumCircular(nums) {
  let total = 0;
  let currentMax = 0;
  let maxSum = -Infinity;
  let currentMin = 0;
  let minSum = Infinity;

  for (const value of nums) {
    total += value;
    currentMax = Math.max(value, currentMax + value);
    maxSum = Math.max(maxSum, currentMax);
    currentMin = Math.min(value, currentMin + value);
    minSum = Math.min(minSum, currentMin);
  }

  if (maxSum < 0) return maxSum;
  return Math.max(maxSum, total - minSum);
}
```

**Time:** O(n). **Space:** O(1).

### 53. Maximum Absolute Sum of Any Subarray

The maximum absolute sum is the larger of the maximum subarray sum and the absolute minimum subarray sum.

```js
function maxAbsoluteSum(nums) {
  let maxEnding = 0;
  let minEnding = 0;
  let best = 0;

  for (const value of nums) {
    maxEnding = Math.max(0, maxEnding + value);
    minEnding = Math.min(0, minEnding + value);
    best = Math.max(best, Math.abs(maxEnding), Math.abs(minEnding));
  }

  return best;
}
```

**Time:** O(n). **Space:** O(1).

### 54. Longest Turbulent Subarray

Track the length of the current up-run and down-run. Equal neighbours reset both.

```js
function maxTurbulenceSize(nums) {
  let best = 1;
  let up = 1;
  let down = 1;

  for (let index = 1; index < nums.length; index++) {
    if (nums[index] > nums[index - 1]) {
      up = down + 1;
      down = 1;
    } else if (nums[index] < nums[index - 1]) {
      down = up + 1;
      up = 1;
    } else {
      up = 1;
      down = 1;
    }
    best = Math.max(best, up, down);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(1).

## 11. Maximum product subarray

### 55. Maximum Product Subarray

A negative value swaps the roles of the maximum and minimum products, so track both.

```js
function maxProduct(nums) {
  let maxEnding = nums[0];
  let minEnding = nums[0];
  let best = nums[0];

  for (let index = 1; index < nums.length; index++) {
    const candidates = [
      nums[index],
      maxEnding * nums[index],
      minEnding * nums[index],
    ];
    maxEnding = Math.max(...candidates);
    minEnding = Math.min(...candidates);
    best = Math.max(best, maxEnding);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(1).

### 56. Maximum Product of Three Numbers

The answer is either the three largest values or the two smallest (both negative) times the largest.

```js
function maximumProduct(nums) {
  let max1 = -Infinity;
  let max2 = -Infinity;
  let max3 = -Infinity;
  let min1 = Infinity;
  let min2 = Infinity;

  for (const value of nums) {
    if (value > max1) {
      max3 = max2;
      max2 = max1;
      max1 = value;
    } else if (value > max2) {
      max3 = max2;
      max2 = value;
    } else if (value > max3) {
      max3 = value;
    }

    if (value < min1) {
      min2 = min1;
      min1 = value;
    } else if (value < min2) {
      min2 = value;
    }
  }

  return Math.max(max1 * max2 * max3, min1 * min2 * max1);
}
```

**Time:** O(n). **Space:** O(1).

### 57. Product of Array Except Self (single output array)

The same prefix/suffix product, written as two linear passes over one output array.

```js
function productExceptSelfSingle(nums) {
  const result = new Array(nums.length).fill(1);

  let prefix = 1;
  for (let index = 0; index < nums.length; index++) {
    result[index] = prefix;
    prefix *= nums[index];
  }

  let suffix = 1;
  for (let index = nums.length - 1; index >= 0; index--) {
    result[index] *= suffix;
    suffix *= nums[index];
  }

  return result;
}
```

**Time:** O(n). **Space:** O(1) auxiliary.

## 12. Subarray with a given XOR or sum

### 58. Subarray Sum Equals K (return one range)

Keep the first index of each prefix. When the complement has been seen, return the range.

```js
function findSubarraySum(nums, target) {
  const firstIndex = new Map([[0, -1]]);
  let prefix = 0;

  for (let index = 0; index < nums.length; index++) {
    prefix += nums[index];

    if (firstIndex.has(prefix - target)) {
      return [firstIndex.get(prefix - target) + 1, index];
    }

    if (!firstIndex.has(prefix)) firstIndex.set(prefix, index);
  }

  return [-1, -1];
}
```

**Time:** O(n). **Space:** O(n).

### 59. Longest Subarray with Given XOR

Store the earliest index of each prefix XOR. The distance to the matching prefix is the candidate length.

```js
function longestSubarrayWithXor(nums, target) {
  const firstIndex = new Map([[0, -1]]);
  let prefix = 0;
  let best = 0;

  for (let index = 0; index < nums.length; index++) {
    prefix ^= nums[index];

    if (firstIndex.has(prefix ^ target)) {
      best = Math.max(best, index - firstIndex.get(prefix ^ target));
    }

    if (!firstIndex.has(prefix)) firstIndex.set(prefix, index);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(n).

### 60. Longest Subarray with 0 Sum

This is the previous problem with target zero: two equal prefixes bound a zero-sum subarray.

```js
function longestZeroSumSubarray(nums) {
  const firstIndex = new Map([[0, -1]]);
  let prefix = 0;
  let best = 0;

  for (let index = 0; index < nums.length; index++) {
    prefix += nums[index];

    if (firstIndex.has(prefix)) {
      best = Math.max(best, index - firstIndex.get(prefix));
    } else {
      firstIndex.set(prefix, index);
    }
  }

  return best;
}
```

**Time:** O(n). **Space:** O(n).

### 61. Number of Subarrays with Bounded Maximum

Count subarrays with maximum at most `bound`, then subtract the count with maximum at most `bound - 1`.

```js
function numSubarrayBoundedMax(nums, left, right) {
  const countAtMost = (bound) => {
    let total = 0;
    let current = 0;

    for (const value of nums) {
      if (value <= bound) current++;
      else current = 0;
      total += current;
    }

    return total;
  };

  return countAtMost(right) - countAtMost(left - 1);
}
```

**Time:** O(n). **Space:** O(1).

## 13. Binary search — on index and on answer

**On index**

### 62. Binary Search

```js
function binarySearchIterative(nums, target) {
  let left = 0;
  let right = nums.length - 1;

  while (left <= right) {
    const middle = left + Math.floor((right - left) / 2);
    if (nums[middle] === target) return middle;
    if (nums[middle] < target) left = middle + 1;
    else right = middle - 1;
  }

  return -1;
}
```

**Time:** O(log n). **Space:** O(1).

### 63. Find First and Last Position of Element

Run binary search twice: once biased left for the first occurrence, once biased right for the last.

```js
function searchRange(nums, target) {
  const boundary = (findFirst) => {
    let left = 0;
    let right = nums.length - 1;
    let answer = -1;

    while (left <= right) {
      const middle = left + Math.floor((right - left) / 2);

      if (nums[middle] === target) {
        answer = middle;
        if (findFirst) right = middle - 1;
        else left = middle + 1;
      } else if (nums[middle] < target) {
        left = middle + 1;
      } else {
        right = middle - 1;
      }
    }

    return answer;
  };

  return [boundary(true), boundary(false)];
}
```

**Time:** O(log n). **Space:** O(1).

### 64. Search in Rotated Sorted Array

One half is always sorted. Decide which half is sorted, then check whether the target lies inside it.

```js
function searchRotated(nums, target) {
  let left = 0;
  let right = nums.length - 1;

  while (left <= right) {
    const middle = left + Math.floor((right - left) / 2);
    if (nums[middle] === target) return middle;

    if (nums[left] <= nums[middle]) {
      if (nums[left] <= target && target < nums[middle]) right = middle - 1;
      else left = middle + 1;
    } else {
      if (nums[middle] < target && target <= nums[right]) left = middle + 1;
      else right = middle - 1;
    }
  }

  return -1;
}
```

**Time:** O(log n). **Space:** O(1).

### 65. Search in Rotated Sorted Array II

Duplicates can hide which half is sorted. Shrink both ends when `left`, `middle`, and `right` are equal.

```js
function searchRotatedWithDuplicates(nums, target) {
  let left = 0;
  let right = nums.length - 1;

  while (left <= right) {
    const middle = left + Math.floor((right - left) / 2);
    if (nums[middle] === target) return true;

    if (nums[left] === nums[middle] && nums[middle] === nums[right]) {
      left++;
      right--;
    } else if (nums[left] <= nums[middle]) {
      if (nums[left] <= target && target < nums[middle]) right = middle - 1;
      else left = middle + 1;
    } else {
      if (nums[middle] < target && target <= nums[right]) left = middle + 1;
      else right = middle - 1;
    }
  }

  return false;
}
```

**Time:** O(log n) average, O(n) worst case with many duplicates. **Space:** O(1).

### 66. Find Minimum in Rotated Sorted Array

Compare the middle with the right end. If the middle is larger, the minimum is to its right.

```js
function findMin(nums) {
  let left = 0;
  let right = nums.length - 1;

  while (left < right) {
    const middle = left + Math.floor((right - left) / 2);
    if (nums[middle] > nums[right]) left = middle + 1;
    else right = middle;
  }

  return nums[left];
}
```

**Time:** O(log n). **Space:** O(1).

### 67. Find Peak Element

If the slope rises at the middle, a peak exists to the right; otherwise it exists at or to the left.

```js
function findPeakElement(nums) {
  let left = 0;
  let right = nums.length - 1;

  while (left < right) {
    const middle = left + Math.floor((right - left) / 2);
    if (nums[middle] < nums[middle + 1]) left = middle + 1;
    else right = middle;
  }

  return left;
}
```

**Time:** O(log n). **Space:** O(1).

### 68. Search a 2D Matrix

Treat the matrix as one sorted array of length `rows * columns` and map the flat index back to a cell.

```js
function searchMatrix(matrix, target) {
  const rows = matrix.length;
  const columns = matrix[0].length;
  let left = 0;
  let right = rows * columns - 1;

  while (left <= right) {
    const middle = left + Math.floor((right - left) / 2);
    const value = matrix[Math.floor(middle / columns)][middle % columns];

    if (value === target) return true;
    if (value < target) left = middle + 1;
    else right = middle - 1;
  }

  return false;
}
```

**Time:** O(log(mn)). **Space:** O(1).

### 69. Search a 2D Matrix II

Start at the top-right corner. A value larger than the target eliminates its column; a smaller value eliminates its row.

```js
function searchMatrixII(matrix, target) {
  let row = 0;
  let column = matrix[0].length - 1;

  while (row < matrix.length && column >= 0) {
    const value = matrix[row][column];
    if (value === target) return true;
    if (value > target) column--;
    else row++;
  }

  return false;
}
```

**Time:** O(m + n). **Space:** O(1).

**On answer**

### 70. Koko Eating Bananas

The eating speed is monotonic: if a speed finishes in time, every faster speed also finishes. Binary search the smallest valid speed.

```js
function minEatingSpeed(piles, hours) {
  let low = 1;
  let high = 0;
  for (const pile of piles) if (pile > high) high = pile;

  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    let needed = 0;
    for (const pile of piles) needed += Math.ceil(pile / middle);

    if (needed <= hours) high = middle;
    else low = middle + 1;
  }

  return low;
}
```

**Time:** O(n log max(piles)). **Space:** O(1).

### 71. Capacity to Ship Packages Within D Days

The required capacity is monotonic. Binary search between the heaviest package and the total weight.

```js
function shipWithinDays(weights, days) {
  let low = 0;
  let high = 0;
  for (const weight of weights) {
    if (weight > low) low = weight;
    high += weight;
  }

  const canShip = (capacity) => {
    let daysNeeded = 1;
    let currentLoad = 0;

    for (const weight of weights) {
      if (currentLoad + weight > capacity) {
        daysNeeded++;
        currentLoad = 0;
      }
      currentLoad += weight;
    }

    return daysNeeded <= days;
  };

  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (canShip(middle)) high = middle;
    else low = middle + 1;
  }

  return low;
}
```

**Time:** O(n log sum(weights)). **Space:** O(1).

### 72. Split Array Largest Sum

Binary search the largest allowed subarray sum. Greedily cut whenever adding the next value would exceed the limit.

```js
function splitArray(nums, parts) {
  let low = 0;
  let high = 0;
  for (const value of nums) {
    if (value > low) low = value;
    high += value;
  }

  const canSplit = (limit) => {
    let usedParts = 1;
    let currentSum = 0;

    for (const value of nums) {
      if (currentSum + value > limit) {
        usedParts++;
        currentSum = 0;
      }
      currentSum += value;
    }

    return usedParts <= parts;
  };

  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (canSplit(middle)) high = middle;
    else low = middle + 1;
  }

  return low;
}
```

**Time:** O(n log sum(nums)). **Space:** O(1).

## Complexity recap

| Family | Time | Space | Key invariant |
| --- | --- | --- | --- |
| Opposite pointers | O(n) | O(1) | Move the side that limits the answer |
| Same-direction pointers | O(n) | O(1) | `write` never passes `read` |
| Dutch partition | O(n) | O(1) | Three regions stay ordered |
| Fixed window | O(n) | O(1) or O(k) | Window length is constant |
| Variable window | O(n) | O(k) | Shrinking restores validity |
| Monotonic deque | O(n) | O(k) | Deque values stay monotonic |
| Prefix sum | O(n) | O(n) | Range = prefix difference |
| Prefix XOR | O(n) | O(n) | Range XOR = prefix XOR |
| 2D prefix | O(mn) | O(mn) | Inclusion–exclusion |
| Kadane | O(n) | O(1) | Best sum ending here |
| Product DP | O(n) | O(1) | Track both max and min |
| Binary search on answer | O(n log range) | O(1) | Feasibility is monotonic |
