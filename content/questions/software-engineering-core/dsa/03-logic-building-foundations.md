---
lesson: logic-building-foundations
---

## A loop prints rows 0..n-1 and an inner loop prints j <= i. What is the total cost?

**Difficulty:** beginner
**Tags:** loops, triangular, complexity

**Options**
- [x] O(n²), because the inner loop runs 1 + 2 + ... + n times.
- [ ] O(n), because the outer loop is linear.
- [ ] O(log n), because the inner bound grows.
- [ ] O(n³), because there are two loops.

**Short answer**
The triangular inner bound sums to `n(n+1)/2`, which is `O(n²)`.

**Detailed answer**
For `i = 0` the inner loop runs once; for `i = n-1` it runs `n` times. The total is the arithmetic series `1 + 2 + ... + n = n(n+1)/2`. The constant factor disappears, leaving `O(n²)`.

**Follow-up questions**
1. What changes if the inner loop runs `2 * i + 1` times?
2. How would you prove the sum without the closed form?
3. What is the cost if the inner loop runs a constant 11 times?

**Common mistakes**
- Calling any nested loop `O(n³)`.
- Forgetting that the inner bound is not always `n`.
- Treating the triangular sum as linear.

---

## What must every recursive function have?

**Difficulty:** beginner
**Tags:** recursion, base-case, call-stack

**Options**
- [x] A base case and a recursive call on a strictly smaller input.
- [ ] Two recursive calls and a memo table.
- [ ] A global variable that accumulates the answer.
- [ ] A loop that replaces the recursion.

**Short answer**
A base case plus a strictly shrinking subproblem guarantees termination; the combine step produces the answer.

**Detailed answer**
The base case handles the smallest input. The recursive call must move toward that base case, or the stack grows until it overflows. Memoization is an optimization for repeated states, not a requirement. Two calls are common in tree recursion but not universal.

**Follow-up questions**
1. What happens if the recursive argument does not shrink?
2. How do you convert a linear recursion to a loop?
3. When does memoization change the complexity?

**Common mistakes**
- Writing the recursive call without a base case.
- Shrinking the input in only one branch.
- Forgetting to return the recursive result.

---

## In JavaScript, which operation mutates a string in place?

**Difficulty:** beginner
**Tags:** strings, immutability, javascript

**Options**
- [x] None; strings are immutable, so edits require a new string or a character array.
- [ ] Assigning `text[index] = "x"`.
- [ ] Calling `text.push("x")`.
- [ ] Calling `text.reverse()`.

**Short answer**
Strings are immutable in JavaScript; index assignment and array methods do not mutate them.

**Detailed answer**
`text[index]` reads a character, but assigning to it silently fails in non-strict code and throws in strict mode. `push` and `reverse` are array methods, not string methods. To edit efficiently, split into an array of characters, mutate the array, then join.

**Follow-up questions**
1. Why is repeated string concatenation potentially expensive?
2. How would you reverse a string with two pointers?
3. What is the difference between a code unit and a code point?

**Common mistakes**
- Expecting index assignment to mutate the string.
- Calling array methods on a string.
- Ignoring Unicode when counting characters.
