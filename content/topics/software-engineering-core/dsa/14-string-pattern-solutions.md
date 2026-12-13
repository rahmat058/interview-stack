---
title: String pattern solutions — 38 interview problems
summary: "The 38-problem string pattern bank solved in JavaScript, grouped by sliding windows, anagrams, palindromes, word reversal, compression, KMP, Rabin-Karp, and the Z-algorithm."
difficulty: advanced
catalogTracks: [software-engineering-core]
tags: [dsa, strings, patterns, sliding-window, palindrome, kmp, rabin-karp, z-algorithm, interview]
objectives:
  - Choose between a window, two pointers, KMP, Rabin-Karp, and Z-algorithm for a string prompt
  - Implement each solution with the invariant stated
  - Compare the complexity of built-in scans against linear-time pattern matching
---

## How to use this lesson

The first move on a string prompt is to decide what is being counted: a window property, a palindrome boundary, a repeated prefix, or an exact pattern occurrence. Each group below names that decision before the code.

String indexing is UTF-16 code units unless a solution explicitly spreads into code points. For interview inputs (ASCII letters and digits) the two views coincide.

## Pattern map

```mermaid title="Choosing a string pattern"
flowchart TD
  Q[String prompt] --> W{Contiguous window?}
  W -->|Longest or shortest| SW[Sliding window]
  W -->|Anagram or permutation| CN[Frequency counts]
  Q --> P{Palindrome?}
  P -->|Yes| TP[Two pointers or expand around center]
  Q --> R{Exact pattern occurrence?}
  R -->|Yes| PM[KMP, Rabin-Karp, or Z-algorithm]
  Q --> C{Compression or encoding?}
  C -->|Yes| RUN[Run-length or length-prefixed encoding]
```

> [!INFO]
> KMP, Rabin-Karp, and Z-algorithm all answer "where does the pattern occur" in linear or near-linear time. KMP is deterministic; Rabin-Karp is simpler but needs a collision check; Z is the easiest to reason about when you already build a combined string.

> [!WARNING]
> `String.prototype.indexOf` and `includes` can degrade to O(n · m) on adversarial input. If the interviewer asks for a guaranteed linear bound, write KMP instead of relying on the engine.

## 1. Sliding window — longest substring

### 1. Longest Substring Without Repeating Characters

Jump `left` past the previous occurrence of the entering character when that occurrence is still inside the window.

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

### 2. Longest Substring with At Most Two Distinct Characters

This is the at-most-k window with `k = 2`. Shrink until the frequency map has at most two keys.

```js
function lengthOfLongestSubstringTwoDistinct(value) {
  const counts = new Map();
  let left = 0;
  let best = 0;

  for (let right = 0; right < value.length; right++) {
    const character = value[right];
    counts.set(character, (counts.get(character) ?? 0) + 1);

    while (counts.size > 2) {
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

**Time:** O(n). **Space:** O(1).

### 3. Longest Substring with At Most K Distinct Characters

The same window, parameterized by `k`. A `k` of zero has no valid non-empty window.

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

### 4. Longest Repeating Character Replacement

A window is valid when `windowLength - maxFrequency <= k`. The maximum frequency may stay stale without breaking correctness.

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

### 5. Max Consecutive Ones III

Flip at most `k` zeroes. The window is valid while it contains at most `k` zeroes.

```js
function longestOnes(nums, k) {
  let left = 0;
  let zeroes = 0;
  let best = 0;

  for (let right = 0; right < nums.length; right++) {
    if (nums[right] === 0) zeroes++;

    while (zeroes > k) {
      if (nums[left] === 0) zeroes--;
      left++;
    }

    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

**Time:** O(n). **Space:** O(1).

## 2. Sliding window — minimum window

### 6. Minimum Window Substring

Expand until every required character count is satisfied, then shrink while the window remains valid.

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

**Time:** O(n + m). **Space:** O(m).

### 7. Minimum Window with All Characters of a Pattern

The same window with fixed 128-slot arrays. It assumes ASCII input and counts duplicate pattern characters correctly.

```js
function minWindowAllCharacters(source, pattern) {
  if (pattern.length === 0 || source.length < pattern.length) return "";

  const need = new Array(128).fill(0);
  for (const character of pattern) need[character.charCodeAt(0)]++;

  let required = 0;
  for (const count of need) if (count > 0) required++;

  const window = new Array(128).fill(0);
  let formed = 0;
  let left = 0;
  let bestStart = 0;
  let bestLength = Infinity;

  for (let right = 0; right < source.length; right++) {
    const code = source.charCodeAt(right);
    window[code]++;

    if (need[code] > 0 && window[code] === need[code]) formed++;

    while (formed === required) {
      if (right - left + 1 < bestLength) {
        bestLength = right - left + 1;
        bestStart = left;
      }

      const leftCode = source.charCodeAt(left);
      window[leftCode]--;
      if (need[leftCode] > 0 && window[leftCode] < need[leftCode]) formed--;
      left++;
    }
  }

  return bestLength === Infinity
    ? ""
    : source.slice(bestStart, bestStart + bestLength);
}
```

**Time:** O(n + m). **Space:** O(1), because 128 slots are constant.

### 8. Smallest Range Covering Elements from K Lists

Keep one pointer per sorted list in a min-heap. The current range is `[heap minimum, seen maximum]`. Advance the list that supplied the minimum.

```js
class MinHeap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  peek() {
    return this.items[0];
  }

  push(item) {
    const items = this.items;
    items.push(item);
    let index = items.length - 1;

    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (items[parent].value <= items[index].value) break;
      [items[parent], items[index]] = [items[index], items[parent]];
      index = parent;
    }
  }

  pop() {
    const items = this.items;
    if (items.length === 0) return undefined;

    const top = items[0];
    const last = items.pop();

    if (items.length > 0) {
      items[0] = last;
      let index = 0;

      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;

        if (left < items.length && items[left].value < items[smallest].value) {
          smallest = left;
        }
        if (right < items.length && items[right].value < items[smallest].value) {
          smallest = right;
        }
        if (smallest === index) break;

        [items[index], items[smallest]] = [items[smallest], items[index]];
        index = smallest;
      }
    }

    return top;
  }
}

function smallestRange(lists) {
  const heap = new MinHeap();
  let currentMax = -Infinity;

  for (let row = 0; row < lists.length; row++) {
    if (lists[row].length === 0) return [];
    const value = lists[row][0];
    heap.push({ value, row, column: 0 });
    currentMax = Math.max(currentMax, value);
  }

  let bestLeft = heap.peek().value;
  let bestRight = currentMax;

  while (heap.size === lists.length) {
    const { value, row, column } = heap.pop();

    if (currentMax - value < bestRight - bestLeft) {
      bestLeft = value;
      bestRight = currentMax;
    }

    if (column + 1 < lists[row].length) {
      const next = lists[row][column + 1];
      heap.push({ value: next, row, column: column + 1 });
      currentMax = Math.max(currentMax, next);
    } else {
      break;
    }
  }

  return [bestLeft, bestRight];
}
```

**Time:** O(N log k), where N is the total number of values and k is the number of lists. **Space:** O(k).

## 3. Anagram and permutation

### 9. Permutation in String

Slide a window the length of `pattern` and compare 26-slot counts.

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

### 10. Find All Anagrams in a String

The same fixed window, collecting every start index whose counts match.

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

### 11. Group Anagrams

The sorted word is a canonical key: anagrams sort to the same string.

```js
function groupAnagrams(words) {
  const groups = new Map();

  for (const word of words) {
    const key = [...word].sort().join("");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(word);
  }

  return [...groups.values()];
}
```

**Time:** O(n · k log k), where k is the longest word. **Space:** O(n · k).

### 12. Valid Anagram

Increment counts for the first string and decrement for the second. Every count must end at zero.

```js
function isAnagram(first, second) {
  if (first.length !== second.length) return false;

  const counts = new Map();
  for (const character of first) {
    counts.set(character, (counts.get(character) ?? 0) + 1);
  }

  for (const character of second) {
    const remaining = counts.get(character) ?? 0;
    if (remaining === 0) return false;
    if (remaining === 1) counts.delete(character);
    else counts.set(character, remaining - 1);
  }

  return true;
}
```

**Time:** O(n). **Space:** O(k), where k is the distinct character count.

### 13. Check if Two Strings Are K-Anagrams

After counting the differences, the number of characters that must change is the sum of positive differences.

```js
function isKAnagram(first, second, k) {
  if (first.length !== second.length) return false;

  const counts = new Map();
  for (const character of first) {
    counts.set(character, (counts.get(character) ?? 0) + 1);
  }
  for (const character of second) {
    counts.set(character, (counts.get(character) ?? 0) - 1);
  }

  let changes = 0;
  for (const count of counts.values()) {
    if (count > 0) changes += count;
  }

  return changes <= k;
}
```

**Time:** O(n). **Space:** O(k).

## 4. Two pointers — palindrome check

### 14. Valid Palindrome

Skip non-alphanumeric characters, then compare case-insensitively from both ends.

```js
function isPalindrome(value) {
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

### 15. Valid Palindrome II

On the first mismatch, try skipping the left character or the right character. At most one skip is allowed.

```js
function validPalindromeAfterOneDeletion(value) {
  const isPalindromeRange = (left, right) => {
    while (left < right) {
      if (value[left] !== value[right]) return false;
      left++;
      right--;
    }
    return true;
  };

  let left = 0;
  let right = value.length - 1;

  while (left < right) {
    if (value[left] !== value[right]) {
      return (
        isPalindromeRange(left + 1, right) ||
        isPalindromeRange(left, right - 1)
      );
    }
    left++;
    right--;
  }

  return true;
}
```

**Time:** O(n). **Space:** O(1).

### 16. Longest Palindromic Substring

Expand around every center: each character for odd palindromes and each gap for even palindromes.

```js
function longestPalindrome(value) {
  if (value.length < 2) return value;

  let bestStart = 0;
  let bestLength = 1;

  const expand = (left, right) => {
    while (
      left >= 0 &&
      right < value.length &&
      value[left] === value[right]
    ) {
      left--;
      right++;
    }

    const length = right - left - 1;
    if (length > bestLength) {
      bestLength = length;
      bestStart = left + 1;
    }
  };

  for (let center = 0; center < value.length; center++) {
    expand(center, center);
    expand(center, center + 1);
  }

  return value.slice(bestStart, bestStart + bestLength);
}
```

**Time:** O(n²). **Space:** O(1).

### 17. Palindromic Substrings

Every successful expansion around a center is one more palindromic substring.

```js
function countPalindromicSubstrings(value) {
  let count = 0;

  const expand = (left, right) => {
    while (
      left >= 0 &&
      right < value.length &&
      value[left] === value[right]
    ) {
      count++;
      left--;
      right++;
    }
  };

  for (let center = 0; center < value.length; center++) {
    expand(center, center);
    expand(center, center + 1);
  }

  return count;
}
```

**Time:** O(n²). **Space:** O(1).

### 18. Shortest Palindrome (KMP)

The longest palindromic prefix is the longest prefix of `s` that is also a suffix of `reverse(s)`. The KMP prefix table on `s + "#" + reverse(s)` gives its length.

```js
function buildPrefixTable(pattern) {
  const prefix = new Array(pattern.length).fill(0);

  for (let index = 1; index < pattern.length; index++) {
    let matched = prefix[index - 1];
    while (matched > 0 && pattern[index] !== pattern[matched]) {
      matched = prefix[matched - 1];
    }
    if (pattern[index] === pattern[matched]) matched++;
    prefix[index] = matched;
  }

  return prefix;
}

function shortestPalindrome(value) {
  if (value.length < 2) return value;

  const reversed = [...value].reverse().join("");
  const prefix = buildPrefixTable(value + "#" + reversed);
  const longestPalindromicPrefix = prefix[prefix.length - 1];

  return (
    reversed.slice(0, value.length - longestPalindromicPrefix) + value
  );
}
```

**Time:** O(n). **Space:** O(n).

## 5. Two pointers — reverse words and characters

### 19. Reverse String

Swap the ends and walk inward.

```js
function reverseString(value) {
  const characters = [...value];
  let left = 0;
  let right = characters.length - 1;

  while (left < right) {
    [characters[left], characters[right]] = [characters[right], characters[left]];
    left++;
    right--;
  }

  return characters.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 20. Reverse String II

For every block of `2k`, reverse the first `k` characters and leave the rest unchanged. A short final block reverses whatever it has.

```js
function reverseStr(value, k) {
  const characters = [...value];

  for (let start = 0; start < characters.length; start += 2 * k) {
    let left = start;
    let right = Math.min(start + k - 1, characters.length - 1);

    while (left < right) {
      [characters[left], characters[right]] = [characters[right], characters[left]];
      left++;
      right--;
    }
  }

  return characters.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 21. Reverse Words in a String

Split on whitespace, drop empty pieces, reverse the word order, and join with single spaces.

```js
function reverseWords(value) {
  return value.trim().split(/\s+/).filter(Boolean).reverse().join(" ");
}
```

**Time:** O(n). **Space:** O(n).

### 22. Reverse Words in a String III

Preserve the word order and reverse the characters inside each word.

```js
function reverseWordsIII(value) {
  return value
    .split(" ")
    .map((word) => [...word].reverse().join(""))
    .join(" ");
}
```

**Time:** O(n). **Space:** O(n).

### 23. Rotate String

`goal` is a rotation of `source` exactly when it appears inside `source + source` at the same length.

```js
function rotateString(source, goal) {
  return source.length === goal.length && (source + source).includes(goal);
}
```

**Time:** O(n) average with the engine's substring search, O(n²) worst case. **Space:** O(n) for the doubled string. Replace `includes` with KMP when a guaranteed linear bound is required.

## 6. String compression

### 24. String Compression

Write each character followed by its run length, but omit a length of one. The write pointer compacts the input in place.

```js
function compress(characters) {
  let write = 0;
  let read = 0;

  while (read < characters.length) {
    const current = characters[read];
    let runLength = 0;

    while (read < characters.length && characters[read] === current) {
      read++;
      runLength++;
    }

    characters[write] = current;
    write++;

    if (runLength > 1) {
      for (const digit of String(runLength)) {
        characters[write] = digit;
        write++;
      }
    }
  }

  return write;
}
```

**Time:** O(n). **Space:** O(1). Slice `characters.slice(0, write)` when the prompt wants the compressed string.

### 25. Count and Say

Read the previous term as runs of equal digits and write `count + digit` for each run.

```js
function countAndSay(n) {
  let current = "1";

  for (let step = 1; step < n; step++) {
    let next = "";
    let index = 0;

    while (index < current.length) {
      let end = index;
      while (end < current.length && current[end] === current[index]) end++;
      next += String(end - index) + current[index];
      index = end;
    }

    current = next;
  }

  return current;
}
```

**Time:** O(n · L), where L is the length of the current term. **Space:** O(L).

### 26. Run Length Encoding

Encode consecutive runs as `count + character`, and decode by reading the digits before each character.

```js
function runLengthEncode(value) {
  const parts = [];
  let index = 0;

  while (index < value.length) {
    let end = index;
    while (end < value.length && value[end] === value[index]) end++;
    parts.push(String(end - index) + value[index]);
    index = end;
  }

  return parts.join("");
}

function runLengthDecode(value) {
  const parts = [];
  let index = 0;

  while (index < value.length) {
    let count = 0;
    while (
      index < value.length &&
      value[index] >= "0" &&
      value[index] <= "9"
    ) {
      count = count * 10 + Number(value[index]);
      index++;
    }

    if (index < value.length) {
      parts.push(value[index].repeat(count));
      index++;
    }
  }

  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 27. Encode and Decode Strings

Prefix every string with its length and a delimiter. The decoder reads the length first, so it never confuses content with a delimiter.

```js
function encodeStrings(values) {
  return values.map((value) => `${value.length}#${value}`).join("");
}

function decodeStrings(encoded) {
  const result = [];
  let index = 0;

  while (index < encoded.length) {
    let delimiter = index;
    while (encoded[delimiter] !== "#") delimiter++;

    const length = Number(encoded.slice(index, delimiter));
    const start = delimiter + 1;
    result.push(encoded.slice(start, start + length));
    index = start + length;
  }

  return result;
}
```

**Time:** O(N), where N is the total encoded length. **Space:** O(N).

## 7. Pattern matching — KMP

### 28. Find the Index of the First Occurrence in a String

Build the prefix table, then scan the text once. On a mismatch, fall back to the longest proper prefix that is also a suffix.

```js
function buildPrefixTable(pattern) {
  const prefix = new Array(pattern.length).fill(0);

  for (let index = 1; index < pattern.length; index++) {
    let matched = prefix[index - 1];
    while (matched > 0 && pattern[index] !== pattern[matched]) {
      matched = prefix[matched - 1];
    }
    if (pattern[index] === pattern[matched]) matched++;
    prefix[index] = matched;
  }

  return prefix;
}

function findFirstOccurrence(text, pattern) {
  if (pattern.length === 0) return 0;

  const prefix = buildPrefixTable(pattern);
  let matched = 0;

  for (let index = 0; index < text.length; index++) {
    while (matched > 0 && text[index] !== pattern[matched]) {
      matched = prefix[matched - 1];
    }

    if (text[index] === pattern[matched]) matched++;

    if (matched === pattern.length) {
      return index - pattern.length + 1;
    }
  }

  return -1;
}
```

**Time:** O(n + m). **Space:** O(m).

### 29. Repeated Substring Pattern

A string is a repetition of a shorter block exactly when `n - longestBorder` divides `n`.

```js
function repeatedSubstringPattern(value) {
  if (value.length < 2) return false;

  const prefix = buildPrefixTable(value);
  const longestBorder = prefix[prefix.length - 1];
  const blockLength = value.length - longestBorder;

  return longestBorder > 0 && value.length % blockLength === 0;
}
```

**Time:** O(n). **Space:** O(n).

### 30. Shortest Palindrome (count of characters to add)

The number of characters to prepend is the length minus the longest palindromic prefix.

```js
function minCharactersForPalindrome(value) {
  if (value.length < 2) return 0;

  const reversed = [...value].reverse().join("");
  const prefix = buildPrefixTable(value + "#" + reversed);
  const longestPalindromicPrefix = prefix[prefix.length - 1];

  return value.length - longestPalindromicPrefix;
}
```

**Time:** O(n). **Space:** O(n).

### 31. String Matching in an Array

A word is a match when it is a substring of a different word. The double loop is acceptable for the usual small input; replace the inner scan with KMP for a guaranteed bound.

```js
function stringMatching(words) {
  const result = [];

  for (const word of words) {
    const isSubstring = words.some(
      (other) => other !== word && other.includes(word)
    );
    if (isSubstring) result.push(word);
  }

  return result;
}
```

**Time:** O(n² · L) worst case. **Space:** O(1) auxiliary, excluding the output.

## 8. Pattern matching — Rabin-Karp

### 32. Repeated DNA Sequences

Encode each 10-letter sequence as a base-4 number. Four letters give a perfect hash for 10 characters, so no collision check is needed.

```js
function findRepeatedDnaSequences(value) {
  if (value.length < 10) return [];

  const code = { A: 0, C: 1, G: 2, T: 3 };
  const seen = new Set();
  const repeated = new Set();
  const highestPower = 4 ** 9;

  let hash = 0;
  for (let index = 0; index < 10; index++) {
    hash = hash * 4 + code[value[index]];
  }
  seen.add(hash);

  for (let index = 10; index < value.length; index++) {
    hash =
      (hash - code[value[index - 10]] * highestPower) * 4 +
      code[value[index]];

    const start = index - 9;
    if (seen.has(hash)) {
      repeated.add(value.slice(start, index + 1));
    } else {
      seen.add(hash);
    }
  }

  return [...repeated];
}
```

**Time:** O(n). **Space:** O(n).

### 33. Longest Duplicate Substring

Binary search the answer length. For each candidate length, a rolling double hash finds a repeated window; a direct comparison confirms the hit.

```js
function longestDupSubstring(value) {
  const length = value.length;
  const base = 26;
  const mod1 = 1000000007;
  const mod2 = 1000000009;
  const code = (character) => character.charCodeAt(0) - 97;

  const duplicateStart = (windowLength) => {
    if (windowLength === 0) return 0;

    let power1 = 1;
    let power2 = 1;
    for (let index = 0; index < windowLength; index++) {
      power1 = (power1 * base) % mod1;
      power2 = (power2 * base) % mod2;
    }

    let hash1 = 0;
    let hash2 = 0;
    for (let index = 0; index < windowLength; index++) {
      const character = code(value[index]);
      hash1 = (hash1 * base + character) % mod1;
      hash2 = (hash2 * base + character) % mod2;
    }

    const seen = new Map();
    seen.set(`${hash1},${hash2}`, [0]);

    for (let index = windowLength; index < length; index++) {
      hash1 =
        (hash1 * base - code(value[index - windowLength]) * power1 + code(value[index])) %
        mod1;
      if (hash1 < 0) hash1 += mod1;

      hash2 =
        (hash2 * base - code(value[index - windowLength]) * power2 + code(value[index])) %
        mod2;
      if (hash2 < 0) hash2 += mod2;

      const key = `${hash1},${hash2}`;
      const start = index - windowLength + 1;
      const starts = seen.get(key);

      if (starts) {
        for (const previous of starts) {
          if (
            value.slice(previous, previous + windowLength) ===
            value.slice(start, start + windowLength)
          ) {
            return start;
          }
        }
        starts.push(start);
      } else {
        seen.set(key, [start]);
      }
    }

    return -1;
  };

  let low = 1;
  let high = length - 1;
  let bestStart = -1;
  let bestLength = 0;

  while (low <= high) {
    const middle = low + Math.floor((high - low) / 2);
    const start = duplicateStart(middle);

    if (start !== -1) {
      bestStart = start;
      bestLength = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return bestStart === -1
    ? ""
    : value.slice(bestStart, bestStart + bestLength);
}
```

**Time:** O(n log n) average with double hashing. **Space:** O(n).

### 34. Rabin-Karp Pattern Search

Roll the window hash: remove the outgoing character's contribution, shift, and add the incoming character.

```js
function rabinKarp(text, pattern) {
  if (pattern.length === 0) return [0];
  if (pattern.length > text.length) return [];

  const base = 256;
  const mod = 1000000007;
  const patternLength = pattern.length;

  let highestPower = 1;
  for (let index = 0; index < patternLength - 1; index++) {
    highestPower = (highestPower * base) % mod;
  }

  let patternHash = 0;
  let windowHash = 0;
  for (let index = 0; index < patternLength; index++) {
    patternHash = (patternHash * base + pattern.charCodeAt(index)) % mod;
    windowHash = (windowHash * base + text.charCodeAt(index)) % mod;
  }

  const result = [];

  for (let index = 0; index <= text.length - patternLength; index++) {
    if (
      windowHash === patternHash &&
      text.slice(index, index + patternLength) === pattern
    ) {
      result.push(index);
    }

    if (index < text.length - patternLength) {
      windowHash =
        (windowHash - text.charCodeAt(index) * highestPower) * base +
        text.charCodeAt(index + patternLength);
      windowHash %= mod;
      if (windowHash < 0) windowHash += mod;
    }
  }

  return result;
}
```

**Time:** O(n + m) average, O(n · m) worst case when hash collisions force comparisons. **Space:** O(1) auxiliary.

### 35. Find All Good Strings (count)

Build a KMP automaton for `evil`, then run digit DP over the length with `(position, matched, tight)` states. Count up to `upper`, subtract count up to `lower`, and add back `lower` when it is itself good.

```js
function countGoodStrings(length, lower, upper, evil) {
  const mod = 1000000007;
  const patternLength = evil.length;

  const prefix = new Array(patternLength).fill(0);
  for (let index = 1; index < patternLength; index++) {
    let matched = prefix[index - 1];
    while (matched > 0 && evil[index] !== evil[matched]) {
      matched = prefix[matched - 1];
    }
    if (evil[index] === evil[matched]) matched++;
    prefix[index] = matched;
  }

  const transitions = Array.from({ length: patternLength }, () =>
    new Array(26).fill(0)
  );

  for (let state = 0; state < patternLength; state++) {
    for (let code = 0; code < 26; code++) {
      const character = String.fromCharCode(97 + code);
      let matched = state;

      while (matched > 0 && evil[matched] !== character) {
        matched = prefix[matched - 1];
      }
      if (matched < patternLength && evil[matched] === character) matched++;

      transitions[state][code] = matched;
    }
  }

  const countUpTo = (bound) => {
    const memo = new Map();

    const search = (position, state, tight) => {
      if (position === length) return 1;

      const key = `${position}:${state}:${tight ? 1 : 0}`;
      if (memo.has(key)) return memo.get(key);

      const limit = tight ? bound.charCodeAt(position) - 97 : 25;
      let total = 0;

      for (let code = 0; code <= limit; code++) {
        const nextState = transitions[state][code];
        if (nextState === patternLength) continue;
        total += search(position + 1, nextState, tight && code === limit);
        total %= mod;
      }

      memo.set(key, total);
      return total;
    };

    return search(0, 0, true);
  };

  let answer = countUpTo(upper) - countUpTo(lower);
  if (!lower.includes(evil)) answer++;
  answer %= mod;
  if (answer < 0) answer += mod;

  return answer;
}
```

**Time:** O(n · m · 2 · 26), where m is the length of `evil`. **Space:** O(n · m · 2).

## 9. Pattern matching — Z-algorithm

### 36. Pattern Searching Using the Z-Algorithm

`z[i]` is the length of the longest substring starting at `i` that matches the prefix. Search the pattern in `pattern + "#" + text`.

```js
function zArray(value) {
  const z = new Array(value.length).fill(0);
  let left = 0;
  let right = 0;

  for (let index = 1; index < value.length; index++) {
    if (index <= right) {
      z[index] = Math.min(right - index + 1, z[index - left]);
    }

    while (
      index + z[index] < value.length &&
      value[z[index]] === value[index + z[index]]
    ) {
      z[index]++;
    }

    if (index + z[index] - 1 > right) {
      left = index;
      right = index + z[index] - 1;
    }
  }

  return z;
}

function searchWithZ(text, pattern) {
  if (pattern.length === 0) return [0];

  const combined = pattern + "#" + text;
  const z = zArray(combined);
  const result = [];

  for (let index = pattern.length + 1; index < combined.length; index++) {
    if (z[index] >= pattern.length) {
      result.push(index - pattern.length - 1);
    }
  }

  return result;
}
```

**Time:** O(n + m). **Space:** O(n + m). The separator must not occur in the text; use a character outside the alphabet.

### 37. Minimum Characters to Add for Palindrome (Z-algorithm)

Find the longest palindromic prefix as the longest prefix of `value` that matches a suffix of `reverse(value)`. The Z-array of `value + "#" + reverse(value)` exposes it.

```js
function minCharactersWithZ(value) {
  if (value.length < 2) return 0;

  const reversed = [...value].reverse().join("");
  const combined = value + "#" + reversed;
  const z = zArray(combined);

  let longestPalindromicPrefix = 0;

  for (let index = value.length + 1; index < combined.length; index++) {
    if (z[index] === combined.length - index) {
      longestPalindromicPrefix = Math.max(longestPalindromicPrefix, z[index]);
    }
  }

  return value.length - longestPalindromicPrefix;
}
```

**Time:** O(n). **Space:** O(n).

### 38. Number of Occurrences of a Pattern in Text

KMP counts overlapping matches. After a full match, fall back to the longest proper border and continue scanning.

```js
function countPatternOccurrences(text, pattern) {
  if (pattern.length === 0) return 0;

  const prefix = buildPrefixTable(pattern);
  let matched = 0;
  let count = 0;

  for (let index = 0; index < text.length; index++) {
    while (matched > 0 && text[index] !== pattern[matched]) {
      matched = prefix[matched - 1];
    }

    if (text[index] === pattern[matched]) matched++;

    if (matched === pattern.length) {
      count++;
      matched = prefix[matched - 1];
    }
  }

  return count;
}
```

**Time:** O(n + m). **Space:** O(m).

## Complexity recap

| Family | Time | Space | Key invariant |
| --- | --- | --- | --- |
| Longest window | O(n) | O(k) | Shrinking restores validity |
| Minimum window | O(n + m) | O(m) | `formed` equals `required` |
| Anagram window | O(26n) = O(n) | O(1) | Counts match exactly |
| Palindrome pointers | O(n) | O(1) | Compare mirrored characters |
| Expand around center | O(n²) | O(1) | Every center is tried once |
| Word reversal | O(n) | O(n) | Split, reverse, join |
| Compression | O(n) | O(n) or O(1) | Every run is read once |
| KMP | O(n + m) | O(m) | Prefix table never re-reads text |
| Rabin-Karp | O(n + m) average | O(1) | Rolling hash plus verification |
| Z-algorithm | O(n + m) | O(n + m) | `z[i]` reuses the current Z-box |
| KMP plus digit DP | O(n · m · 26) | O(n · m) | Automaton state plus tight flag |
