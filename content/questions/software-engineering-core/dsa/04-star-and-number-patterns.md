---
lesson: star-and-number-patterns
---

## For a centered pyramid with n rows, how many leading spaces does row i have (0-indexed)?

**Difficulty:** beginner
**Tags:** loops, pattern-printing, index-math

**Options**
- [x] n - i - 1
- [ ] i
- [ ] n - i
- [ ] 2 * i + 1

**Short answer**
The first row needs `n - 1` spaces and the last row needs zero, so the count is `n - i - 1`.

**Detailed answer**
The star count is `2i + 1`; the width of the base is `2n - 1`. To center row `i`, the remaining width is `(2n - 1) - (2i + 1) = 2(n - i - 1)`, split evenly into `n - i - 1` spaces on each side. Printing the left half is enough.

**Follow-up questions**
1. How many spaces does a full diamond need on the lower half?
2. What changes if rows are 1-indexed?
3. How would you compute the star count from the row width?

**Common mistakes**
- Using `n - i` and shifting the pyramid one column right.
- Mixing 0-indexed and 1-indexed rows.
- Forgetting that the base width is `2n - 1`.

---

## Floyd's triangle uses a running counter. What is the bug if the counter resets on every row?

**Difficulty:** beginner
**Tags:** loops, counters, pattern-printing

**Options**
- [x] Every row prints 1..i instead of continuing the sequence across rows.
- [ ] The rows become wider than the input.
- [ ] The pattern prints spaces instead of numbers.
- [ ] The loop never terminates.

**Short answer**
Resetting the counter turns the continuous sequence into the ordinary number triangle.

**Detailed answer**
Floyd's triangle depends on a counter that persists across rows: `1`, then `2 3`, then `4 5 6`. If the counter is initialized inside the outer loop, each row restarts at 1 and the output is `1`, `1 2`, `1 2 3`. The loop still terminates; only the value function changes.

**Follow-up questions**
1. Where should the counter be declared?
2. How does the modulo-10 variant change the output?
3. What is the total number of values printed after `n` rows?

**Common mistakes**
- Declaring the counter inside the row loop.
- Incrementing after the inner loop instead of after each print.
- Forgetting to reset the counter between separate test cases.

---

## What is the total cost of printing an n×n square of stars?

**Difficulty:** beginner
**Tags:** loops, output-size, complexity

**Options**
- [x] O(n²), because the program produces n² characters.
- [ ] O(n), because there are only two loops.
- [ ] O(log n), because the rows are independent.
- [ ] O(1), because each row has a fixed width.

**Short answer**
The output size is `n²`, so the work is `O(n²)` even if the loops look simple.

**Detailed answer**
Each of the `n` rows prints `n` characters. The total number of printed characters is `n²`, and the loop body runs `n²` times. When the output itself is that large, no loop restructuring can make the total sub-quadratic.

**Follow-up questions**
1. What is the output size of a triangle?
2. Why can `"*".repeat(n)` still be `O(n)` per row?
3. When would streaming the output change the memory cost?

**Common mistakes**
- Counting loops instead of printed characters.
- Calling the pattern `O(n)` because the outer loop is linear.
- Ignoring the cost of per-character writes.
