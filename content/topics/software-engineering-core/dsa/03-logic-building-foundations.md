---
title: Logic-building foundations before DSA
summary: Six phases of deliberate practice in conditionals, loops, recursion, arrays, strings, and mixed reasoning, with representative drills, JavaScript worked examples, and the tracing habits that make pattern work possible.
difficulty: beginner
catalogTracks: [software-engineering-core]
tags: [dsa, logic-building, conditionals, loops, recursion, arrays, strings, dry-run]
objectives:
  - Translate a problem statement into clear conditions and loop bounds
  - Trace recursion and nested loops without running the code
  - Use arrays and strings as data, not as syntax you are still learning
  - Build the index and boundary habits that prevent off-by-one bugs
---

## Why this matters in production

Most “DSA is hard” failures are not algorithm failures. They are translation failures. A candidate understands the problem, knows a hash map is the answer, and then loses ten minutes to an off-by-one boundary or a loop that never terminates. In production the same bug appears as a pagination loop that skips the last page, a retry counter that never fires, or a parser that drops the final token.

Logic building is the part of DSA that makes the rest possible: deciding when a condition is true, what a loop invariant means, how a recursive call shrinks the input, and where an index stops. This lesson gives six phases, each with the drills and the tracing habit that phase is meant to install.

## The six phases

| Phase | Focus | Target | What “done” looks like |
| --- | --- | --- | --- |
| 1 | Conditional thinking | 50 problems | Nested conditions read cleanly and never overlap |
| 2 | Looping and patterns | 40–50 problems + 25 patterns | You can write any nested loop from row/column bounds |
| 3 | Recursion | 40 problems | You can trace the call stack and name the base case |
| 4 | Basic arrays | 50 problems | Traversal, search, frequency, and aggregation are automatic |
| 5 | Strings | 50 problems | Indexing, ASCII logic, and word parsing are automatic |
| 6 | Mixed challenges | 50 problems | You combine loops, arrays, strings, and recursion without stalling |

```mermaid title="The foundation ladder"
flowchart LR
  C[Conditionals] --> L[Loops and patterns]
  L --> R[Recursion]
  R --> A[Arrays]
  A --> S[Strings]
  S --> M[Mixed challenges]
  M --> D[Data structures and patterns]
```

> [!INFO]
> Dry-run every drill on paper for the first two weeks. Write the variable values at each iteration. The goal is not to finish the list; it is to make tracing automatic.

## Phase 1: Conditional thinking

A condition is a decision boundary. The two failure modes are an overlap (two branches both match) and a gap (no branch matches). Write the boundary cases first: negative, zero, one, the maximum, and the value exactly on the threshold.

Representative drills: classify a number as positive, negative, or zero; check even/odd; find the largest of three values; check a leap year; grade a score with non-overlapping bands; validate a triangle from three sides; check a character for vowel/consonant/digit; compute a simple tax bracket; decide a shipping tier from order value; reject an invalid age range.

```js tab="Nested conditions" group="cond" groupTitle="Branching without gaps or overlaps"
function classifyScore(score) {
  if (!Number.isFinite(score) || score < 0 || score > 100) return "invalid";
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}
```

```js tab="Boundary-first version" group="cond"
function classifyScore(score) {
  const invalid = !Number.isFinite(score) || score < 0 || score > 100;
  if (invalid) return "invalid";

  // Each threshold is checked once, highest first, so no bands overlap.
  const bands = [
    [90, "A"],
    [80, "B"],
    [70, "C"],
    [60, "D"],
    [0, "F"],
  ];

  for (const [minimum, grade] of bands) {
    if (score >= minimum) return grade;
  }

  return "invalid";
}
```

## Phase 2: Looping and patterns

A loop is a contract: an initial state, a continuation condition, a body, and a guaranteed change that moves the loop toward termination. Nested loops add a second contract for the row and column bounds. If you can state both, you can write the loop.

Representative drills: print numbers 1–n; sum 1–n; print even numbers; count digits; reverse a number; check a palindrome number; check prime by trial division; print a multiplication table; find GCD by Euclid; print the first n Fibonacci numbers; count set bits.

```js tab="Brute force" group="loop-basics" groupTitle="Prime check: trial division, then the square root"
function isPrimeBrute(n) {
  if (n < 2) return false;
  for (let divisor = 2; divisor < n; divisor++) {
    if (n % divisor === 0) return false;
  }
  return true;
}
```

```js tab="Optimized" group="loop-basics"
function isPrime(n) {
  if (n < 2) return false;
  if (n === 2) return true;
  if (n % 2 === 0) return false;

  // If n has a factor above sqrt(n), it has a matching factor below it.
  for (let divisor = 3; divisor * divisor <= n; divisor += 2) {
    if (n % divisor === 0) return false;
  }
  return true;
}
```

> [!WARNING]
> A loop that changes its state only inside a branch can run forever. Put the state change where every iteration reaches it, or prove why the branch is guaranteed to be taken.

## Phase 3: Recursion

Recursion has three parts: a base case, a smaller subproblem, and a combine step. If the subproblem is not strictly smaller, the call stack grows until it overflows. If the base case is unreachable, the same thing happens. State both before writing the function.

Representative drills: factorial; sum of n numbers; Fibonacci; power; GCD; reverse a string; count digits; sum of digits; binary search; tree traversal; subsets.

```js tab="Naive recursion" group="rec" groupTitle="Fibonacci: the call tree, then memoization"
function fibNaive(n) {
  if (n <= 1) return n;
  return fibNaive(n - 1) + fibNaive(n - 2);
}
```

```js tab="Memoized" group="rec"
function fib(n, memo = new Map()) {
  if (n <= 1) return n;
  if (memo.has(n)) return memo.get(n);

  const value = fib(n - 1, memo) + fib(n - 2, memo);
  memo.set(n, value);
  return value;
}
```

The naive version recomputes the same subtree many times. The memoized version solves each state once. That is the same “remove redundant work” loop you will use for dynamic programming.

## Phase 4: Basic arrays

Arrays reward index discipline. Know the difference between a value and an index, the length and the last index, a copy and a reference, and an in-place mutation and a new array. The four core operations are traversal, search, aggregation, and frequency counting.

Representative drills: sum, average, min, max; count positive/negative/zero; find the second largest; reverse in place; rotate by one; remove duplicates; merge two arrays; find common elements; build a frequency map; find the first duplicate.

```js tab="Loop aggregation" group="array" groupTitle="Three array habits: aggregate, frequency, and prefix"
function summarize(values) {
  let sum = 0;
  let minimum = Infinity;
  let maximum = -Infinity;

  for (const value of values) {
    sum += value;
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }

  return { sum, minimum, maximum, average: values.length ? sum / values.length : 0 };
}
```

```js tab="Frequency map" group="array"
function frequency(values) {
  const counts = new Map();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}
```

```js tab="Prefix sums" group="array"
function prefixSums(values) {
  const prefix = new Array(values.length + 1).fill(0);
  for (let index = 0; index < values.length; index++) {
    prefix[index + 1] = prefix[index] + values[index];
  }
  // Sum of values[left..right) is prefix[right] - prefix[left].
  return prefix;
}
```

## Phase 5: Strings

Strings are arrays of characters with different mutation rules. In JavaScript they are immutable: `text[index]` reads a character, but changing it requires building a new string or an array of characters. Master indexing, ASCII/code-point logic, case handling, splitting, joining, and two-pointer comparison.

Representative drills: count vowels/consonants; count words; reverse a string; check a palindrome; check an anagram; remove duplicates; compress runs; find the first non-repeating character; capitalize each word; parse an integer.

```js tab="Two pointers" group="string" groupTitle="Palindrome and anagram: the two string reflexes"
function isPalindrome(text) {
  let left = 0;
  let right = text.length - 1;

  while (left < right) {
    if (text[left] !== text[right]) return false;
    left++;
    right--;
  }
  return true;
}
```

```js tab="Frequency count" group="string"
function isAnagram(first, second) {
  if (first.length !== second.length) return false;

  const counts = new Map();
  for (const char of first) counts.set(char, (counts.get(char) ?? 0) + 1);
  for (const char of second) {
    const remaining = counts.get(char) ?? 0;
    if (remaining === 0) return false;
    counts.set(char, remaining - 1);
  }
  return true;
}
```

## Phase 6: Mixed challenges

Mixed problems combine the previous five phases. The point is to practice decomposition: read the problem, name the subproblems, solve each with a known primitive, then compose them. If you cannot name the subproblems, you are not ready to code.

Representative drills: two-sum; most frequent word; run-length encoding; group anagrams; valid parentheses; merge intervals; rotate a matrix; spiral traversal; LRU-style cache with a map and list; a tiny tokenizer.

```js tab="Brute force" group="mixed" groupTitle="Two sum: pair scan, then a seen-map"
function twoSumBrute(nums, target) {
  for (let i = 0; i < nums.length; i++) {
    for (let j = i + 1; j < nums.length; j++) {
      if (nums[i] + nums[j] === target) return [i, j];
    }
  }
  return [];
}
```

```js tab="Optimized" group="mixed"
function twoSum(nums, target) {
  const seen = new Map();

  for (let index = 0; index < nums.length; index++) {
    const complement = target - nums[index];
    if (seen.has(complement)) return [seen.get(complement), index];
    seen.set(nums[index], index);
  }

  return [];
}
```

## Complexity derivation

Logic drills are where complexity becomes intuitive. Count how many times the innermost statement runs.

| Shape | Statement count | Result |
| --- | --- | --- |
| Single loop over `n` | `n` | `O(n)` |
| Nested loop, both over `n` | `n × n` | `O(n²)` |
| Loop with `i *= 2` | `log₂ n` iterations | `O(log n)` |
| Recursive call that removes one item | `n` frames | `O(n)` time and stack |
| Two recursive calls that halve | `2^log n = n` leaves | `O(n)` |
| Naive Fibonacci | `2^n` leaves | `O(2^n)` |

## Production notes

- Prefer readable loops and named variables over compressed one-liners; the next engineer is the interviewer.
- Validate boundaries at the edge of the system (user input, API payloads), not in the middle of a tight loop.
- Use `for...of` for values and indexed loops only when the index matters.
- Do not mutate an input unless the function contract says it is allowed.
- Treat recursion depth as a resource; a 100,000-item chain will overflow the default stack.

## Bottlenecks

- Off-by-one errors in loop bounds and slice ranges.
- Unreachable base cases and recursive calls that do not shrink.
- Rebuilding strings or arrays inside a loop, turning linear code quadratic.
- Using `Array.prototype.shift()` or `splice(0, 1)` in a queue loop.
- Confusing a value with its index when building maps.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Indexed loop | Full control over bounds | More off-by-one risk |
| `for...of` loop | Readable and safe | No index unless tracked separately |
| Recursion | Natural for trees and divide-and-conquer | Stack depth and repeated states |
| Iteration | Bounded memory | More manual state |
| In-place mutation | Constant extra space | Caller-visible side effects |

## Common mistakes

- Writing a condition that leaves a gap at the boundary.
- Changing a loop variable inside the body in a way that skips the exit condition.
- Forgetting to return the recursive result.
- Using `===` on arrays or objects to compare contents.
- Mutating an array while iterating over it.
- Assuming a string index assignment mutates the string.

## Signals to verify

- You can dry-run a nested loop and write the variable table.
- You can state a recursion’s base case and shrinking step in one sentence.
- You can implement array traversal, frequency counting, and prefix sums without looking them up.
- You can explain the difference between a copy, a reference, and an in-place mutation.
- You can decompose a mixed problem into named subproblems before coding.

## Key takeaways

- Logic building is boundary discipline, not syntax recall.
- Every loop needs a termination argument; every recursion needs a base case and a smaller input.
- Arrays and strings are the substrate for every pattern that follows.
- Mixed problems are composition, not new syntax.
- Dry-run on paper until tracing is automatic.

## Next

Practice nested-loop control in [Star and number patterns](/topics/star-and-number-patterns), then learn to derive cost in [Time-complexity cheat sheet](/topics/time-complexity-cheatsheet).
