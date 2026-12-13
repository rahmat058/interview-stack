---
lesson: space-complexity-patterns
---

## Which statement about auxiliary space is correct?

**Difficulty:** beginner
**Tags:** space-complexity, auxiliary, definitions

**Options**
- [x] It excludes the input and includes extra structures and the call stack.
- [ ] It includes the input array but excludes recursion.
- [ ] It counts only arrays, not maps or sets.
- [ ] It is always the same as the output size.

**Short answer**
Auxiliary space is the extra memory beyond the input, including allocated structures and active stack frames.

**Detailed answer**
The input is already owned by the caller, so auxiliary space measures what the algorithm adds. A `Set` of `n` values, a `n × m` table, and `n` active frames all count. Output is included only when the convention says “total space”. State the convention explicitly, because two engineers can otherwise report different numbers for the same code.

**Follow-up questions**
1. Is the returned array auxiliary space?
2. How does recursion depth appear in the analysis?
3. Why can peak live memory be lower than total allocations?

**Common mistakes**
- Counting the input as auxiliary.
- Ignoring the call stack.
- Forgetting to state whether output is included.

---

## What is the space complexity of naive Fibonacci?

**Difficulty:** intermediate
**Tags:** recursion, stack-depth, fibonacci

**Options**
- [x] O(n) stack space, even though the time is exponential.
- [ ] O(2^n) stack space, because there are exponentially many calls.
- [ ] O(1) space, because it stores no array.
- [ ] O(n²) space, because every call allocates twice.

**Short answer**
The call tree is large, but only one depth-first path is live, so the stack is `O(n)`.

**Detailed answer**
The recursion follows `fib(n-1)` to the base case before it evaluates `fib(n-2)`. At any moment the stack holds one path of length `n`. The exponential number of calls is spread over time, not over live memory. Memoization adds an `O(n)` table.

**Follow-up questions**
1. What is the recursion depth of merge sort?
2. How would an explicit stack change the bound?
3. When does a recursion tree hold more than one path?

**Common mistakes**
- Equating the number of calls with the stack size.
- Calling recursion `O(1)` because there is no array.
- Forgetting the memo table after optimization.

---

## What does BFS store in a balanced binary tree?

**Difficulty:** intermediate
**Tags:** bfs, tree, queue, space

**Options**
- [x] O(w), where w is the maximum width of a level.
- [ ] O(h), where h is the height.
- [ ] O(1), because the queue processes one node.
- [ ] O(n²), because every node is visited.

**Short answer**
BFS holds the frontier level, so its peak queue size is the maximum level width.

**Detailed answer**
For a balanced binary tree the last level has about `n/2` nodes, so BFS can hold `O(n)` nodes even though the height is `O(log n)`. DFS holds one root-to-leaf path, `O(h)`. The better choice depends on the tree shape and the question, not on a universal rule.

**Follow-up questions**
1. When is DFS the lower-memory choice?
2. What is the peak queue size of a skewed tree?
3. How would you process levels without storing the whole level?

**Common mistakes**
- Assuming BFS always uses less memory than DFS.
- Confusing height with width.
- Forgetting that the queue holds the whole frontier.

---

## What is the space cost of generating all subsets and keeping the output?

**Difficulty:** advanced
**Tags:** subsets, backtracking, output-space

**Options**
- [x] O(n × 2^n), because there are 2^n subsets of average length n/2.
- [ ] O(n), because the recursion depth is n.
- [ ] O(2^n), because there are 2^n subsets.
- [ ] O(n²), because each subset is copied.

**Short answer**
The output dominates: `2^n` subsets with average length `n/2` is `O(n × 2^n)`.

**Detailed answer**
Without the output, the active state is the path plus the recursion depth, `O(n)`. When every subset is materialized, each copy costs its length. The average length of a subset of an `n`-element set is `n/2`, so the total output is `Θ(n × 2^n)`. Permutations follow the same pattern: `O(n × n!)`.

**Follow-up questions**
1. How would you enumerate subsets without storing them?
2. What is the output cost for permutations?
3. When is the output excluded from the space bound?

**Common mistakes**
- Counting only `2^n` and ignoring the copies.
- Calling backtracking `O(n)` while storing every answer.
- Forgetting the path copy at each leaf.
