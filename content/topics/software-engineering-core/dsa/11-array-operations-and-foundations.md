---
title: Array operations and 50 foundation solutions
summary: "Every array operation from scratch plus 50 beginner drills, each with runnable JavaScript, the invariant that makes it correct, and its Big-O time and space cost."
difficulty: beginner
catalogTracks: [software-engineering-core]
tags: [dsa, arrays, operations, foundation, javascript, complexity]
objectives:
  - Implement access, insert, delete, search, sort, reverse, rotate, merge, aggregate, and copy operations without built-in shortcuts
  - Solve 50 array foundation drills with correct boundary handling
  - State the time and space complexity of every operation
---

## How to use this lesson

Phase 1 builds the primitives; Phase 2 applies them. Write each function once by hand, then check the complexity line. In an interview, the code is only half the answer — naming the cost is the other half.

All snippets are plain JavaScript. Inputs are arrays already in memory, so a "read n integers" exercise becomes a function that receives the array.

```mermaid title="From array operations to foundation drills"
flowchart LR
  Ops[Ten operation families] --> Drills[50 foundation drills]
  Drills --> Patterns[Two pointers, windows, and prefix sums]
```

## The cost model to state out loud

| Operation | Time | Why |
| --- | --- | --- |
| Read or write `values[i]` | O(1) | Direct offset into contiguous storage |
| Push or pop at the end | O(1) amortized | The engine may resize, but the average is constant |
| Insert or delete at the front or middle | O(n) | Every later element shifts by one slot |
| Scan, sum, filter, reverse | O(n) | One pass over the elements |
| Sort with a comparison sort | O(n log n) best case | Comparison lower bound |
| Binary search | O(log n) | The search space halves each step |

> [!INFO]
> Auxiliary space counts the extra memory you allocate, not the input. Reversing in place is O(1) auxiliary space; building a reversed copy is O(n).

> [!WARNING]
> `splice` in the middle of an array is O(n). Calling it inside a loop that removes many elements is O(n²). Use a read/write pointer when compacting instead.

## Phase 1: The ten operation families

### 1. Basic operations

```js
function accessAt(values, index) {
  if (index < 0 || index >= values.length) return undefined;
  return values[index];
}

function updateAt(values, index, value) {
  if (index < 0 || index >= values.length) throw new RangeError("index out of bounds");
  values[index] = value;
  return values;
}

function traverse(values, visit = (value, index) => console.log(index, value)) {
  for (let index = 0; index < values.length; index++) {
    visit(values[index], index);
  }
}

function lengthOf(values) {
  let count = 0;
  for (const value of values) count++;
  return count;
}
```

**Time:** access, update, and length are O(1); traversal is O(n). **Space:** O(1).

### 2. Insert operations

```js
function insertEnd(values, value) {
  values[values.length] = value;
  return values;
}

function insertBeginning(values, value) {
  for (let index = values.length; index > 0; index--) {
    values[index] = values[index - 1];
  }
  values[0] = value;
  return values;
}

function insertAt(values, index, value) {
  if (index < 0 || index > values.length) throw new RangeError("index out of bounds");
  for (let cursor = values.length; cursor > index; cursor--) {
    values[cursor] = values[cursor - 1];
  }
  values[index] = value;
  return values;
}
```

**Time:** insert at end is O(1) amortized; insert at the beginning or middle is O(n) because of the shift. **Space:** O(1).

### 3. Delete operations

```js
function deleteEnd(values) {
  if (values.length === 0) return values;
  values.length -= 1;
  return values;
}

function deleteAt(values, index) {
  if (index < 0 || index >= values.length) throw new RangeError("index out of bounds");
  for (let cursor = index; cursor < values.length - 1; cursor++) {
    values[cursor] = values[cursor + 1];
  }
  values.length -= 1;
  return values;
}

function deleteBeginning(values) {
  return deleteAt(values, 0);
}

function deleteByValue(values, target) {
  const index = linearSearch(values, target);
  return index === -1 ? values : deleteAt(values, index);
}
```

**Time:** delete at end is O(1); delete at the beginning, middle, or by value is O(n). **Space:** O(1).

### 4. Search operations

```js
function linearSearch(values, target) {
  for (let index = 0; index < values.length; index++) {
    if (values[index] === target) return index;
  }
  return -1;
}

function binarySearch(values, target) {
  let left = 0;
  let right = values.length - 1;

  while (left <= right) {
    const middle = left + Math.floor((right - left) / 2);
    if (values[middle] === target) return middle;
    if (values[middle] < target) left = middle + 1;
    else right = middle - 1;
  }

  return -1;
}
```

**Time:** linear search is O(n); binary search is O(log n) but requires a sorted array. **Space:** O(1).

### 5. Sort operations

```js
function insertionSort(values, compare = (first, second) => first - second) {
  for (let index = 1; index < values.length; index++) {
    const current = values[index];
    let cursor = index - 1;

    while (cursor >= 0 && compare(values[cursor], current) > 0) {
      values[cursor + 1] = values[cursor];
      cursor--;
    }

    values[cursor + 1] = current;
  }
  return values;
}

function sortAscending(values) {
  return insertionSort(values, (first, second) => first - second);
}

function sortDescending(values) {
  return insertionSort(values, (first, second) => second - first);
}

function sortWith(values, compare) {
  return insertionSort(values, compare);
}
```

**Time:** O(n²) worst case, O(n) on already-sorted input. **Space:** O(1).

> [!TIP]
> A comparison sort cannot beat O(n log n) in the worst case. Replace insertion sort with merge sort when the input is large; the comparator contract stays the same: negative means "first comes before second", zero means "tie", positive means "first comes after second".

### 6. Reverse operations

```js
function reverseRange(values, left, right) {
  while (left < right) {
    [values[left], values[right]] = [values[right], values[left]];
    left++;
    right--;
  }
  return values;
}

function reverseFull(values) {
  return reverseRange(values, 0, values.length - 1);
}

function reverseSubarray(values, start, end) {
  if (start < 0 || end >= values.length || start >= end) return values;
  return reverseRange(values, start, end);
}

function rotateLeftUsingThreeReversals(values, k) {
  const length = values.length;
  if (length === 0) return values;
  const steps = ((k % length) + length) % length;
  reverseRange(values, 0, steps - 1);
  reverseRange(values, steps, length - 1);
  reverseRange(values, 0, length - 1);
  return values;
}
```

**Time:** O(n). **Space:** O(1). The three-reversal trick is the in-place rotation primitive: reverse the prefix, reverse the suffix, then reverse the whole array.

### 7. Rotation operations

```js
function rotateLeftByOne(values) {
  if (values.length < 2) return values;
  const first = values[0];
  for (let index = 0; index < values.length - 1; index++) {
    values[index] = values[index + 1];
  }
  values[values.length - 1] = first;
  return values;
}

function rotateRightByOne(values) {
  if (values.length < 2) return values;
  const last = values[values.length - 1];
  for (let index = values.length - 1; index > 0; index--) {
    values[index] = values[index - 1];
  }
  values[0] = last;
  return values;
}

function rotateLeft(values, k) {
  const length = values.length;
  if (length === 0) return values;
  const steps = ((k % length) + length) % length;
  reverseRange(values, 0, steps - 1);
  reverseRange(values, steps, length - 1);
  reverseRange(values, 0, length - 1);
  return values;
}

function rotateRight(values, k) {
  const length = values.length;
  if (length === 0) return values;
  const steps = ((k % length) + length) % length;
  return rotateLeft(values, length - steps);
}

function cyclicRotateByOne(values) {
  return rotateRightByOne(values);
}
```

**Time:** O(n) for every variant. **Space:** O(1). Normalize `k` first; otherwise `k` larger than the length or negative breaks the index math.

### 8. Merge and split operations

```js
function mergeSorted(first, second) {
  const merged = [];
  let left = 0;
  let right = 0;

  while (left < first.length && right < second.length) {
    if (first[left] <= second[right]) merged.push(first[left++]);
    else merged.push(second[right++]);
  }

  while (left < first.length) merged.push(first[left++]);
  while (right < second.length) merged.push(second[right++]);
  return merged;
}

function mergeUnsorted(first, second) {
  const merged = new Array(first.length + second.length);
  let cursor = 0;
  for (const value of first) merged[cursor++] = value;
  for (const value of second) merged[cursor++] = value;
  return merged;
}

function splitAt(values, index) {
  const cut = Math.max(0, Math.min(index, values.length));
  const left = [];
  const right = [];

  for (let cursor = 0; cursor < values.length; cursor++) {
    if (cursor < cut) left[left.length] = values[cursor];
    else right[right.length] = values[cursor];
  }

  return [left, right];
}
```

**Time:** merging two sorted arrays is O(n + m); merging unsorted arrays is O(n + m); splitting is O(n). **Space:** O(n + m).

### 9. Aggregation operations

```js
function findMinimum(values) {
  if (values.length === 0) return undefined;
  let minimum = values[0];
  for (let index = 1; index < values.length; index++) {
    if (values[index] < minimum) minimum = values[index];
  }
  return minimum;
}

function findMaximum(values) {
  if (values.length === 0) return undefined;
  let maximum = values[0];
  for (let index = 1; index < values.length; index++) {
    if (values[index] > maximum) maximum = values[index];
  }
  return maximum;
}

function sum(values) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

function product(values) {
  let total = 1;
  for (const value of values) total *= value;
  return total;
}

function countOccurrences(values, target) {
  let count = 0;
  for (const value of values) if (value === target) count++;
  return count;
}

function buildFrequencyMap(values) {
  const frequency = new Map();
  for (const value of values) {
    frequency.set(value, (frequency.get(value) ?? 0) + 1);
  }
  return frequency;
}
```

**Time:** O(n) for each. **Space:** O(1) except the frequency map, which is O(d) where d is the number of distinct values.

### 10. Copy operations

```js
function shallowCopy(values) {
  return values.slice();
}

function deepCopy(value) {
  if (Array.isArray(value)) return value.map(deepCopy);
  if (value !== null && typeof value === "object") {
    const copy = {};
    for (const key of Object.keys(value)) copy[key] = deepCopy(value[key]);
    return copy;
  }
  return value;
}

function copySubarray(values, start, end) {
  const copy = [];
  const from = Math.max(0, start);
  const to = Math.min(end, values.length);
  for (let index = from; index < to; index++) copy.push(values[index]);
  return copy;
}

function copyManually(values) {
  const copy = new Array(values.length);
  for (let index = 0; index < values.length; index++) copy[index] = values[index];
  return copy;
}
```

**Time:** O(n). **Space:** O(n). A shallow copy shares nested objects; a deep copy recursively duplicates them.

## Phase 2: 50 foundation drills

### 1. Print n integers

```js
function printValues(values) {
  for (const value of values) console.log(value);
}
```

**Time:** O(n). **Space:** O(1).

### 2. Sum of all elements

```js
function arraySum(values) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}
```

**Time:** O(n). **Space:** O(1).

### 3. Average of elements

```js
function average(values) {
  if (values.length === 0) return 0;
  let total = 0;
  for (const value of values) total += value;
  return total / values.length;
}
```

**Time:** O(n). **Space:** O(1).

### 4. Maximum element

```js
function maximum(values) {
  if (values.length === 0) return undefined;
  let best = values[0];
  for (const value of values) if (value > best) best = value;
  return best;
}
```

**Time:** O(n). **Space:** O(1).

### 5. Minimum element

```js
function minimum(values) {
  if (values.length === 0) return undefined;
  let best = values[0];
  for (const value of values) if (value < best) best = value;
  return best;
}
```

**Time:** O(n). **Space:** O(1).

### 6. Count positive, negative, and zero

```js
function classifySigns(values) {
  let positive = 0;
  let negative = 0;
  let zero = 0;

  for (const value of values) {
    if (value > 0) positive++;
    else if (value < 0) negative++;
    else zero++;
  }

  return { positive, negative, zero };
}
```

**Time:** O(n). **Space:** O(1).

### 7. Count even and odd

```js
function countEvenOdd(values) {
  let even = 0;
  let odd = 0;
  for (const value of values) {
    if (value % 2 === 0) even++;
    else odd++;
  }
  return { even, odd };
}
```

**Time:** O(n). **Space:** O(1).

### 8. Index of the maximum element

```js
function indexOfMaximum(values) {
  if (values.length === 0) return -1;
  let bestIndex = 0;
  for (let index = 1; index < values.length; index++) {
    if (values[index] > values[bestIndex]) bestIndex = index;
  }
  return bestIndex;
}
```

**Time:** O(n). **Space:** O(1).

### 9. Index of the minimum element

```js
function indexOfMinimum(values) {
  if (values.length === 0) return -1;
  let bestIndex = 0;
  for (let index = 1; index < values.length; index++) {
    if (values[index] < values[bestIndex]) bestIndex = index;
  }
  return bestIndex;
}
```

**Time:** O(n). **Space:** O(1).

### 10. Elements greater than k

```js
function greaterThan(values, k) {
  const result = [];
  for (const value of values) if (value > k) result.push(value);
  return result;
}
```

**Time:** O(n). **Space:** O(n) for the output.

### 11. Check whether an element exists

```js
function contains(values, target) {
  for (const value of values) if (value === target) return true;
  return false;
}
```

**Time:** O(n). **Space:** O(1).

### 12. Count occurrences of a value

```js
function occurrences(values, target) {
  let count = 0;
  for (const value of values) if (value === target) count++;
  return count;
}
```

**Time:** O(n). **Space:** O(1).

### 13. First occurrence of a value

```js
function firstOccurrence(values, target) {
  for (let index = 0; index < values.length; index++) {
    if (values[index] === target) return index;
  }
  return -1;
}
```

**Time:** O(n). **Space:** O(1).

### 14. Last occurrence of a value

```js
function lastOccurrence(values, target) {
  for (let index = values.length - 1; index >= 0; index--) {
    if (values[index] === target) return index;
  }
  return -1;
}
```

**Time:** O(n). **Space:** O(1).

### 15. Check whether all elements are unique

```js
function allUnique(values) {
  const seen = new Set();
  for (const value of values) {
    if (seen.has(value)) return false;
    seen.add(value);
  }
  return true;
}
```

**Time:** O(n). **Space:** O(n).

### 16. Sum of even elements

```js
function sumEven(values) {
  let total = 0;
  for (const value of values) if (value % 2 === 0) total += value;
  return total;
}
```

**Time:** O(n). **Space:** O(1).

### 17. Sum of odd elements

```js
function sumOdd(values) {
  let total = 0;
  for (const value of values) if (value % 2 !== 0) total += value;
  return total;
}
```

**Time:** O(n). **Space:** O(1).

### 18. Count prime numbers

```js
function isPrime(value) {
  if (value < 2) return false;
  if (value % 2 === 0) return value === 2;
  for (let divisor = 3; divisor * divisor <= value; divisor += 2) {
    if (value % divisor === 0) return false;
  }
  return true;
}

function countPrimes(values) {
  let count = 0;
  for (const value of values) if (isPrime(value)) count++;
  return count;
}
```

**Time:** O(n√m), where m is the largest value. **Space:** O(1).

### 19. Count multiples of both 3 and 5

```js
function countMultiplesOfThreeAndFive(values) {
  let count = 0;
  for (const value of values) if (value % 3 === 0 && value % 5 === 0) count++;
  return count;
}
```

**Time:** O(n). **Space:** O(1).

### 20. Count perfect squares

```js
function isPerfectSquare(value) {
  if (value < 0) return false;
  const root = Math.round(Math.sqrt(value));
  return root * root === value;
}

function countPerfectSquares(values) {
  let count = 0;
  for (const value of values) if (isPerfectSquare(value)) count++;
  return count;
}
```

**Time:** O(n). **Space:** O(1).

### 21. Squares of all numbers

```js
function squares(values) {
  const result = new Array(values.length);
  for (let index = 0; index < values.length; index++) {
    result[index] = values[index] * values[index];
  }
  return result;
}
```

**Time:** O(n). **Space:** O(n).

### 22. Keep only even elements

```js
function evens(values) {
  const result = [];
  for (const value of values) if (value % 2 === 0) result.push(value);
  return result;
}
```

**Time:** O(n). **Space:** O(n).

### 23. Replace negative numbers with 0

```js
function replaceNegatives(values) {
  for (let index = 0; index < values.length; index++) {
    if (values[index] < 0) values[index] = 0;
  }
  return values;
}
```

**Time:** O(n). **Space:** O(1).

### 24. Replace even with 1 and odd with 0

```js
function parityMap(values) {
  const result = new Array(values.length);
  for (let index = 0; index < values.length; index++) {
    result[index] = values[index] % 2 === 0 ? 1 : 0;
  }
  return result;
}
```

**Time:** O(n). **Space:** O(n).

### 25. Swap the first and last elements

```js
function swapEnds(values) {
  if (values.length < 2) return values;
  const last = values.length - 1;
  [values[0], values[last]] = [values[last], values[0]];
  return values;
}
```

**Time:** O(1). **Space:** O(1).

### 26. Reverse an array without built-in reverse

```js
function reverseArray(values) {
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

### 27. Rotate left by one position

```js
function rotateLeftOne(values) {
  if (values.length < 2) return values;
  const first = values[0];
  for (let index = 0; index < values.length - 1; index++) {
    values[index] = values[index + 1];
  }
  values[values.length - 1] = first;
  return values;
}
```

**Time:** O(n). **Space:** O(1).

### 28. Rotate right by one position

```js
function rotateRightOne(values) {
  if (values.length < 2) return values;
  const last = values[values.length - 1];
  for (let index = values.length - 1; index > 0; index--) {
    values[index] = values[index - 1];
  }
  values[0] = last;
  return values;
}
```

**Time:** O(n). **Space:** O(1).

### 29. Swap alternate elements

```js
function swapAlternate(values) {
  for (let index = 0; index + 1 < values.length; index += 2) {
    [values[index], values[index + 1]] = [values[index + 1], values[index]];
  }
  return values;
}
```

**Time:** O(n). **Space:** O(1).

### 30. Copy one array into another manually

```js
function copyArray(values) {
  const copy = new Array(values.length);
  for (let index = 0; index < values.length; index++) copy[index] = values[index];
  return copy;
}
```

**Time:** O(n). **Space:** O(n).

### 31. Compare arrays for equal order and elements

```js
function equalInOrder(first, second) {
  if (first.length !== second.length) return false;
  for (let index = 0; index < first.length; index++) {
    if (first[index] !== second[index]) return false;
  }
  return true;
}
```

**Time:** O(n). **Space:** O(1).

### 32. Compare arrays ignoring order

```js
function equalIgnoringOrder(first, second) {
  if (first.length !== second.length) return false;
  const counts = new Map();

  for (const value of first) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  for (const value of second) {
    const remaining = counts.get(value) ?? 0;
    if (remaining === 0) return false;
    if (remaining === 1) counts.delete(value);
    else counts.set(value, remaining - 1);
  }

  return true;
}
```

**Time:** O(n). **Space:** O(n). The frequency check preserves duplicates, so `[1, 1, 2]` and `[1, 2, 2]` are not equal.

### 33. Merge two arrays into a third

```js
function mergeArrays(first, second) {
  const result = new Array(first.length + second.length);
  let cursor = 0;
  for (const value of first) result[cursor++] = value;
  for (const value of second) result[cursor++] = value;
  return result;
}
```

**Time:** O(n + m). **Space:** O(n + m).

### 34. Find common elements between two arrays

```js
function commonElements(first, second) {
  const lookup = new Set(second);
  const seen = new Set();
  const result = [];

  for (const value of first) {
    if (lookup.has(value) && !seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }

  return result;
}
```

**Time:** O(n + m). **Space:** O(n + m). Duplicates are removed by design; use the multiplicity version below when duplicates matter.

### 35. Elements present in one array but not the other

```js
function symmetricDifference(first, second) {
  const firstSet = new Set(first);
  const secondSet = new Set(second);
  const result = [];

  for (const value of firstSet) if (!secondSet.has(value)) result.push(value);
  for (const value of secondSet) if (!firstSet.has(value)) result.push(value);
  return result;
}
```

**Time:** O(n + m). **Space:** O(n + m).

### 36. Count common elements

```js
function countCommon(first, second) {
  const counts = new Map();
  for (const value of first) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  let common = 0;
  for (const value of second) {
    const remaining = counts.get(value) ?? 0;
    if (remaining > 0) {
      common++;
      counts.set(value, remaining - 1);
    }
  }

  return common;
}
```

**Time:** O(n + m). **Space:** O(n). This counts with multiplicity: `[1, 1, 2]` and `[1, 2, 2]` share two elements.

### 37. Element-wise sum of two arrays

```js
function elementWiseSum(first, second) {
  const length = Math.min(first.length, second.length);
  const result = new Array(length);
  for (let index = 0; index < length; index++) {
    result[index] = first[index] + second[index];
  }
  return result;
}
```

**Time:** O(min(n, m)). **Space:** O(min(n, m)). Decide explicitly what should happen when lengths differ; this version truncates to the shorter array.

### 38. Element-wise product of two arrays

```js
function elementWiseProduct(first, second) {
  const length = Math.min(first.length, second.length);
  const result = new Array(length);
  for (let index = 0; index < length; index++) {
    result[index] = first[index] * second[index];
  }
  return result;
}
```

**Time:** O(min(n, m)). **Space:** O(min(n, m)).

### 39. Build a frequency array

```js
function frequencyArray(values) {
  let maximum = 0;
  for (const value of values) if (value > maximum) maximum = value;

  const counts = new Array(maximum + 1).fill(0);
  for (const value of values) counts[value]++;
  return counts;
}
```

**Time:** O(n + max). **Space:** O(max). This only works for non-negative integers. Use a `Map` when values are sparse, negative, or not numeric.

### 40. Print elements that appear more than once

```js
function repeatedElements(values) {
  const counts = new Map();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const result = [];
  for (const [value, count] of counts) {
    if (count > 1) result.push(value);
  }
  return result;
}
```

**Time:** O(n). **Space:** O(n).

### 41. Check ascending order

```js
function isAscending(values) {
  for (let index = 1; index < values.length; index++) {
    if (values[index] < values[index - 1]) return false;
  }
  return true;
}
```

**Time:** O(n). **Space:** O(1). Equal neighbours are allowed, so this checks non-decreasing order.

### 42. Check descending order

```js
function isDescending(values) {
  for (let index = 1; index < values.length; index++) {
    if (values[index] > values[index - 1]) return false;
  }
  return true;
}
```

**Time:** O(n). **Space:** O(1).

### 43. Second largest element

```js
function secondLargest(values) {
  let largest = -Infinity;
  let second = -Infinity;

  for (const value of values) {
    if (value > largest) {
      second = largest;
      largest = value;
    } else if (value < largest && value > second) {
      second = value;
    }
  }

  return second === -Infinity ? undefined : second;
}
```

**Time:** O(n). **Space:** O(1). The strict comparison skips duplicates, so the answer is the second distinct largest value.

### 44. Second smallest element

```js
function secondSmallest(values) {
  let smallest = Infinity;
  let second = Infinity;

  for (const value of values) {
    if (value < smallest) {
      second = smallest;
      smallest = value;
    } else if (value > smallest && value < second) {
      second = value;
    }
  }

  return second === Infinity ? undefined : second;
}
```

**Time:** O(n). **Space:** O(1).

### 45. Difference between largest and smallest

```js
function range(values) {
  if (values.length === 0) return undefined;
  let smallest = values[0];
  let largest = values[0];

  for (const value of values) {
    if (value < smallest) smallest = value;
    if (value > largest) largest = value;
  }

  return largest - smallest;
}
```

**Time:** O(n). **Space:** O(1).

### 46. Sum excluding the largest and smallest

```js
function sumWithoutExtremes(values) {
  if (values.length < 2) return 0;

  let total = 0;
  let smallest = Infinity;
  let largest = -Infinity;

  for (const value of values) {
    total += value;
    if (value < smallest) smallest = value;
    if (value > largest) largest = value;
  }

  return total - smallest - largest;
}
```

**Time:** O(n). **Space:** O(1). This removes one occurrence of the minimum and one of the maximum.

### 47. Count pairs with a given sum

```js
function countPairsWithSum(values, target) {
  const seen = new Map();
  let pairs = 0;

  for (const value of values) {
    pairs += seen.get(target - value) ?? 0;
    seen.set(value, (seen.get(value) ?? 0) + 1);
  }

  return pairs;
}
```

**Time:** O(n). **Space:** O(n). This is the hash-map version; the brute-force double loop is O(n²) and only needs O(1) space.

### 48. Count elements above the average

```js
function countAboveAverage(values) {
  if (values.length === 0) return 0;

  let total = 0;
  for (const value of values) total += value;
  const average = total / values.length;

  let count = 0;
  for (const value of values) if (value > average) count++;
  return count;
}
```

**Time:** O(n). **Space:** O(1).

### 49. Frequency of each distinct element

```js
function printFrequencies(values) {
  const counts = new Map();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  for (const [value, count] of counts) {
    console.log(value, count);
  }
}
```

**Time:** O(n). **Space:** O(d), where d is the number of distinct values.

### 50. Elements that occur exactly once

```js
function uniqueOnce(values) {
  const counts = new Map();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const result = [];
  for (const [value, count] of counts) {
    if (count === 1) result.push(value);
  }
  return result;
}
```

**Time:** O(n). **Space:** O(n).

## Complexity recap

| Family | Common cost | Space trap |
| --- | --- | --- |
| Access and update | O(1) | None |
| Insert or delete in the middle | O(n) | In-place shift |
| Linear scan | O(n) | O(1) |
| Binary search | O(log n) | O(1) iterative |
| Comparison sort | O(n log n) lower bound | O(n) for merge sort |
| Reverse or rotate | O(n) | O(1) with two pointers |
| Merge | O(n + m) | O(n + m) output |
| Frequency counting | O(n) | O(d) distinct values |

> [!WARNING]
> Do not quote O(1) for `unshift`, `shift`, or `splice` at the front. They move every later element, so they are O(n) — and O(n²) inside a loop.

## Key takeaways

- State the index contract before writing the loop: inclusive or exclusive end.
- Normalize rotations with `((k % n) + n) % n`.
- Prefer two pointers and read/write pointers over repeated `splice`.
- Every aggregation is a single pass; do not sort just to find a minimum or maximum.
- Say both costs: time and auxiliary space.
