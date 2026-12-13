---
title: Star and number patterns
summary: Twenty-five nested-loop drills that turn row bounds, column bounds, spacing, and index math into automatic habits, with JavaScript code and expected output for every pattern.
difficulty: beginner
catalogTracks: [software-engineering-core]
tags: [dsa, loops, nested-loops, pattern-printing, index-math, dry-run]
objectives:
  - Derive a row bound and a column bound from the output shape
  - Choose between star counts, space counts, and mirror loops
  - Write nested loops without off-by-one errors
  - Trace a pattern by writing the row, column, and value table
---

## Why this matters in production

Pattern printing looks like a classroom exercise, but it trains the exact skill that shows up in grid rendering, report generation, matrix traversal, and pagination: turning a visual structure into two integer bounds. A developer who can write a centered pyramid from scratch can reason about a table renderer, a calendar grid, or a batched pagination response without guessing at the boundaries.

The rules are small: the outer loop owns the row, the inner loop owns the column, and every printed character is a function of `(row, column, n)`. Once you see a pattern that way, 25 drills collapse into three families: rectangles, triangles, and pyramids.

## Mental model

```mermaid title="From shape to bounds"
flowchart TD
  Shape[Look at the output] --> Rows[Count the rows: outer bound]
  Rows --> Line[For one row, count characters: inner bound]
  Line --> Kind{What changes per row}
  Kind -->|Stars only| Triangle[Row i prints i stars]
  Kind -->|Spaces then stars| Pyramid[Where to align: n - i - 1 spaces]
  Kind -->|Numbers| Number[What value: j, i, or a running counter]
  Kind -->|Mirror| Mirror[Two inner loops: ascending then descending]
```

| Family | Outer loop | Inner pattern |
| --- | --- | --- |
| Rectangle | `i = 0..n-1` | exactly `n` columns |
| Increasing triangle | `i = 1..n` | `i` columns |
| Right-aligned triangle | `i = 0..n-1` | `n - i - 1` spaces, then `i + 1` stars |
| Centered pyramid | `i = 0..n-1` | `n - i - 1` spaces, then `2i + 1` stars |
| Number triangle | `i = 1..n` | print `j` or `i`, not both |
| Palindrome row | `i = 1..n` | spaces, `1..i`, then `i-1..1` |

> [!INFO]
> Before typing code, write the row table. For `n = 5`, list the row number, the number of spaces, and the number of stars. If the table is correct, the loops are mechanical.

> [!WARNING]
> The most common bug is mixing 0-indexed and 1-indexed loops inside the same pattern. Pick one convention per row function and keep it until the pattern is finished.

## Rectangles and straight lines

### 1. Single star

```js tab="Code" group="p01" groupTitle="Pattern 1: single star"
console.log("*");
```

```text tab="Output" group="p01"
*
```

### 2. Four stars

```js tab="Code" group="p02" groupTitle="Pattern 2: four stars"
console.log("****");
```

```text tab="Output" group="p02"
****
```

### 3. `n` stars on one line

```js tab="Code" group="p03" groupTitle="Pattern 3: n stars on one line"
const n = 5;
console.log("*".repeat(n));
```

```text tab="Output (n = 5)" group="p03"
*****
```

### 4. Square of stars

```js tab="Code" group="p04" groupTitle="Pattern 4: n x n square"
const n = 5;
for (let row = 0; row < n; row++) {
  console.log("*".repeat(n));
}
```

```text tab="Output (n = 5)" group="p04"
*****
*****
*****
*****
*****
```

## Triangles

### 5. Increasing triangle

```js tab="Code" group="p05" groupTitle="Pattern 5: increasing triangle"
const n = 5;
for (let row = 1; row <= n; row++) {
  console.log("*".repeat(row));
}
```

```text tab="Output (n = 5)" group="p05"
*
**
***
****
*****
```

### 6. Right-aligned triangle

```js tab="Code" group="p06" groupTitle="Pattern 6: right-aligned triangle"
const n = 5;
for (let row = 1; row <= n; row++) {
  const spaces = " ".repeat(n - row);
  console.log(spaces + "*".repeat(row));
}
```

```text tab="Output (n = 5)" group="p06"
    *
   **
  ***
 ****
*****
```

### 7. Even star counts

```js tab="Code" group="p07" groupTitle="Pattern 7: even star counts"
const n = 5;
for (let row = 1; row <= n; row++) {
  console.log("*".repeat(2 * row));
}
```

```text tab="Output (n = 5)" group="p07"
**
****
******
********
**********
```

### 8. Odd star counts

```js tab="Code" group="p08" groupTitle="Pattern 8: odd star counts"
const n = 5;
for (let row = 0; row < n; row++) {
  console.log("*".repeat(2 * row + 1));
}
```

```text tab="Output (n = 5)" group="p08"
*
***
*****
*******
*********
```

## Pyramids

### 9. Centered pyramid

```js tab="Code" group="p09" groupTitle="Pattern 9: centered pyramid"
const n = 5;
for (let row = 0; row < n; row++) {
  const spaces = " ".repeat(n - row - 1);
  const stars = "*".repeat(2 * row + 1);
  console.log(spaces + stars);
}
```

```text tab="Output (n = 5)" group="p09"
    *
   ***
  *****
 *******
*********
```

### 10. Stars and spaces alternating

```js tab="Code" group="p10" groupTitle="Pattern 10: stars with gaps"
const n = 5;
for (let row = 0; row < n; row++) {
  const leading = " ".repeat(n - row - 1);
  let line = "";
  for (let column = 0; column <= 2 * row; column++) {
    line += column % 2 === 0 ? "*" : " ";
  }
  console.log(leading + line);
}
```

```text tab="Output (n = 5)" group="p10"
    *
   * *
  * * *
 * * * *
* * * * *
```

## Number patterns

### 11. Increasing numbers

```js tab="Code" group="p11" groupTitle="Pattern 11: 1, 12, 123"
const n = 5;
for (let row = 1; row <= n; row++) {
  let line = "";
  for (let column = 1; column <= row; column++) line += column;
  console.log(line);
}
```

```text tab="Output (n = 5)" group="p11"
1
12
123
1234
12345
```

### 12. Repeated row number

```js tab="Code" group="p12" groupTitle="Pattern 12: 1, 22, 333"
const n = 5;
for (let row = 1; row <= n; row++) {
  console.log(String(row).repeat(row));
}
```

```text tab="Output (n = 5)" group="p12"
1
22
333
4444
55555
```

### 13. Floyd's triangle

```js tab="Code" group="p13" groupTitle="Pattern 13: continuous counter"
const rows = 5;
let next = 1;
for (let row = 1; row <= rows; row++) {
  const line = [];
  for (let column = 1; column <= row; column++) line.push(next++);
  console.log(line.join(" "));
}
```

```text tab="Output (rows = 5)" group="p13"
1
2 3
4 5 6
7 8 9 10
11 12 13 14 15
```

### 14. Digits modulo 10

```js tab="Code" group="p14" groupTitle="Pattern 14: wrap the counter at 10"
const rows = 7;
let next = 1;
for (let row = 1; row <= rows; row++) {
  const line = [];
  for (let column = 1; column <= row; column++) line.push(next++ % 10);
  console.log(line.join(" "));
}
```

```text tab="Output (rows = 7)" group="p14"
1
2 3
4 5 6
7 8 9 0
1 2 3 4 5
6 7 8 9 0 1
2 3 4 5 6 7 8
```

### 15. Alternating parity grid

```js tab="Code" group="p15" groupTitle="Pattern 15: 0/1 parity"
const rows = 5;
for (let row = 1; row <= rows; row++) {
  const line = [];
  for (let column = 1; column <= row; column++) {
    line.push((row + column + 1) % 2);
  }
  console.log(line.join(" "));
}
```

```text tab="Output (rows = 5)" group="p15"
1
0 1
0 1 0
1 0 1 0
1 0 1 0 1
```

### 20. Number triangle

```js tab="Code" group="p20" groupTitle="Pattern 20: 1 to i without spaces"
const rows = 5;
for (let row = 1; row <= rows; row++) {
  let line = "";
  for (let column = 1; column <= row; column++) line += column;
  console.log(line);
}
```

```text tab="Output (rows = 5)" group="p20"
1
12
123
1234
12345
```

### 21. Palindromic number pyramid

```js tab="Code" group="p21" groupTitle="Pattern 21: 1, 121, 12321"
const rows = 5;
for (let row = 1; row <= rows; row++) {
  const spaces = " ".repeat(rows - row);
  let line = "";
  for (let value = 1; value <= row; value++) line += value;
  for (let value = row - 1; value >= 1; value--) line += value;
  console.log(spaces + line);
}
```

```text tab="Output (rows = 5)" group="p21"
    1
   121
  12321
 1234321
123454321
```

## Alphabet patterns

### 16. Continuous alphabet

```js tab="Code" group="p16" groupTitle="Pattern 16: A to O"
const rows = 5;
let code = "A".charCodeAt(0);
for (let row = 1; row <= rows; row++) {
  const line = [];
  for (let column = 1; column <= row; column++) {
    line.push(String.fromCharCode(code++));
  }
  console.log(line.join(" "));
}
```

```text tab="Output (rows = 5)" group="p16"
A
B C
D E F
G H I J
K L M N O
```

### 17. Repeated alphabet per row

```js tab="Code" group="p17" groupTitle="Pattern 17: A, BB, CCC"
const rows = 5;
for (let row = 0; row < rows; row++) {
  const letter = String.fromCharCode("A".charCodeAt(0) + row);
  console.log(Array(row + 1).fill(letter).join(" "));
}
```

```text tab="Output (rows = 5)" group="p17"
A
B B
C C C
D D D D
E E E E E
```

### 18. Increasing alphabet per row

```js tab="Code" group="p18" groupTitle="Pattern 18: A, AB, ABC"
const rows = 5;
for (let row = 0; row < rows; row++) {
  const line = [];
  for (let column = 0; column <= row; column++) {
    line.push(String.fromCharCode("A".charCodeAt(0) + column));
  }
  console.log(line.join(" "));
}
```

```text tab="Output (rows = 5)" group="p18"
A
A B
A B C
A B C D
A B C D E
```

### 19. Centered alphabet pyramid

```js tab="Code" group="p19" groupTitle="Pattern 19: A to Y"
const rows = 5;
let code = "A".charCodeAt(0);
for (let row = 1; row <= rows; row++) {
  const spaces = " ".repeat(rows - row);
  let line = "";
  for (let column = 1; column <= 2 * row - 1; column++) {
    line += String.fromCharCode(code++);
  }
  console.log(spaces + line);
}
```

```text tab="Output (rows = 5)" group="p19"
    A
   BCD
  EFGHI
 JKLMNOP
QRSTUVWXY
```

## Diamonds

### 22. Half diamond, single peak

```js tab="Code" group="p22" groupTitle="Pattern 22: half diamond"
const rows = 5;
for (let row = 1; row <= rows; row++) console.log("*".repeat(row));
for (let row = rows - 1; row >= 1; row--) console.log("*".repeat(row));
```

```text tab="Output (rows = 5)" group="p22"
*
**
***
****
*****
****
***
**
*
```

### 23. Half diamond, repeated peak

```js tab="Code" group="p23" groupTitle="Pattern 23: repeated peak"
const rows = 5;
for (let row = 1; row <= rows; row++) console.log("*".repeat(row));
for (let row = rows; row >= 1; row--) console.log("*".repeat(row));
```

```text tab="Output (rows = 5)" group="p23"
*
**
***
****
*****
*****
****
***
**
*
```

### 24. Full centered diamond

```js tab="Code" group="p24" groupTitle="Pattern 24: full diamond"
const rows = 5;
for (let row = 1; row <= rows; row++) {
  console.log(" ".repeat(rows - row) + "*".repeat(2 * row - 1));
}
for (let row = rows - 1; row >= 1; row--) {
  console.log(" ".repeat(rows - row) + "*".repeat(2 * row - 1));
}
```

```text tab="Output (rows = 5)" group="p24"
    *
   ***
  *****
 *******
*********
 *******
  *****
   ***
    *
```

### 25. Reverse-start palindrome pyramid

```js tab="Code" group="p25" groupTitle="Pattern 25: 5, 545, 54345"
const rows = 5;
for (let row = 1; row <= rows; row++) {
  const spaces = " ".repeat(rows - row);
  let line = "";
  for (let value = rows; value > rows - row; value--) line += value;
  for (let value = rows - row + 2; value <= rows; value++) line += value;
  console.log(spaces + line);
}
```

```text tab="Output (rows = 5)" group="p25"
    5
   545
  54345
 5432345
543212345
```

## Complexity derivation

Every pattern above prints a fixed number of characters per row, so the work is the total output size, not the number of loops.

| Pattern family | Characters printed | Time | Extra space |
| --- | --- | --- | --- |
| Rectangle | `n²` | `O(n²)` | `O(n)` for one row |
| Triangle | `n(n+1)/2` | `O(n²)` | `O(n)` for one row |
| Pyramid | `n²` | `O(n²)` | `O(n)` for one row |
| Diamond | `2n² - 1` | `O(n²)` | `O(n)` for one row |
| Single string with `repeat` | `n` per row | `O(n²)` total | `O(n)` |

The loops are not the bottleneck; the output is. If the destination is a terminal or a response body, the output size is the real cost.

## Production notes

- Build each row into a string and print once; per-character console writes are slow in real terminals and tests.
- Use `Array(n).fill(...)` and `repeat` for fixed runs, but keep the loop when the value depends on the index.
- In a grid renderer, separate row count, column count, and cell value into three functions.
- Never print unbounded patterns from a request parameter; bound `n` before the loop.

## Bottlenecks

- Mixing 0-indexed and 1-indexed bounds in the same row function.
- Recomputing `" ".repeat(...)` inside the inner loop instead of once per row.
- Printing character by character to a real stream.
- Forgetting that JavaScript strings are immutable, so `line += char` is a copy.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| String `repeat` | Short and readable | Less explicit index practice |
| Nested loops | Full control over every cell | More off-by-one risk |
| Build row then join | Fewer writes | One temporary array per row |
| Direct `console.log` per row | Simple | Still one write per row |

## Common mistakes

- Using `row <= n` with a zero-based row and printing one extra row.
- Giving the space loop `i + 1` spaces instead of `n - i - 1`.
- Forgetting the peak row in a half diamond.
- Resetting a running counter between rows in Floyd's triangle.
- Using `char` arithmetic without converting back with `String.fromCharCode`.

## Signals to verify

- You can write the row/space/star table before writing the code.
- You can invert a pyramid into a diamond without copying the loops blindly.
- You can explain why the total cost is `O(n²)` even when each row is `O(n)`.
- You can convert a pattern to a row-builder function that returns strings.

## Key takeaways

- Every pattern is a row function plus an outer loop.
- Space alignment is the only real difficulty; count it once per row.
- Number and alphabet patterns are the same loops with a different value function.
- Diamonds are two pyramids with one shared peak row.
- If the output is `n²`, the time is `O(n²)` regardless of how the loops look.

## Next

Learn to derive the cost of the loops you just wrote in [Time-complexity cheat sheet](/topics/time-complexity-cheatsheet).
