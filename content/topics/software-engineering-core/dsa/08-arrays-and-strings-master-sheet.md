---
title: Arrays and strings master sheet
summary: "A six-phase curriculum for arrays and strings: operations, 100 foundation drills, and the 110-problem interview index grouped by two pointers, sliding windows, prefix sums, binary search, anagrams, palindromes, and pattern matching."
difficulty: advanced
catalogTracks: [software-engineering-core]
tags: [dsa, arrays, strings, two-pointers, sliding-window, prefix-sum, binary-search, pattern-matching]
covers: [arrays, strings, hashing, two-pointers, sliding-window, binary-search]
objectives:
  - Implement array and string operations without relying on library shortcuts
  - Recognize the six array and string pattern families from the prompt
  - Choose between two pointers, windows, prefix sums, and binary search
  - Practice the 110-problem index one pattern group at a time
---

## Why this matters in production

Arrays and strings are the data shapes of most request payloads. A missing boundary check in an array rotation becomes a pagination bug; an accidental `splice` inside a loop becomes a quadratic endpoint; a string scan that rebuilds the substring on every step becomes a memory spike. The patterns in this sheet are the ones that keep those operations linear and predictable.

The six phases are deliberate: operations before drills, drills before patterns, patterns before interview problems. Skipping Phase 1 makes Phase 5 feel like memorization; finishing Phase 1 makes the patterns feel inevitable.

## The six-phase map

```mermaid title="Arrays and strings curriculum"
flowchart TD
  Ops[Phase 1: array operations] --> Drills[Phase 2: 50 array drills]
  Drills --> StringOps[Phase 3: string operations]
  StringOps --> StringDrills[Phase 4: 50 string drills]
  StringDrills --> ArrayPatterns[Phase 5: 72 array patterns]
  ArrayPatterns --> StringPatterns[Phase 6: 38 string patterns]
  StringPatterns --> Interview[Interview practice and revision]
```

> [!INFO]
> Work one phase at a time. Phase 1 and Phase 3 are about mechanics; Phase 5 and Phase 6 are about recognition. Mixing them hides which skill is missing.

## Phase 1: Array operations

Implement these from scratch before using built-ins in an interview.

| Category | Operations |
| --- | --- |
| Basic | access at index, update, traverse, length |
| Insert | at end, at start, at index |
| Delete | at end, at start, at index, by value |
| Search | linear, binary |
| Sort | ascending, descending, custom comparator |
| Reverse | full array, subarray `i..j`, three-step reversal |
| Rotate | left by 1, right by 1, left by `k`, right by `k`, cyclic |
| Merge / split | two sorted arrays, two unsorted arrays, split at index |
| Aggregate | min, max, sum, product, count, frequency map |
| Copy | shallow, deep, subarray, manual copy |

```js tab="Insert and delete" group="array-ops" groupTitle="Array operations without hidden quadratic work"
function insertAt(values, index, value) {
  if (index < 0 || index > values.length) throw new RangeError("index out of bounds");
  for (let cursor = values.length; cursor > index; cursor--) {
    values[cursor] = values[cursor - 1];
  }
  values[index] = value;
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
```

```js tab="Reverse and rotate" group="array-ops"
function reverseRange(values, left, right) {
  while (left < right) {
    [values[left], values[right]] = [values[right], values[left]];
    left++;
    right--;
  }
  return values;
}

function rotateRight(values, k) {
  const steps = ((k % values.length) + values.length) % values.length;
  reverseRange(values, 0, values.length - 1);
  reverseRange(values, 0, steps - 1);
  reverseRange(values, steps, values.length - 1);
  return values;
}
```

```js tab="Merge sorted arrays" group="array-ops"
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
```

> [!WARNING]
> `splice` in the middle of an array is `O(n)` because every later element shifts. A loop that calls `splice(index, 1)` for every removal is `O(n²)`. Prefer a read/write pointer when compacting in place.

## Phase 2: 50 array foundation drills

| # | Drill | # | Drill |
| --- | --- | --- | --- |
| 1 | Read `n` integers and print them | 26 | Reverse without `reverse` |
| 2 | Sum all elements | 27 | Rotate left by one |
| 3 | Average of elements | 28 | Rotate right by one |
| 4 | Maximum element | 29 | Swap alternate elements |
| 5 | Minimum element | 30 | Copy one array into another manually |
| 6 | Count positive, negative, zero | 31 | Compare arrays for order and values |
| 7 | Count even and odd | 32 | Compare arrays ignoring order |
| 8 | Index of the maximum | 33 | Merge two arrays |
| 9 | Index of the minimum | 34 | Common elements between two arrays |
| 10 | Elements greater than `k` | 35 | Elements in one but not the other |
| 11 | Check whether a value exists | 36 | Count common elements |
| 12 | Count occurrences of a value | 37 | Element-wise sum |
| 13 | First occurrence | 38 | Element-wise product |
| 14 | Last occurrence | 39 | Build a frequency array |
| 15 | Check whether all values are unique | 40 | Print values that repeat |
| 16 | Sum of even values | 41 | Check ascending order |
| 17 | Sum of odd values | 42 | Check descending order |
| 18 | Count primes | 43 | Second largest |
| 19 | Count multiples of 3 and 5 | 44 | Second smallest |
| 20 | Count perfect squares | 45 | Largest minus smallest |
| 21 | Squares of all values | 46 | Sum excluding min and max |
| 22 | Filter even values | 47 | Count pairs summing to `k` |
| 23 | Replace negatives with zero | 48 | Count values above the average |
| 24 | Map even to 1 and odd to 0 | 49 | Frequency of each distinct value |
| 25 | Swap first and last | 50 | Values occurring exactly once |

## Phase 3: String operations

| Category | Operations |
| --- | --- |
| Basic | index access, length, traverse, compare |
| Insert | append, insert at index, prepend |
| Delete | remove at index, remove substring, remove all occurrences |
| Search | find character, find substring, count character or substring |
| Replace | replace at index, replace all, replace first |
| Reverse | full string, words, each word |
| Case / trim | upper, lower, trim, remove spaces |
| Split / join | split by delimiter, join, split into characters |
| Slice | substring `i..j`, prefix, suffix |
| Validate | palindrome, anagram, startsWith, endsWith, contains |

```js tab="Reverse words" group="string-ops" groupTitle="String operations with explicit indexes"
function reverseWords(sentence) {
  return sentence
    .trim()
    .split(/\s+/)
    .reverse()
    .join(" ");
}
```

```js tab="Compress runs" group="string-ops"
function compress(text) {
  let output = "";
  let index = 0;

  while (index < text.length) {
    const char = text[index];
    let count = 0;
    while (index < text.length && text[index] === char) {
      index++;
      count++;
    }
    output += count > 1 ? `${char}${count}` : char;
  }

  return output;
}
```

```js tab="Two-pointer palindrome" group="string-ops"
function isPalindrome(text) {
  const clean = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  let left = 0;
  let right = clean.length - 1;

  while (left < right) {
    if (clean[left] !== clean[right]) return false;
    left++;
    right--;
  }
  return true;
}
```

## Phase 4: 50 string foundation drills

| # | Drill | # | Drill |
| --- | --- | --- | --- |
| 1 | Print the length | 26 | Print the middle character(s) |
| 2 | First and last character | 27 | Second half in reverse |
| 3 | Uppercase | 28 | Remove first and last character |
| 4 | Lowercase | 29 | Reverse characters, keep digits in place |
| 5 | Count non-space characters | 30 | Reverse but skip spaces |
| 6 | Count words | 31 | Remove vowels |
| 7 | Concatenate two strings | 32 | Remove spaces |
| 8 | Lexicographic compare | 33 | Replace vowels with `*` |
| 9 | Print ASCII values | 34 | Replace spaces with `_` |
| 10 | Check empty | 35 | Remove digits |
| 11 | Count vowels and consonants | 36 | Remove duplicate characters |
| 12 | Count digits, letters, special | 37 | Keep first occurrence only |
| 13 | Count upper and lower | 38 | Remove consecutive duplicates |
| 14 | Character frequency without a map | 39 | Swap case |
| 15 | Count spaces | 40 | Shift each character by one |
| 16 | Count a character | 41 | Print each word on a new line |
| 17 | Count letters before and after `m` | 42 | Count even-length words |
| 18 | Count substrings with equal ends | 43 | Longest word |
| 19 | Words starting with a vowel | 44 | Shortest word |
| 20 | Words ending with `s` | 45 | Swap first and last words |
| 21 | Reverse without `reverse` | 46 | Words with equal first and last letter |
| 22 | Reverse each word | 47 | Count words containing `a` |
| 23 | Reverse word order | 48 | Capitalize each word |
| 24 | Check palindrome | 49 | Title case |
| 25 | Check reverse pairs | 50 | Normalize extra spaces |

## Phase 5: 72 array pattern problems

| Group | Count | Representative problems |
| --- | --- | --- |
| Two pointer — opposite ends | 8 | Two Sum II, 3Sum, 4Sum |
| Two pointer — same direction | 6 | Remove Duplicates, Remove Element, Move Zeroes |
| Partition / Dutch flag | 4 | Sort Colors, Partition by Odd/Even, Partition Around a Pivot |
| Sliding window — fixed | 5 | Maximum Average Subarray I, Find All Anagrams, Permutation in String |
| Sliding window — variable | 8 | Minimum Size Subarray Sum, Longest Substring Without Repeats, Fruits Into Baskets |
| Monotonic window | 4 | Sliding Window Maximum, Absolute Diff ≤ Limit, Jump Game VI |
| Prefix sum | 7 | Range Sum Query, Find Pivot Index, Subarray Sum Equals K |
| Prefix XOR | 4 | XOR Queries of a Subarray, Equal XOR Triplets, Single Number |
| 2D prefix sum | 4 | Range Sum Query 2D, Matrix Block Sum, Submatrices Sum to Target |
| Kadane / subarray | 4 | Maximum Subarray, Maximum Circular Subarray, Maximum Absolute Sum |
| Max product subarray | 3 | Maximum Product Subarray, Maximum Product of Three, Product Except Self |
| Subarray XOR / sum | 4 | Subarray Sum Equals K, Subarray with Given XOR, Longest Subarray with 0 Sum |
| Binary search — index & answer | 11 | Binary Search, Search in Rotated Array, Koko Eating Bananas |

## Phase 6: 38 string pattern problems

| Group | Count | Representative problems |
| --- | --- | --- |
| Sliding window — longest | 5 | Longest Substring Without Repeats, At Most Two Distinct, At Most K Distinct |
| Sliding window — minimum | 3 | Minimum Window Substring, Minimum Window with Pattern, Smallest Range from K Lists |
| Anagram / permutation | 5 | Permutation in String, Find All Anagrams, Group Anagrams |
| Two pointers — palindrome | 5 | Valid Palindrome, Valid Palindrome II, Longest Palindromic Substring |
| Two pointers — reverse | 5 | Reverse String, Reverse String II, Reverse Words |
| String compression | 4 | String Compression, Count and Say, Run Length Encoding |
| Pattern matching — KMP | 4 | First Occurrence, Repeated Substring Pattern, Shortest Palindrome |
| Pattern matching — Rabin-Karp | 4 | Repeated DNA Sequences, Longest Duplicate Substring, Rabin-Karp Search |
| Pattern matching — Z-algorithm | 3 | Z Pattern Search, Minimum Characters for Palindrome, Pattern Occurrences |

## Complexity derivation

| Operation | Time | Space |
| --- | --- | --- |
| Index access | `O(1)` | `O(1)` |
| Linear scan | `O(n)` | `O(1)` |
| Insert or delete in the middle | `O(n)` | `O(1)` |
| Two pointers, opposite ends | `O(n)` | `O(1)` |
| Two pointers, same direction | `O(n)` | `O(1)` |
| Fixed sliding window | `O(n)` | `O(1)` |
| Variable sliding window | `O(n)` | `O(k)` |
| Prefix sum build | `O(n)` | `O(n)` |
| Binary search | `O(log n)` | `O(1)` |
| Sort + two pointers | `O(n log n)` | `O(1)` or `O(n)` |
| KMP | `O(n + m)` | `O(m)` |

## Production notes

- Prefer a read/write pointer over `splice` when you need to compact an array.
- Build strings with an array and `join` when the number of pieces is large; repeated `+=` can be quadratic in some engines.
- Use `Map` for arbitrary keys and a fixed array for a small known alphabet.
- Bound every window growth by the input length so an invalid input cannot loop forever.
- For prefix sums, store `n + 1` entries so the range `[left, right)` is a single subtraction.

## Bottlenecks

- `splice`, `shift`, and `unshift` inside loops.
- Rebuilding a substring on every window step.
- Sorting inside a loop instead of once.
- Using `includes` on an array in an inner loop.
- Forgetting that strings are immutable and copying on every character update.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Two pointers | `O(1)` space | Requires sorted or structured input |
| Hash map | `O(n)` time | `O(n)` space |
| Prefix sum | `O(1)` range queries | `O(n)` build and memory |
| Sliding window | Linear time | Only for contiguous ranges |
| Binary search | `O(log n)` | Requires sorted or monotonic input |
| KMP | Linear pattern matching | `O(m)` prefix table |

## Common mistakes

- Moving the wrong pointer in an opposite-end problem.
- Shrinking a window without updating the frequency state.
- Using a sliding window with negative numbers and a sum condition.
- Reusing a prefix sum without the `n + 1` offset.
- Forgetting to reset the character map between anagram checks.
- Treating a Unicode code unit as a full character.

## Signals to verify

- You can name the pattern family before writing the loop.
- You can state the invariant for the window or pointer.
- You can prove the range-sum formula with a small example.
- You can implement KMP or Z from the prefix/Z definition, not from memory.
- You can explain the difference between `O(1)` and `O(k)` auxiliary space.

## Key takeaways

- Operations first; patterns are compositions of operations.
- Two pointers need order; windows need contiguity; prefix sums need subtraction.
- Binary search is a predicate problem, not an array problem.
- String immutability changes the implementation, not the pattern.
- Practice one pattern group at a time from the index.

## Next

Revise the 20 core topics in [Quick revision guide](/topics/quick-revision-guide), then diagnose unseen problems in [Pattern identification](/topics/pattern-identification).
