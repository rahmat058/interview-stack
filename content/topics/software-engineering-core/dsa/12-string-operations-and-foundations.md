---
title: String operations and 50 foundation solutions
summary: "Every string operation from scratch plus 50 beginner drills, each with runnable JavaScript, the index contract that makes it correct, and its Big-O time and space cost."
difficulty: beginner
catalogTracks: [software-engineering-core]
tags: [dsa, strings, operations, foundation, javascript, complexity]
objectives:
  - Implement access, insert, delete, search, replace, reverse, case, split, slice, and validation operations
  - Solve 50 string foundation drills without relying on hidden quadratic scans
  - Explain why JavaScript string mutation is always a copy
---

## How to use this lesson

JavaScript strings are immutable. Every "insert", "delete", or "replace" returns a new string, and the copy costs O(n). State that cost before you write the helper; it is the most common complexity mistake in string interviews.

Phase 3 builds the primitives with explicit index contracts. Phase 4 applies them to 50 drills. Unless a drill says otherwise, "character" means a UTF-16 code unit, which is what `value[index]` returns.

```mermaid title="String operation pipeline"
flowchart LR
  Basic[Access and length] --> Edit[Insert, delete, replace]
  Edit --> Search[Search and count]
  Search --> Transform[Reverse, case, split]
  Transform --> Check[Palindrome and anagram]
```

## The index contract

| Operation | Meaning |
| --- | --- |
| `slice(start, end)` | `start` inclusive, `end` exclusive |
| `substring(start, end)` | Swaps reversed arguments and clamps negatives |
| Loop `for (let i = 0; i < value.length; i++)` | Visits every UTF-16 code unit |
| `for (const char of value)` | Visits Unicode code points, so emoji stay intact |
| `[...value]` | Splits into code points, not bytes |

> [!INFO]
> A string of length n is stored as n UTF-16 code units. Indexing and `length` are O(1); concatenation, slicing, and replacement copy characters and are O(n).

> [!WARNING]
> `value[index]` is read-only. `value[0] = "x"` silently does nothing in non-strict code and throws in strict mode. Build a new string or an array of characters instead.

## Phase 3: The ten operation families

### 1. Basic operations

```js
function characterAt(value, index) {
  if (index < 0 || index >= value.length) return undefined;
  return value[index];
}

function stringLength(value) {
  return value.length;
}

function traverseString(value, visit = (char, index) => console.log(index, char)) {
  for (let index = 0; index < value.length; index++) {
    visit(value[index], index);
  }
}

function compareStrings(first, second) {
  const limit = Math.min(first.length, second.length);

  for (let index = 0; index < limit; index++) {
    const difference = first.charCodeAt(index) - second.charCodeAt(index);
    if (difference !== 0) return difference < 0 ? -1 : 1;
  }

  if (first.length === second.length) return 0;
  return first.length < second.length ? -1 : 1;
}
```

**Time:** access and length are O(1); traversal and comparison are O(n). **Space:** O(1).

### 2. Insert operations

```js
function append(value, suffix) {
  return value + suffix;
}

function prepend(value, prefix) {
  return prefix + value;
}

function insertAt(value, index, text) {
  const cut = Math.max(0, Math.min(index, value.length));
  return value.slice(0, cut) + text + value.slice(cut);
}
```

**Time:** O(n) for the new string. **Space:** O(n).

### 3. Delete operations

```js
function removeAt(value, index) {
  if (index < 0 || index >= value.length) return value;
  return value.slice(0, index) + value.slice(index + 1);
}

function removeSubstring(value, target) {
  if (target === "") return value;
  return value.split(target).join("");
}

function removeAllOf(value, character) {
  const parts = [];
  for (const current of value) {
    if (current !== character) parts.push(current);
  }
  return parts.join("");
}
```

**Time:** O(n) for each. **Space:** O(n) for the result.

### 4. Search operations

```js
function findCharacter(value, character) {
  return value.indexOf(character);
}

function findSubstring(value, needle) {
  return value.indexOf(needle);
}

function countCharacter(value, character) {
  let count = 0;
  for (const current of value) if (current === character) count++;
  return count;
}

function countSubstring(value, needle, overlapping = false) {
  if (needle === "") return 0;

  let count = 0;
  let index = 0;
  const step = overlapping ? 1 : needle.length;

  while ((index = value.indexOf(needle, index)) !== -1) {
    count++;
    index += step;
  }

  return count;
}
```

**Time:** `indexOf` is O(n · m) in the worst case; counting is O(n · m) with the same engine semantics. **Space:** O(1).

> [!TIP]
> Decide whether overlapping matches count before coding. In `"aaaa"`, the pattern `"aa"` occurs 3 times with overlap and 2 times without.

### 5. Update and replace operations

```js
function replaceAt(value, index, replacement) {
  if (index < 0 || index >= value.length) return value;
  return value.slice(0, index) + replacement + value.slice(index + 1);
}

function replaceAll(value, target, replacement) {
  if (target === "") return value;
  return value.split(target).join(replacement);
}

function replaceFirst(value, target, replacement) {
  const index = value.indexOf(target);
  if (index === -1) return value;
  return value.slice(0, index) + replacement + value.slice(index + target.length);
}
```

**Time:** O(n). **Space:** O(n). These helpers treat the replacement as literal text; `String.prototype.replace` also interprets `$&` patterns.

### 6. Reverse operations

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

function reverseWordOrder(sentence) {
  const words = sentence.trim().split(/\s+/);
  return words.filter(Boolean).reverse().join(" ");
}

function reverseEachWord(sentence) {
  return sentence
    .split(" ")
    .map((word) => reverseString(word))
    .join(" ");
}
```

**Time:** O(n). **Space:** O(n) because the result is a new string.

### 7. Case and trim operations

```js
function toUpperCase(value) {
  let result = "";
  for (const character of value) {
    const code = character.charCodeAt(0);
    result += code >= 97 && code <= 122 ? String.fromCharCode(code - 32) : character;
  }
  return result;
}

function toLowerCase(value) {
  let result = "";
  for (const character of value) {
    const code = character.charCodeAt(0);
    result += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : character;
  }
  return result;
}

function trimSpaces(value) {
  let start = 0;
  let end = value.length;

  while (start < end && value[start] === " ") start++;
  while (end > start && value[end - 1] === " ") end--;

  return value.slice(start, end);
}

function removeAllSpaces(value) {
  const parts = [];
  for (const character of value) {
    if (character !== " ") parts.push(character);
  }
  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n). The ASCII implementation is shown for understanding; for real Unicode text use `toUpperCase()` and `toLowerCase()`.

### 8. Split and join operations

```js
function splitBy(value, delimiter) {
  return value.split(delimiter);
}

function joinStrings(parts, separator = "") {
  return parts.join(separator);
}

function splitIntoCharacters(value) {
  return [...value];
}
```

**Time:** O(n). **Space:** O(n).

### 9. Substring and slice operations

```js
function substringRange(value, start, end) {
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  return value.slice(from, to);
}

function prefix(value, length) {
  return value.slice(0, Math.max(0, Math.min(length, value.length)));
}

function suffix(value, length) {
  return value.slice(Math.max(0, value.length - length));
}
```

**Time:** O(n) for the copy. **Space:** O(n).

### 10. Check and validate operations

```js
function isPalindrome(value) {
  let left = 0;
  let right = value.length - 1;

  while (left < right) {
    if (value[left] !== value[right]) return false;
    left++;
    right--;
  }

  return true;
}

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

function startsWith(value, target) {
  if (target.length > value.length) return false;
  return value.slice(0, target.length) === target;
}

function endsWith(value, target) {
  if (target.length > value.length) return false;
  return value.slice(value.length - target.length) === target;
}

function contains(value, target) {
  return value.indexOf(target) !== -1;
}
```

**Time:** palindrome O(n); anagram O(n); prefix and suffix checks O(m); contains O(n · m). **Space:** O(1) for palindrome; O(k) for anagram.

## Phase 4: 50 foundation drills

### 1. String length

```js
function lengthOf(value) {
  return value.length;
}
```

**Time:** O(1). **Space:** O(1).

### 2. First and last character

```js
function firstAndLast(value) {
  if (value.length === 0) return [undefined, undefined];
  return [value[0], value[value.length - 1]];
}
```

**Time:** O(1). **Space:** O(1).

### 3. Convert to uppercase

```js
function upper(value) {
  return value.toUpperCase();
}
```

**Time:** O(n). **Space:** O(n).

### 4. Convert to lowercase

```js
function lower(value) {
  return value.toLowerCase();
}
```

**Time:** O(n). **Space:** O(n).

### 5. Count characters excluding spaces

```js
function countNonSpace(value) {
  let count = 0;
  for (const character of value) {
    if (character !== " ") count++;
  }
  return count;
}
```

**Time:** O(n). **Space:** O(1).

### 6. Count words in a sentence

```js
function countWords(sentence) {
  const trimmed = sentence.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
}
```

**Time:** O(n). **Space:** O(n) for the split array.

### 7. Concatenate two strings

```js
function concatenate(first, second) {
  return first + second;
}
```

**Time:** O(n + m). **Space:** O(n + m).

### 8. Compare two strings lexicographically

```js
function lexicographicCompare(first, second) {
  const limit = Math.min(first.length, second.length);

  for (let index = 0; index < limit; index++) {
    const difference = first.charCodeAt(index) - second.charCodeAt(index);
    if (difference !== 0) return difference < 0 ? -1 : 1;
  }

  return Math.sign(first.length - second.length);
}
```

**Time:** O(n). **Space:** O(1).

### 9. ASCII value of each character

```js
function printAsciiValues(value) {
  for (let index = 0; index < value.length; index++) {
    console.log(value[index], value.charCodeAt(index));
  }
}
```

**Time:** O(n). **Space:** O(1).

### 10. Check whether a string is empty

```js
function isEmpty(value) {
  return value.length === 0;
}
```

**Time:** O(1). **Space:** O(1).

### 11. Count vowels and consonants

```js
function countVowelsAndConsonants(value) {
  const vowels = new Set(["a", "e", "i", "o", "u"]);
  let vowelCount = 0;
  let consonantCount = 0;

  for (const character of value.toLowerCase()) {
    if (character >= "a" && character <= "z") {
      if (vowels.has(character)) vowelCount++;
      else consonantCount++;
    }
  }

  return { vowels: vowelCount, consonants: consonantCount };
}
```

**Time:** O(n). **Space:** O(1).

### 12. Count digits, letters, and special characters

```js
function classifyCharacters(value) {
  let digits = 0;
  let letters = 0;
  let special = 0;

  for (const character of value) {
    if (character >= "0" && character <= "9") digits++;
    else if (
      (character >= "a" && character <= "z") ||
      (character >= "A" && character <= "Z")
    ) {
      letters++;
    } else special++;
  }

  return { digits, letters, special };
}
```

**Time:** O(n). **Space:** O(1).

### 13. Count uppercase and lowercase letters

```js
function countCases(value) {
  let uppercase = 0;
  let lowercase = 0;

  for (const character of value) {
    if (character >= "A" && character <= "Z") uppercase++;
    else if (character >= "a" && character <= "z") lowercase++;
  }

  return { uppercase, lowercase };
}
```

**Time:** O(n). **Space:** O(1).

### 14. Character frequency without a Map

```js
function characterFrequency(value) {
  const counts = new Array(128).fill(0);

  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 128) counts[code]++;
  }

  for (let code = 0; code < counts.length; code++) {
    if (counts[code] > 0) {
      console.log(String.fromCharCode(code), counts[code]);
    }
  }
}
```

**Time:** O(n + 128). **Space:** O(1). A fixed 128-slot array replaces the Map for ASCII input.

### 15. Count spaces in a sentence

```js
function countSpaces(value) {
  let count = 0;
  for (const character of value) {
    if (character === " ") count++;
  }
  return count;
}
```

**Time:** O(n). **Space:** O(1).

### 16. Count occurrences of a given character

```js
function countGivenCharacter(value, target) {
  let count = 0;
  for (const character of value) {
    if (character === target) count++;
  }
  return count;
}
```

**Time:** O(n). **Space:** O(1).

### 17. Count letters before and after m

```js
function countAroundM(value) {
  let before = 0;
  let after = 0;

  for (const character of value.toLowerCase()) {
    if (character < "a" || character > "z") continue;
    if (character < "m") before++;
    else if (character > "m") after++;
  }

  return { before, after };
}
```

**Time:** O(n). **Space:** O(1). The letter `m` itself belongs to neither bucket.

### 18. Count substrings that start and end with the same character

```js
function countSameEndpointSubstrings(value) {
  const counts = new Array(128).fill(0);

  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 128) counts[code]++;
  }

  let total = 0;
  for (const count of counts) {
    total += (count * (count + 1)) / 2;
  }
  return total;
}
```

**Time:** O(n). **Space:** O(1). For a character that appears c times, it can form `c * (c + 1) / 2` substrings whose first and last characters match, including the c single-character substrings.

### 19. Words starting with a vowel

```js
function wordsStartingWithVowel(sentence) {
  const vowels = new Set(["a", "e", "i", "o", "u"]);
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  let count = 0;

  for (const word of words) {
    if (vowels.has(word[0].toLowerCase())) count++;
  }

  return count;
}
```

**Time:** O(n). **Space:** O(n) for the split.

### 20. Words ending with s

```js
function wordsEndingWithS(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  let count = 0;

  for (const word of words) {
    if (word[word.length - 1]?.toLowerCase() === "s") count++;
  }

  return count;
}
```

**Time:** O(n). **Space:** O(n).

### 21. Reverse a string without built-in reverse

```js
function reverseManually(value) {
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

### 22. Reverse each word

```js
function reverseWordsIndividually(sentence) {
  const words = sentence.split(" ");
  const result = [];

  for (const word of words) {
    result.push(reverseManually(word));
  }

  return result.join(" ");
}
```

**Time:** O(n). **Space:** O(n). Word order is preserved; the characters inside each word are reversed.

### 23. Reverse the order of words

```js
function reverseWordSequence(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  const result = [];

  for (let index = words.length - 1; index >= 0; index--) {
    result.push(words[index]);
  }

  return result.join(" ");
}
```

**Time:** O(n). **Space:** O(n).

### 24. Check whether a string is a palindrome

```js
function palindromeCheck(value) {
  let left = 0;
  let right = value.length - 1;

  while (left < right) {
    if (value[left] !== value[right]) return false;
    left++;
    right--;
  }

  return true;
}
```

**Time:** O(n). **Space:** O(1).

### 25. Check whether two strings are reverses of each other

```js
function areReverses(first, second) {
  if (first.length !== second.length) return false;

  for (let index = 0; index < first.length; index++) {
    if (first[index] !== second[second.length - 1 - index]) return false;
  }

  return true;
}
```

**Time:** O(n). **Space:** O(1).

### 26. Middle character or characters

```js
function middleCharacters(value) {
  if (value.length === 0) return "";
  const middle = Math.floor(value.length / 2);
  if (value.length % 2 === 1) return value[middle];
  return value.slice(middle - 1, middle + 1);
}
```

**Time:** O(1). **Space:** O(1).

### 27. Print the second half in reverse

```js
function secondHalfReversed(value) {
  const start = Math.ceil(value.length / 2);
  return reverseManually(value.slice(start));
}
```

**Time:** O(n). **Space:** O(n). For odd lengths the middle character is excluded from the second half.

### 28. Remove the first and last character

```js
function withoutEnds(value) {
  if (value.length <= 2) return "";
  return value.slice(1, -1);
}
```

**Time:** O(n). **Space:** O(n).

### 29. Reverse only letters, keeping digits in place

```js
function reverseLettersKeepDigits(value) {
  const characters = [...value];
  const isLetter = (character) => /[a-zA-Z]/.test(character);
  let left = 0;
  let right = characters.length - 1;

  while (left < right) {
    if (!isLetter(characters[left])) left++;
    else if (!isLetter(characters[right])) right--;
    else {
      [characters[left], characters[right]] = [characters[right], characters[left]];
      left++;
      right--;
    }
  }

  return characters.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 30. Reverse a string but skip spaces

```js
function reverseSkippingSpaces(value) {
  const characters = [...value];
  let left = 0;
  let right = characters.length - 1;

  while (left < right) {
    if (characters[left] === " ") left++;
    else if (characters[right] === " ") right--;
    else {
      [characters[left], characters[right]] = [characters[right], characters[left]];
      left++;
      right--;
    }
  }

  return characters.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 31. Remove all vowels

```js
function removeVowels(value) {
  const vowels = new Set(["a", "e", "i", "o", "u", "A", "E", "I", "O", "U"]);
  const parts = [];

  for (const character of value) {
    if (!vowels.has(character)) parts.push(character);
  }

  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 32. Remove all spaces

```js
function stripSpaces(value) {
  const parts = [];
  for (const character of value) {
    if (character !== " ") parts.push(character);
  }
  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 33. Replace all vowels with *

```js
function maskVowels(value) {
  const vowels = new Set(["a", "e", "i", "o", "u", "A", "E", "I", "O", "U"]);
  const parts = [];

  for (const character of value) {
    parts.push(vowels.has(character) ? "*" : character);
  }

  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 34. Replace spaces with underscores

```js
function underscoreSpaces(value) {
  const parts = [];
  for (const character of value) {
    parts.push(character === " " ? "_" : character);
  }
  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 35. Remove all digits

```js
function removeDigits(value) {
  const parts = [];
  for (const character of value) {
    if (character < "0" || character > "9") parts.push(character);
  }
  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 36. Remove duplicate characters

```js
function removeDuplicates(value) {
  const seen = new Set();
  const parts = [];

  for (const character of value) {
    if (!seen.has(character)) {
      seen.add(character);
      parts.push(character);
    }
  }

  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n). The first occurrence keeps its position.

### 37. Keep only the first occurrence of each character

```js
function keepFirstOccurrence(value) {
  let result = "";

  for (let index = 0; index < value.length; index++) {
    if (value.indexOf(value[index]) === index) result += value[index];
  }

  return result;
}
```

**Time:** O(n²) because `indexOf` scans from the start each time. **Space:** O(n). The Set version above is the O(n) solution; this version shows the naive check an interviewer may ask you to improve.

### 38. Remove consecutive duplicate characters

```js
function removeConsecutiveDuplicates(value) {
  const parts = [];

  for (const character of value) {
    if (parts[parts.length - 1] !== character) parts.push(character);
  }

  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n). Only adjacent repeats are removed, so `"aabba"` becomes `"aba"`.

### 39. Swap case

```js
function swapCase(value) {
  const parts = [];

  for (const character of value) {
    if (character >= "a" && character <= "z") parts.push(character.toUpperCase());
    else if (character >= "A" && character <= "Z") parts.push(character.toLowerCase());
    else parts.push(character);
  }

  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n).

### 40. Shift each character by one

```js
function shiftCharacters(value) {
  const parts = [];

  for (let index = 0; index < value.length; index++) {
    parts.push(String.fromCharCode(value.charCodeAt(index) + 1));
  }

  return parts.join("");
}
```

**Time:** O(n). **Space:** O(n). This shifts by code point without wrapping; decide explicitly whether `z` should become `a`.

### 41. Print each word on a new line

```js
function printWords(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  for (const word of words) console.log(word);
}
```

**Time:** O(n). **Space:** O(n).

### 42. Count words with even length

```js
function countEvenLengthWords(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  let count = 0;

  for (const word of words) {
    if (word.length % 2 === 0) count++;
  }

  return count;
}
```

**Time:** O(n). **Space:** O(n).

### 43. Longest word

```js
function longestWord(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  let best = "";

  for (const word of words) {
    if (word.length > best.length) best = word;
  }

  return best;
}
```

**Time:** O(n). **Space:** O(n).

### 44. Shortest word

```js
function shortestWord(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";

  let best = words[0];
  for (const word of words) {
    if (word.length < best.length) best = word;
  }

  return best;
}
```

**Time:** O(n). **Space:** O(n).

### 45. Swap the first and last word

```js
function swapFirstAndLastWord(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return words.join(" ");

  [words[0], words[words.length - 1]] = [words[words.length - 1], words[0]];
  return words.join(" ");
}
```

**Time:** O(n). **Space:** O(n).

### 46. Words that start and end with the same letter

```js
function sameEdgeWords(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  const result = [];

  for (const word of words) {
    if (word[0]?.toLowerCase() === word[word.length - 1]?.toLowerCase()) {
      result.push(word);
    }
  }

  return result;
}
```

**Time:** O(n). **Space:** O(n).

### 47. Count words containing the letter a

```js
function wordsContainingA(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  let count = 0;

  for (const word of words) {
    if (word.toLowerCase().includes("a")) count++;
  }

  return count;
}
```

**Time:** O(n). **Space:** O(n).

### 48. Capitalize the first letter of each word

```js
function capitalizeWords(sentence) {
  const words = sentence.split(" ");
  const result = [];

  for (const word of words) {
    if (word === "") {
      result.push(word);
    } else {
      result.push(word[0].toUpperCase() + word.slice(1));
    }
  }

  return result.join(" ");
}
```

**Time:** O(n). **Space:** O(n).

### 49. Title case

```js
function titleCase(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  const result = [];

  for (const word of words) {
    result.push(word[0].toUpperCase() + word.slice(1).toLowerCase());
  }

  return result.join(" ");
}
```

**Time:** O(n). **Space:** O(n). Title case lowercases the rest of each word; the previous drill only uppercases the first character.

### 50. Remove extra spaces between words

```js
function normalizeSpaces(sentence) {
  return sentence.trim().split(/\s+/).join(" ");
}
```

**Time:** O(n). **Space:** O(n).

## Complexity recap

| Family | Time | Space |
| --- | --- | --- |
| Access or length | O(1) | O(1) |
| Insert, delete, replace | O(n) | O(n) |
| Find or count | O(n · m) worst case | O(1) |
| Reverse | O(n) | O(n) |
| Case conversion | O(n) | O(n) |
| Split and join | O(n) | O(n) |
| Palindrome | O(n) | O(1) |
| Anagram | O(n) | O(k) |

> [!WARNING]
> Building a result with `result += character` inside a loop is usually optimized into a rope by modern engines, but the safe interview answer is to push into an array and call `join("")` once. State the O(n) copy cost either way.

## Key takeaways

- Strings are immutable: every edit allocates a new string.
- Fix the index contract first: inclusive start, exclusive end.
- Use `for...of` or `[...value]` when Unicode correctness matters.
- Palindrome is two pointers; anagram is frequency counting.
- Always name the cost of the copy, not just the number of loop iterations.
