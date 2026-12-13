---
lesson: quick-revision-guide
---

## Which JavaScript queue implementation keeps dequeue O(1)?

**Difficulty:** intermediate
**Tags:** queue, arrays, javascript

**Options**
- [x] An index pointer over an array, or a deque, so no elements shift.
- [ ] `shift()` on an array, because it removes the first element.
- [ ] `splice(0, 1)` on an array, because it edits in place.
- [ ] `unshift()` on an array, because it adds to the front.

**Short answer**
Use a `head` index over an array, or a deque; `shift` and `splice(0, 1)` are `O(n)`.

**Detailed answer**
Removing the first element of an array shifts every remaining element. A BFS loop that calls `shift()` `n` times is `O(n²)` even though the traversal is `O(V + E)`. Keeping a `head` pointer and reading `queue[head++]` avoids the shift; a deque implementation gives the same guarantee.

**Follow-up questions**
1. How does the head pointer affect memory?
2. When would you compact the queue?
3. What is the cost of `unshift`?

**Common mistakes**
- Using `shift` in a BFS loop.
- Claiming `O(1)` because the queue is “just an array”.
- Forgetting to advance the head pointer.

---

## Which structure gives O(m) prefix queries over many strings?

**Difficulty:** intermediate
**Tags:** trie, prefix, strings

**Options**
- [x] A trie, because each query walks one character per level.
- [ ] A hash map, because lookup is O(1).
- [ ] A min-heap, because it orders the strings.
- [ ] An adjacency list, because it stores neighbors.

**Short answer**
A trie answers prefix queries in `O(m)`, where `m` is the prefix length, independent of the dictionary size.

**Detailed answer**
A hash map answers exact-match lookup in average `O(1)` but cannot enumerate a prefix without scanning keys. A trie shares prefixes, so the cost is the query length, and a DFS from the prefix node can return suggestions. The trade-off is memory: one node per character.

**Follow-up questions**
1. When is a hash map better than a trie?
2. How would you store top-k suggestions per node?
3. What is the cost of inserting a word?

**Common mistakes**
- Using a trie for exact-match lookup.
- Ignoring the memory per character.
- Assuming a hash map supports prefix enumeration.

---

## Longest Substring Without Repeating Characters

Return the length of the longest substring that contains no repeated character. Example: `s = "abcabcbb"` returns `3`.

**Difficulty:** intermediate
**Tags:** string, sliding-window-longest, interview

**Options**
- [x] Sliding window — longest: Jump the left edge past the last occurrence of a repeated character. (O(n) time)
- [ ] String compression: Read and write pointers compress the input in place. (O(n) time)
- [ ] Partition / Dutch flag: Three regions grow from the left, middle, and right in one pass. (O(n) time)
- [ ] Binary search — index: Discard half of the remaining range every step. (O(log n) time)

**Short answer**
Use sliding window — longest. The optimized solution runs in O(n) time and O(k) space. Jump the left edge past the last occurrence of a repeated character.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²) | O(k) | Each start rescans characters. |
| Optimized | O(n) | O(k) | Each character enters the window once. |

```js tab="Brute force" group="solution-longest-substring" groupTitle="Longest Substring Without Repeating Characters: brute force vs optimized"
function lengthOfLongestSubstring(s) {
  let best = 0;

  for (let start = 0; start < s.length; start++) {
    const seen = new Set();
    let end = start;

    while (end < s.length && !seen.has(s[end])) {
      seen.add(s[end]);
      end++;
    }

    best = Math.max(best, end - start);
  }

  return best;
}
```

```js tab="Optimized" group="solution-longest-substring"
function lengthOfLongestSubstring(s) {
  const lastIndex = new Map();
  let left = 0;
  let best = 0;

  for (let right = 0; right < s.length; right++) {
    const ch = s[right];

    if (lastIndex.has(ch) && lastIndex.get(ch) >= left) {
      left = lastIndex.get(ch) + 1;
    }

    lastIndex.set(ch, right);
    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

Invariant: Jump the left edge past the last occurrence of a repeated character. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Minimum Window Substring

Return the smallest substring of s that contains every character of t, including duplicates. Example: `s = "ADOBECODEBANC", t = "ABC"` returns `BANC`.

**Difficulty:** advanced
**Tags:** string, sliding-window-minimum, interview

**Options**
- [x] Sliding window — minimum: Expand until valid, then shrink while the window stays valid. (O(n + m) time)
- [ ] Pattern matching — KMP: The LPS table avoids rechecking characters after a mismatch. (O(n + m) time)
- [ ] Prefix sum + HashMap: A prefix sum seen before means the difference equals k. (O(n) time)
- [ ] Binary search — answer: The hours needed decrease as speed increases, so binary search the speed. (O(n log max pile) time)

**Short answer**
Use sliding window — minimum. The optimized solution runs in O(n + m) time and O(m) space. Expand until valid, then shrink while the window stays valid.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n²·m) | O(m) | Every substring is recounted against t. |
| Optimized | O(n + m) | O(m) | Each character enters and leaves the window once. |

```js tab="Brute force" group="solution-minimum-window-substring" groupTitle="Minimum Window Substring: brute force vs optimized"
function minWindow(s, t) {
  if (t.length === 0) return "";

  const need = new Map();
  for (const ch of t) need.set(ch, (need.get(ch) ?? 0) + 1);

  let answer = "";

  for (let start = 0; start < s.length; start++) {
    for (let end = start; end < s.length; end++) {
      const window = s.slice(start, end + 1);
      const count = new Map();

      for (const ch of window) count.set(ch, (count.get(ch) ?? 0) + 1);

      let valid = true;
      for (const [ch, required] of need) {
        if ((count.get(ch) ?? 0) < required) {
          valid = false;
          break;
        }
      }

      if (valid && (answer === "" || window.length < answer.length)) {
        answer = window;
      }
    }
  }

  return answer;
}
```

```js tab="Optimized" group="solution-minimum-window-substring"
function minWindow(s, t) {
  if (t.length === 0) return "";

  const need = new Map();
  for (const ch of t) need.set(ch, (need.get(ch) ?? 0) + 1);

  let missing = t.length;
  let left = 0;
  let start = 0;
  let length = Infinity;

  for (let right = 0; right < s.length; right++) {
    const ch = s[right];

    if (need.has(ch)) {
      if (need.get(ch) > 0) missing--;
      need.set(ch, need.get(ch) - 1);
    }

    while (missing === 0) {
      if (right - left + 1 < length) {
        length = right - left + 1;
        start = left;
      }

      const outgoing = s[left];
      if (need.has(outgoing)) {
        need.set(outgoing, need.get(outgoing) + 1);
        if (need.get(outgoing) > 0) missing++;
      }

      left++;
    }
  }

  return length === Infinity ? "" : s.slice(start, start + length);
}
```

Invariant: Expand until valid, then shrink while the window stays valid. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Valid Anagram

Return true when t is an anagram of s, using every character exactly once. Example: `s = "anagram", t = "nagaram"` returns `true`.

**Difficulty:** beginner
**Tags:** string, anagram-permutation, interview

**Options**
- [x] Anagram / permutation: Count characters in s, then cancel them with t. (O(n) time)
- [ ] Two pointers — palindrome: Compare from both ends, skipping non-alphanumeric characters. (O(n) time)
- [ ] Two pointer — opposite ends: Move the shorter wall inward. A taller wall can only improve the area. (O(n) time)
- [ ] Prefix XOR + HashMap: A prefix XOR seen before means the middle XOR equals k. (O(n) time)

**Short answer**
Use anagram / permutation. The optimized solution runs in O(n) time and O(k) space. Count characters in s, then cancel them with t.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force (sort) | O(n log n) | O(n) | Both strings are sorted. |
| Optimized | O(n) | O(k) | A frequency map cancels matching characters. |

```js tab="Brute force" group="solution-valid-anagram" groupTitle="Valid Anagram: brute force vs optimized"
function isAnagram(s, t) {
  if (s.length !== t.length) return false;
  return [...s].sort().join("") === [...t].sort().join("");
}
```

```js tab="Optimized" group="solution-valid-anagram"
function isAnagram(s, t) {
  if (s.length !== t.length) return false;

  const count = new Map();
  for (const ch of s) count.set(ch, (count.get(ch) ?? 0) + 1);

  for (const ch of t) {
    const remaining = count.get(ch) ?? 0;
    if (remaining === 0) return false;
    count.set(ch, remaining - 1);
  }

  return true;
}
```

Invariant: Count characters in s, then cancel them with t. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Valid Palindrome

Ignore non-alphanumeric characters and case. Return true when the string reads the same forward and backward. Example: `s = "A man, a plan, a canal: Panama"` returns `true`.

**Difficulty:** beginner
**Tags:** string, two-pointers-palindrome, interview

**Options**
- [x] Two pointers — palindrome: Compare from both ends, skipping non-alphanumeric characters. (O(n) time)
- [ ] String compression: Read and write pointers compress the input in place. (O(n) time)
- [ ] Partition / Dutch flag: Three regions grow from the left, middle, and right in one pass. (O(n) time)
- [ ] Kadane / subarray: Kadane restarts whenever the running sum becomes worse than the current value. (O(n) time)

**Short answer**
Use two pointers — palindrome. The optimized solution runs in O(n) time and O(1) space. Compare from both ends, skipping non-alphanumeric characters.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n) | O(n) | The cleaned copy and reversed copy both use memory. |
| Optimized | O(n) | O(1) | Two pointers move toward the middle. |

```js tab="Brute force" group="solution-valid-palindrome" groupTitle="Valid Palindrome: brute force vs optimized"
function isPalindrome(s) {
  const clean = s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return clean === [...clean].reverse().join("");
}
```

```js tab="Optimized" group="solution-valid-palindrome"
function isPalindrome(s) {
  const isLetter = (ch) => /[a-z0-9]/i.test(ch);
  let left = 0;
  let right = s.length - 1;

  while (left < right) {
    while (left < right && !isLetter(s[left])) left++;
    while (left < right && !isLetter(s[right])) right--;

    if (s[left].toLowerCase() !== s[right].toLowerCase()) {
      return false;
    }

    left++;
    right--;
  }

  return true;
}
```

Invariant: Compare from both ends, skipping non-alphanumeric characters. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Reverse String

Reverse a character array in place. Return the reversed string for display. Example: `s = ["h","e","l","l","o"]` returns `olleh`.

**Difficulty:** beginner
**Tags:** string, two-pointers-reverse, interview

**Options**
- [x] Two pointers — reverse: Swap from both ends; the output string is not auxiliary space. (O(n) time)
- [ ] Pattern matching — KMP: The LPS table avoids rechecking characters after a mismatch. (O(n + m) time)
- [ ] Sliding window — fixed: Slide the window by adding one value and removing one value. (O(n) time)
- [ ] Max product subarray: Track both the maximum and minimum product because a negative flips them. (O(n) time)

**Short answer**
Use two pointers — reverse. The optimized solution runs in O(n) time and O(1) space. Swap from both ends; the output string is not auxiliary space.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n) | O(n) | Copies the characters into a new array. |
| Optimized | O(n) | O(1) | Swaps in place; the returned string is output. |

```js tab="Brute force" group="solution-reverse-string" groupTitle="Reverse String: brute force vs optimized"
function reverseString(s) {
  return [...s].reverse().join("");
}
```

```js tab="Optimized" group="solution-reverse-string"
function reverseString(s) {
  let left = 0;
  let right = s.length - 1;

  while (left < right) {
    [s[left], s[right]] = [s[right], s[left]];
    left++;
    right--;
  }

  return s.join("");
}
```

Invariant: Swap from both ends; the output string is not auxiliary space. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## String Compression

Compress consecutive characters in place using character plus count. Return the new length. Example: `chars = ["a","a","b","b","c","c","c"]` returns `6, chars starts ["a","2","b","2","c","3"]`.

**Difficulty:** intermediate
**Tags:** string, string-compression, interview

**Options**
- [x] String compression: Read and write pointers compress the input in place. (O(n) time)
- [ ] Pattern matching — KMP: The LPS table avoids rechecking characters after a mismatch. (O(n + m) time)
- [ ] Sliding window — fixed: Slide the window by adding one value and removing one value. (O(n) time)
- [ ] Max product subarray: Track both the maximum and minimum product because a negative flips them. (O(n) time)

**Short answer**
Use string compression. The optimized solution runs in O(n) time and O(1) space. Read and write pointers compress the input in place.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n) | O(n) | The output array duplicates the result. |
| Optimized | O(n) | O(1) | The write pointer stays behind the read pointer. |

```js tab="Brute force" group="solution-string-compression" groupTitle="String Compression: brute force vs optimized"
function compress(chars) {
  const output = [];
  let i = 0;

  while (i < chars.length) {
    let count = 1;
    while (i + count < chars.length && chars[i + count] === chars[i]) {
      count++;
    }

    output.push(chars[i]);
    if (count > 1) output.push(...String(count));
    i += count;
  }

  for (let j = 0; j < output.length; j++) chars[j] = output[j];
  return output.length;
}
```

```js tab="Optimized" group="solution-string-compression"
function compress(chars) {
  let read = 0;
  let write = 0;

  while (read < chars.length) {
    const ch = chars[read];
    let count = 0;

    while (read < chars.length && chars[read] === ch) {
      read++;
      count++;
    }

    chars[write++] = ch;
    if (count > 1) {
      for (const digit of String(count)) {
        chars[write++] = digit;
      }
    }
  }

  return write;
}
```

Invariant: Read and write pointers compress the input in place. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Find the Index of the First Occurrence

Return the index of the first occurrence of needle in haystack, or -1 when absent. Example: `haystack = "sadbutsad", needle = "sad"` returns `0`. Example: `haystack = "leetcode", needle = "leeto"` returns `-1`.

**Difficulty:** intermediate
**Tags:** string, pattern-matching-kmp, interview

**Options**
- [x] Pattern matching — KMP: The LPS table avoids rechecking characters after a mismatch. (O(n + m) time)
- [ ] Two pointer — opposite ends: Move the side with the smaller wall; the other side is already tall enough. (O(n) time)
- [ ] Prefix sum + HashMap: A prefix sum seen before means the difference equals k. (O(n) time)
- [ ] Binary search — answer: The hours needed decrease as speed increases, so binary search the speed. (O(n log max pile) time)

**Short answer**
Use pattern matching — kmp. The optimized solution runs in O(n + m) time and O(m) space. The LPS table avoids rechecking characters after a mismatch.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n·m) | O(1) | Every alignment can rescan the pattern. |
| Optimized | O(n + m) | O(m) | The LPS table is built once and then reused. |

```js tab="Brute force" group="solution-first-occurrence-kmp" groupTitle="Find the Index of the First Occurrence: brute force vs optimized"
function strStr(haystack, needle) {
  if (needle.length === 0) return 0;

  for (let start = 0; start + needle.length <= haystack.length; start++) {
    let matched = true;

    for (let i = 0; i < needle.length; i++) {
      if (haystack[start + i] !== needle[i]) {
        matched = false;
        break;
      }
    }

    if (matched) return start;
  }

  return -1;
}
```

```js tab="Optimized" group="solution-first-occurrence-kmp"
function strStr(haystack, needle) {
  if (needle.length === 0) return 0;

  const lps = Array(needle.length).fill(0);
  let length = 0;

  for (let i = 1; i < needle.length; ) {
    if (needle[i] === needle[length]) {
      lps[i] = ++length;
      i++;
    } else if (length > 0) {
      length = lps[length - 1];
    } else {
      lps[i] = 0;
      i++;
    }
  }

  let i = 0;
  let j = 0;

  while (i < haystack.length) {
    if (haystack[i] === needle[j]) {
      i++;
      j++;
      if (j === needle.length) return i - j;
    } else if (j > 0) {
      j = lps[j - 1];
    } else {
      i++;
    }
  }

  return -1;
}
```

Invariant: The LPS table avoids rechecking characters after a mismatch. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Repeated DNA Sequences

Return every 10-character DNA sequence that appears more than once. Example: `s = "AAAAACCCCCAAAAACCCCCCAAAAAGGGTTT"` returns `["AAAAACCCCC","CCCCCAAAAA"]`.

**Difficulty:** intermediate
**Tags:** string, pattern-matching-rabin-karp, interview

**Options**
- [x] Pattern matching — Rabin-Karp: A 20-bit rolling mask replaces full string comparisons. (O(n) time)
- [ ] Two pointer — opposite ends: Move the shorter wall inward. A taller wall can only improve the area. (O(n) time)
- [ ] Prefix XOR + HashMap: A prefix XOR seen before means the middle XOR equals k. (O(n) time)
- [ ] Sliding window — longest: Jump the left edge past the last occurrence of a repeated character. (O(n) time)

**Short answer**
Use pattern matching — rabin-karp. The optimized solution runs in O(n) time and O(n) space. A 20-bit rolling mask replaces full string comparisons.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n·k) | O(n·k) | Every 10-character window is copied into a string. |
| Optimized | O(n) | O(n) | A 20-bit integer identifies each sequence. |

```js tab="Brute force" group="solution-repeated-dna" groupTitle="Repeated DNA Sequences: brute force vs optimized"
function findRepeatedDnaSequences(s) {
  const seen = new Set();
  const repeated = new Set();

  for (let i = 0; i + 10 <= s.length; i++) {
    const sequence = s.slice(i, i + 10);

    if (seen.has(sequence)) repeated.add(sequence);
    else seen.add(sequence);
  }

  return [...repeated];
}
```

```js tab="Optimized" group="solution-repeated-dna"
function findRepeatedDnaSequences(s) {
  if (s.length <= 10) return [];

  const map = { A: 0, C: 1, G: 2, T: 3 };
  const seen = new Set();
  const repeated = new Set();
  let mask = 0;

  for (let i = 0; i < s.length; i++) {
    mask = ((mask << 2) | map[s[i]]) & 0xfffff;

    if (i >= 9) {
      if (seen.has(mask)) repeated.add(s.slice(i - 9, i + 1));
      else seen.add(mask);
    }
  }

  return [...repeated];
}
```

Invariant: A 20-bit rolling mask replaces full string comparisons. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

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

## Z-Algorithm Pattern Search

Return every starting index where pattern occurs in text. Example: `text = "abxabcabcaby", pattern = "abc"` returns `[3,6]`.

**Difficulty:** intermediate
**Tags:** string, pattern-matching-z-algorithm, interview

**Options**
- [x] Pattern matching — Z-algorithm: Build the Z array for pattern + separator + text, then read full matches. (O(n + m) time)
- [ ] Two pointer — same direction: The write pointer keeps the compacted prefix in place. (O(n) time)
- [ ] 2D prefix sum: A 2D prefix sum answers each block in constant time. (O(m·n) time)
- [ ] Sliding window — minimum: Expand until valid, then shrink while the window stays valid. (O(n + m) time)

**Short answer**
Use pattern matching — z-algorithm. The optimized solution runs in O(n + m) time and O(n + m) space. Build the Z array for pattern + separator + text, then read full matches.

**Detailed answer**
Start with the brute force, state its cost, then name the redundant work and replace it with the pattern.

| Approach | Time | Space | Why |
| --- | --- | --- | --- |
| Brute force | O(n·m) | O(1) | Every alignment compares the pattern. |
| Optimized | O(n + m) | O(n + m) | The Z array reuses previous matches. |

```js tab="Brute force" group="solution-z-algorithm" groupTitle="Z-Algorithm Pattern Search: brute force vs optimized"
function zSearch(text, pattern) {
  const result = [];

  for (let start = 0; start + pattern.length <= text.length; start++) {
    let matched = true;

    for (let i = 0; i < pattern.length; i++) {
      if (text[start + i] !== pattern[i]) {
        matched = false;
        break;
      }
    }

    if (matched) result.push(start);
  }

  return result;
}
```

```js tab="Optimized" group="solution-z-algorithm"
function zSearch(text, pattern) {
  const combined = pattern + "#" + text;
  const z = Array(combined.length).fill(0);
  const result = [];
  let left = 0;
  let right = 0;

  for (let i = 1; i < combined.length; i++) {
    if (i <= right) {
      z[i] = Math.min(right - i + 1, z[i - left]);
    }

    while (
      i + z[i] < combined.length &&
      combined[z[i]] === combined[i + z[i]]
    ) {
      z[i]++;
    }

    if (i + z[i] - 1 > right) {
      left = i;
      right = i + z[i] - 1;
    }

    if (z[i] === pattern.length) {
      result.push(i - pattern.length - 1);
    }
  }

  return result;
}
```

Invariant: Build the Z array for pattern + separator + text, then read full matches. Test the empty input, one element, duplicates, and the maximum constraint before calling it done.

**Follow-up questions**
1. What invariant does the optimized loop maintain, and where would you state it in code?
2. Which input shape makes the brute force unacceptable at production scale?
3. What edge case would you test before shipping this solution?

**Common mistakes**
- Jumping to the optimized pattern without stating the brute force and its complexity.
- Moving a pointer or shrinking a window without proving the invariant still holds.
- Testing only the happy path and missing empty, single-element, or duplicate inputs.
- Claiming the asymptotic bound without checking the actual loop or pointer movement.
