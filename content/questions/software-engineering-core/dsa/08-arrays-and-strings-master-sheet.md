---
lesson: arrays-and-strings-master-sheet
---

## Which pattern fits a contiguous subarray with an exact sum and negative values?

**Difficulty:** intermediate
**Tags:** arrays, prefix-sum, sliding-window

**Options**
- [x] Prefix sum plus a hash map, because negatives break window monotonicity.
- [ ] A variable sliding window, because the subarray is contiguous.
- [ ] Two pointers from opposite ends, because the sum is exact.
- [ ] Binary search on the answer, because the sum is monotone.

**Short answer**
With negative values, use a prefix sum and a map from prefix sum to count; the window’s sum is not monotone.

**Detailed answer**
A sliding window assumes that growing the window cannot decrease the sum when all values are non-negative. Negative values break that assumption: a longer window can have a smaller sum, so shrinking and growing are not monotone. A prefix sum turns the condition into `prefix[right] - prefix[left] = k`, and a map of earlier prefix sums answers it in `O(n)`.

**Follow-up questions**
1. When is a variable window valid for a sum condition?
2. How does the map handle duplicate prefix sums?
3. What changes if the array is all positive?

**Common mistakes**
- Forcing a sliding window because the subarray is contiguous.
- Using a set instead of a map when duplicate prefix sums matter.
- Forgetting the empty-prefix entry.

---

## Why is `splice(index, 1)` inside a loop O(n²)?

**Difficulty:** intermediate
**Tags:** arrays, splice, complexity

**Options**
- [x] Every call shifts all the remaining elements one position.
- [ ] It sorts the array after every removal.
- [ ] It allocates a new array for each call.
- [ ] It rebuilds the string representation of the array.

**Short answer**
Each splice shifts the tail, so `n` removals perform `n + (n-1) + ... + 1` moves.

**Detailed answer**
Removing an element at index `i` shifts every element after `i` one slot left. In the worst case that is `O(n)` per call, and `n` calls sum to `O(n²)`. A read/write pointer compacts the array in one pass and is `O(n)` total.

**Follow-up questions**
1. Which other array methods have the same hidden cost?
2. How would you remove duplicates in place in one pass?
3. When is a linked list a better fit for frequent removals?

**Common mistakes**
- Counting only the removed element.
- Using `filter` in a loop and calling it in place.
- Forgetting that `shift` has the same cost.

---

## Container With Most Water

Given heights, choose two lines that form the largest container. Return the maximum water area. Example: `height = [1,8,6,2,5,4,8,3,7]` returns `49`.

**Difficulty:** intermediate
**Tags:** array, two-pointer-opposite-ends, interview

**Options**
- [x] Two pointer — opposite ends: Move the shorter wall inward. A taller wall can only improve the area. (O(n) time)
- [ ] Partition / Dutch flag: Three regions grow from the left, middle, and right in one pass. (O(n) time)
- [ ] Kadane / subarray: Kadane restarts whenever the running sum becomes worse than the current value. (O(n) time)
- [ ] Anagram / permutation: Count characters in s, then cancel them with t. (O(n) time)

**Short answer**
Use two pointer — opposite ends. The optimized solution runs in O(n) time and O(1) space. Move the shorter wall inward. A taller wall can only improve the area.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(1) | Every pair of lines is tested. |
| Optimized | O(n) | O(1) | Each pointer moves at most n times. |

```js tab="Brute force" group="solution-container-most-water" groupTitle="Container With Most Water: brute force vs optimized"
function maxArea(height) {
  let best = 0;
  for (let i = 0; i < height.length; i++) {
    for (let j = i + 1; j < height.length; j++) {
      const area = Math.min(height[i], height[j]) * (j - i);
      best = Math.max(best, area);
    }
  }
  return best;
}
```

```js tab="Optimized" group="solution-container-most-water"
function maxArea(height) {
  let left = 0;
  let right = height.length - 1;
  let best = 0;

  while (left < right) {
    const area = Math.min(height[left], height[right]) * (right - left);
    best = Math.max(best, area);

    if (height[left] < height[right]) left++;
    else right--;
  }

  return best;
}
```

Invariant: Move the shorter wall inward. A taller wall can only improve the area. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Remove Duplicates from Sorted Array

Remove duplicates in place from a sorted array. Return the number of unique values. Example: `nums = [1,1,2]` returns `2, nums starts [1,2]`.

**Difficulty:** beginner
**Tags:** array, two-pointer-same-direction, interview

**Options**
- [x] Two pointer — same direction: The write pointer keeps the compacted prefix in place. (O(n) time)
- [ ] Sliding window — fixed: Slide the window by adding one value and removing one value. (O(n) time)
- [ ] Max product subarray: Track both the maximum and minimum product because a negative flips them. (O(n) time)
- [ ] String compression: Read and write pointers compress the input in place. (O(n) time)

**Short answer**
Use two pointer — same direction. The optimized solution runs in O(n) time and O(1) space. The write pointer keeps the compacted prefix in place.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force (Set) | O(n) | O(n) | Stores every unique value in a new Set. |
| Optimized | O(n) | O(1) | One read pointer and one write pointer. |

```js tab="Brute force" group="solution-remove-duplicates" groupTitle="Remove Duplicates from Sorted Array: brute force vs optimized"
function removeDuplicates(nums) {
  const unique = [...new Set(nums)];
  for (let i = 0; i < unique.length; i++) {
    nums[i] = unique[i];
  }
  return unique.length;
}
```

```js tab="Optimized" group="solution-remove-duplicates"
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

Invariant: The write pointer keeps the compacted prefix in place. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Sort Colors

Sort an array containing only 0, 1, and 2 in place without using a library sort. Example: `nums = [2,0,2,1,1,0]` returns `[0,0,1,1,2,2]`.

**Difficulty:** intermediate
**Tags:** array, partition-dutch-flag, interview

**Options**
- [x] Partition / Dutch flag: Three regions grow from the left, middle, and right in one pass. (O(n) time)
- [ ] Sliding window — fixed: Slide the window by adding one value and removing one value. (O(n) time)
- [ ] Max product subarray: Track both the maximum and minimum product because a negative flips them. (O(n) time)
- [ ] Two pointers — palindrome: Compare from both ends, skipping non-alphanumeric characters. (O(n) time)

**Short answer**
Use partition / dutch flag. The optimized solution runs in O(n) time and O(1) space. Three regions grow from the left, middle, and right in one pass.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force (sort) | O(n log n) | O(1) | Comparison sort ignores the three-value domain. |
| Optimized | O(n) | O(1) | Dutch national flag partition in one pass. |

```js tab="Brute force" group="solution-sort-colors" groupTitle="Sort Colors: brute force vs optimized"
function sortColors(nums) {
  nums.sort((a, b) => a - b);
  return nums;
}
```

```js tab="Optimized" group="solution-sort-colors"
function sortColors(nums) {
  let low = 0;
  let mid = 0;
  let high = nums.length - 1;

  while (mid <= high) {
    if (nums[mid] === 0) {
      [nums[low], nums[mid]] = [nums[mid], nums[low]];
      low++;
      mid++;
    } else if (nums[mid] === 1) {
      mid++;
    } else {
      [nums[mid], nums[high]] = [nums[high], nums[mid]];
      high--;
    }
  }

  return nums;
}
```

Invariant: Three regions grow from the left, middle, and right in one pass. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Maximum Average Subarray I

Find the contiguous subarray of length k with the largest average and return that average. Example: `nums = [1,12,-5,-6,50,3], k = 4` returns `12.75`.

**Difficulty:** beginner
**Tags:** array, sliding-window-fixed, interview

**Options**
- [x] Sliding window — fixed: Slide the window by adding one value and removing one value. (O(n) time)
- [ ] Prefix sum + HashMap: A prefix sum seen before means the difference equals k. (O(n) time)
- [ ] Binary search — answer: The hours needed decrease as speed increases, so binary search the speed. (O(n log max pile) time)
- [ ] Pattern matching — Z-algorithm: Build the Z array for pattern + separator + text, then read full matches. (O(n + m) time)

**Short answer**
Use sliding window — fixed. The optimized solution runs in O(n) time and O(1) space. Slide the window by adding one value and removing one value.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n·k) | O(1) | Each window is summed independently. |
| Optimized | O(n) | O(1) | Each element enters and leaves the window once. |

```js tab="Brute force" group="solution-max-average-subarray" groupTitle="Maximum Average Subarray I: brute force vs optimized"
function findMaxAverage(nums, k) {
  let best = -Infinity;

  for (let start = 0; start + k <= nums.length; start++) {
    let sum = 0;
    for (let i = start; i < start + k; i++) sum += nums[i];
    best = Math.max(best, sum / k);
  }

  return best;
}
```

```js tab="Optimized" group="solution-max-average-subarray"
function findMaxAverage(nums, k) {
  let sum = 0;
  for (let i = 0; i < k; i++) sum += nums[i];

  let best = sum;
  for (let i = k; i < nums.length; i++) {
    sum += nums[i] - nums[i - k];
    best = Math.max(best, sum);
  }

  return best / k;
}
```

Invariant: Slide the window by adding one value and removing one value. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Minimum Size Subarray Sum

Return the length of the shortest contiguous subarray whose sum is at least target. Example: `target = 7, nums = [2,3,1,2,4,3]` returns `2`.

**Difficulty:** intermediate
**Tags:** array, sliding-window-variable, interview

**Options**
- [x] Sliding window — variable: Grow the right edge, then shrink the left edge while valid. (O(n) time)
- [ ] Prefix XOR + HashMap: A prefix XOR seen before means the middle XOR equals k. (O(n) time)
- [ ] Anagram / permutation: Count characters in s, then cancel them with t. (O(n) time)
- [ ] Two pointer — opposite ends: Move the side with the smaller wall; the other side is already tall enough. (O(n) time)

**Short answer**
Use sliding window — variable. The optimized solution runs in O(n) time and O(1) space. Grow the right edge, then shrink the left edge while valid.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(1) | Every start/end pair is considered. |
| Optimized | O(n) | O(1) | Both pointers move forward only. |

```js tab="Brute force" group="solution-min-size-subarray-sum" groupTitle="Minimum Size Subarray Sum: brute force vs optimized"
function minSubArrayLen(target, nums) {
  let best = Infinity;

  for (let start = 0; start < nums.length; start++) {
    let sum = 0;
    for (let end = start; end < nums.length; end++) {
      sum += nums[end];
      if (sum >= target) {
        best = Math.min(best, end - start + 1);
        break;
      }
    }
  }

  return best === Infinity ? 0 : best;
}
```

```js tab="Optimized" group="solution-min-size-subarray-sum"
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

Invariant: Grow the right edge, then shrink the left edge while valid. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Sliding Window Maximum

Return the maximum value in every window of size k as the window moves left to right. Example: `nums = [1,3,-1,-3,5,3,6,7], k = 3` returns `[3,3,5,5,6,7]`.

**Difficulty:** advanced
**Tags:** array, monotonic-window, interview

**Options**
- [x] Monotonic window: A monotonic deque keeps candidate indices in decreasing value order. (O(n) time)
- [ ] 2D prefix sum: A 2D prefix sum answers each block in constant time. (O(m·n) time)
- [ ] Two pointers — palindrome: Compare from both ends, skipping non-alphanumeric characters. (O(n) time)
- [ ] Two pointer — opposite ends: Move the shorter wall inward. A taller wall can only improve the area. (O(n) time)

**Short answer**
Use monotonic window. The optimized solution runs in O(n) time and O(k) space. A monotonic deque keeps candidate indices in decreasing value order.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n·k) | O(1) | Each window is rescanned. |
| Optimized | O(n) | O(k) | Each index is pushed and popped at most once. |

```js tab="Brute force" group="solution-sliding-window-maximum" groupTitle="Sliding Window Maximum: brute force vs optimized"
function maxSlidingWindow(nums, k) {
  const result = [];

  for (let start = 0; start + k <= nums.length; start++) {
    let max = -Infinity;
    for (let i = start; i < start + k; i++) {
      max = Math.max(max, nums[i]);
    }
    result.push(max);
  }

  return result;
}
```

```js tab="Optimized" group="solution-sliding-window-maximum"
function maxSlidingWindow(nums, k) {
  const result = [];
  const deque = [];

  for (let i = 0; i < nums.length; i++) {
    while (deque.length && nums[deque[deque.length - 1]] <= nums[i]) {
      deque.pop();
    }
    deque.push(i);

    if (deque[0] <= i - k) deque.shift();
    if (i >= k - 1) result.push(nums[deque[0]]);
  }

  return result;
}
```

Invariant: A monotonic deque keeps candidate indices in decreasing value order. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Subarray Sum Equals K

Count the contiguous subarrays whose sum equals k. Values can be negative. Example: `nums = [1,1,1], k = 2` returns `2`.

**Difficulty:** intermediate
**Tags:** array, prefix-sum-hashmap, interview

**Options**
- [x] Prefix sum + HashMap: A prefix sum seen before means the difference equals k. (O(n) time)
- [ ] Kadane / subarray: Kadane restarts whenever the running sum becomes worse than the current value. (O(n) time)
- [ ] Anagram / permutation: Count characters in s, then cancel them with t. (O(n) time)
- [ ] Two pointer — opposite ends: Move the side with the smaller wall; the other side is already tall enough. (O(n) time)

**Short answer**
Use prefix sum + hashmap. The optimized solution runs in O(n) time and O(n) space. A prefix sum seen before means the difference equals k.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(1) | Every start/end pair is summed. |
| Optimized | O(n) | O(n) | The Map stores each prefix sum once. |

```js tab="Brute force" group="solution-subarray-sum-k" groupTitle="Subarray Sum Equals K: brute force vs optimized"
function subarraySum(nums, k) {
  let count = 0;

  for (let start = 0; start < nums.length; start++) {
    let sum = 0;
    for (let end = start; end < nums.length; end++) {
      sum += nums[end];
      if (sum === k) count++;
    }
  }

  return count;
}
```

```js tab="Optimized" group="solution-subarray-sum-k"
function subarraySum(nums, k) {
  const seen = new Map([[0, 1]]);
  let sum = 0;
  let count = 0;

  for (const num of nums) {
    sum += num;
    count += seen.get(sum - k) ?? 0;
    seen.set(sum, (seen.get(sum) ?? 0) + 1);
  }

  return count;
}
```

Invariant: A prefix sum seen before means the difference equals k. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Matrix Block Sum

For every cell, return the sum of all matrix values within k rows and k columns of it. Example: `mat = [[1,2,3],[4,5,6],[7,8,9]], k = 1` returns `[[12,21,16],[27,45,33],[24,39,28]]`.

**Difficulty:** intermediate
**Tags:** array, 2d-prefix-sum, interview

**Options**
- [x] 2D prefix sum: A 2D prefix sum answers each block in constant time. (O(m·n) time)
- [ ] Subarray XOR / sum: The first time a prefix sum appears fixes the best start index. (O(n) time)
- [ ] Two pointers — reverse: Swap from both ends; the output string is not auxiliary space. (O(n) time)
- [ ] Two pointer — same direction: The write pointer keeps the compacted prefix in place. (O(n) time)

**Short answer**
Use 2d prefix sum. The optimized solution runs in O(m·n) time and O(m·n) space. A 2D prefix sum answers each block in constant time.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(m·n·k²) | O(1) | Each block is summed cell by cell. |
| Optimized | O(m·n) | O(m·n) | The 2D prefix table pays for itself after two queries. |

```js tab="Brute force" group="solution-matrix-block-sum" groupTitle="Matrix Block Sum: brute force vs optimized"
function matrixBlockSum(mat, k) {
  const rows = mat.length;
  const cols = mat[0].length;
  const answer = Array.from({ length: rows }, () => Array(cols).fill(0));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      const top = Math.max(0, r - k);
      const bottom = Math.min(rows - 1, r + k);
      const left = Math.max(0, c - k);
      const right = Math.min(cols - 1, c + k);

      for (let i = top; i <= bottom; i++) {
        for (let j = left; j <= right; j++) {
          sum += mat[i][j];
        }
      }

      answer[r][c] = sum;
    }
  }

  return answer;
}
```

```js tab="Optimized" group="solution-matrix-block-sum"
function matrixBlockSum(mat, k) {
  const rows = mat.length;
  const cols = mat[0].length;
  const prefix = Array.from({ length: rows + 1 }, () => Array(cols + 1).fill(0));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      prefix[r + 1][c + 1] =
        mat[r][c] + prefix[r][c + 1] + prefix[r + 1][c] - prefix[r][c];
    }
  }

  const blockSum = (r1, c1, r2, c2) =>
    prefix[r2 + 1][c2 + 1] -
    prefix[r1][c2 + 1] -
    prefix[r2 + 1][c1] +
    prefix[r1][c1];

  const answer = Array.from({ length: rows }, () => Array(cols).fill(0));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      answer[r][c] = blockSum(
        Math.max(0, r - k),
        Math.max(0, c - k),
        Math.min(rows - 1, r + k),
        Math.min(cols - 1, c + k)
      );
    }
  }

  return answer;
}
```

Invariant: A 2D prefix sum answers each block in constant time. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Maximum Subarray

Find the contiguous subarray with the largest sum and return that sum. Example: `nums = [-2,1,-3,4,-1,2,1,-5,4]` returns `6`.

**Difficulty:** intermediate
**Tags:** array, kadane-subarray, interview

**Options**
- [x] Kadane / subarray: Kadane restarts whenever the running sum becomes worse than the current value. (O(n) time)
- [ ] Binary search — index: Discard half of the remaining range every step. (O(log n) time)
- [ ] String compression: Read and write pointers compress the input in place. (O(n) time)
- [ ] Partition / Dutch flag: Three regions grow from the left, middle, and right in one pass. (O(n) time)

**Short answer**
Use kadane / subarray. The optimized solution runs in O(n) time and O(1) space. Kadane restarts whenever the running sum becomes worse than the current value.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(1) | Every subarray sum is considered. |
| Optimized | O(n) | O(1) | One running sum and one best sum. |

```js tab="Brute force" group="solution-maximum-subarray" groupTitle="Maximum Subarray: brute force vs optimized"
function maxSubArray(nums) {
  let best = -Infinity;

  for (let start = 0; start < nums.length; start++) {
    let sum = 0;
    for (let end = start; end < nums.length; end++) {
      sum += nums[end];
      best = Math.max(best, sum);
    }
  }

  return best;
}
```

```js tab="Optimized" group="solution-maximum-subarray"
function maxSubArray(nums) {
  let best = nums[0];
  let current = nums[0];

  for (let i = 1; i < nums.length; i++) {
    current = Math.max(nums[i], current + nums[i]);
    best = Math.max(best, current);
  }

  return best;
}
```

Invariant: Kadane restarts whenever the running sum becomes worse than the current value. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Binary Search

Search a sorted array for target. Return its index, or -1 when it is absent. Example: `nums = [-1,0,3,5,9,12], target = 9` returns `4`.

**Difficulty:** beginner
**Tags:** array, binary-search-index, interview

**Options**
- [x] Binary search — index: Discard half of the remaining range every step. (O(log n) time)
- [ ] Sliding window — longest: Jump the left edge past the last occurrence of a repeated character. (O(n) time)
- [ ] Pattern matching — Rabin-Karp: A 20-bit rolling mask replaces full string comparisons. (O(n) time)
- [ ] Sliding window — variable: Grow the right edge, then shrink the left edge while valid. (O(n) time)

**Short answer**
Use binary search — index. The optimized solution runs in O(log n) time and O(1) space. Discard half of the remaining range every step.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n) | O(1) | Checks each element once. |
| Optimized | O(log n) | O(1) | The search range halves every iteration. |

```js tab="Brute force" group="solution-binary-search" groupTitle="Binary Search: brute force vs optimized"
function binarySearch(nums, target) {
  for (let i = 0; i < nums.length; i++) {
    if (nums[i] === target) return i;
  }
  return -1;
}
```

```js tab="Optimized" group="solution-binary-search"
function binarySearch(nums, target) {
  let left = 0;
  let right = nums.length - 1;

  while (left <= right) {
    const mid = left + Math.floor((right - left) / 2);

    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }

  return -1;
}
```

Invariant: Discard half of the remaining range every step. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

**Follow-up questions**
1. What invariant does the optimized loop maintain, and where would you state it in code?
2. Which input shape makes the brute force unacceptable at production scale?
3. What edge case would you test before shipping this solution?

**Common mistakes**
- Jumping to the optimized pattern without stating the brute force and its complexity.
- Moving a pointer or shrinking a window without proving the invariant still holds.
- Testing only the happy path and missing empty, single-element, or duplicate inputs.
- Claiming the asymptotic bound without checking the actual loop or pointer movement.
