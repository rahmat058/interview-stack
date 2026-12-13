---
title: Pattern identification
summary: Decision trees, keyword triggers, and brute-force signals for 15 interview paradigms, so an unseen prompt becomes a named pattern and a stated complexity before any code is written.
difficulty: advanced
catalogTracks: [software-engineering-core]
tags: [dsa, pattern-identification, decision-tree, interview, two-pointers, sliding-window, graph, dynamic-programming, greedy]
covers: [graphs-bfs-and-dfs, topological-sort, dijkstras-shortest-path, union-find, dynamic-programming, greedy]
objectives:
  - Diagnose a problem from its constraints and keywords
  - Choose between two pointers, windows, prefix sums, and binary search
  - Separate BFS, DFS, Dijkstra, topological sort, and union-find
  - Decide between greedy, divide and conquer, and DP
---

## Why this matters in production

The expensive part of an unseen problem is the first five minutes. The candidate who starts typing before naming a pattern often writes a correct but quadratic solution to a problem that asked for a heap. The same failure appears in production design reviews: a “top ten” endpoint implemented with a full sort per request, or a dependency check implemented with repeated graph scans instead of one topological pass.

Pattern identification is a decision procedure. Read the constraint, read the requested operation, match a trigger, and state the pattern and cost out loud. Only then write code.

## Mental model

```mermaid title="First-pass diagnosis"
flowchart TD
  Start[Read constraints and output] --> Contiguous{Contiguous subarray or substring}
  Contiguous -->|yes| Window[Sliding window or prefix sum]
  Contiguous -->|no| Sorted{Sorted or monotonic}
  Sorted -->|yes| Two[Two pointers or binary search]
  Sorted -->|no| Lookup{Need fast lookup or counts}
  Lookup -->|yes| Hash[Map or Set]
  Lookup -->|no| Relations{Relationships or paths}
  Relations -->|yes| Graph[BFS, DFS, Dijkstra, topo, DSU]
  Relations -->|no| Choices{All valid answers}
  Choices -->|yes| Backtrack[Backtracking]
  Choices -->|no| Optimize{Optimal substructure with repeated states}
  Optimize -->|yes| DP[Dynamic programming]
  Optimize -->|no| Greedy[Greedy or sort]
```

> [!INFO]
> State the pattern before the code: “This is a variable sliding window because the prompt asks for the longest contiguous substring with a condition. O(n) time, O(k) space.” The sentence itself is half the interview signal.

## Keyword triggers

Start with the clue in the prompt, not the data structure you like. This lookup is the fastest first pass; the sections below explain the rule, the tool, and the failure mode behind each pattern.

| Keywords / Clues | DSA Pattern |
| --- | --- |
| Sorted array + pair sum + target | Two pointers |
| Subarray + fixed size `k` + max/min sum | Fixed sliding window |
| Array + max sum + contiguous subarray | Kadane's algorithm |
| Subarray + count + sum = `k` + negatives allowed | Prefix sum + HashMap |
| Next/previous + greater/smaller element + nearest | Monotonic stack |
| Sorted array + first/last occurrence + target | Boundary binary search |
| Unweighted graph + shortest path + minimum edges | BFS |
| Directed graph + dependency + valid execution order | Topological sort |
| Number stream + running median + repeated queries | Two heaps (min + max) |
| Generate all subsets/permutations + list every result | Backtracking |

## Sequence patterns

### Two pointer

- **Core rule:** Sorted pair or triplet sums and both-end comparisons point to opposite ends; in-place dedupe, shift, and merge point to same-direction pointers.
- **Triggers:**
  - Sorted array + pair/triplet + sum or target
  - Palindrome, reverse, or both-end comparison
  - Remove duplicates or modify in place
  - Merge or intersect two sorted arrays
- **Tool:** Opposite-end for targets; same-direction for in-place edits. `O(n)` time, `O(1)` space.
- **Avoid:** Do not force two pointers on unsorted pair sums; use a Map.

### Sliding window

- **Core rule:** Contiguous subarray or substring plus longest, shortest, count, max, min, or average means a window. Fixed when size = k; variable when a condition defines validity.
- **Triggers:**
  - Contiguous subarray or substring
  - Longest / shortest / count / max / min / average
  - Fixed size k
  - At most K distinct or a sum condition
- **Tool:** Fixed or variable window in `O(n)`. Kadane for max sum with negatives; prefix sum + Map for exact sum k.
- **Avoid:** Negatives can break window monotonicity; switch to prefix sums or Kadane.

### Map / Set

- **Core rule:** Frequency, existence, dedupe, grouping, or complement lookup means hashing. Replace an inner lookup loop with a seen-map.
- **Triggers:**
  - Count, frequency, or occurrence
  - Fast existence or duplicate check
  - Grouping, such as anagrams
  - Unsorted pair sum: have I seen target - x?
  - Subarray sum = k, using prefix sum + Map
- **Tool:** Map or Set average `O(1)`, worst `O(n)`.
- **Avoid:** Do not use hashing when order or contiguous ranges are the real constraint.

### Binary search

- **Core rule:** A sorted or monotonic search space, or a predicate that flips once, means binary search. Rotated, peak, and mountain arrays also qualify.
- **Triggers:**
  - Sorted array or matrix
  - First or last occurrence
  - Rotated, peak, or mountain array
  - Min/max x such that `isValid(x)` is true
- **Tool:** Binary search on index, on answer, or on a monotonic predicate. `O(log n)`.
- **Avoid:** No random access, such as a linked list or stream, means linear search.

### Sorting

- **Core rule:** General in-place means quick sort; stable, inversions, or linked list means merge sort; guaranteed `O(n log n)` with `O(1)` memory means heap sort.
- **Triggers:**
  - Need stable order or count inversions
  - Sort a linked list
  - Guaranteed worst-case `O(n log n)`
  - Almost sorted or very small n
  - Small integer range or fixed digits
- **Tool:** Quick, merge, heap, insertion, counting, radix, or bucket sort.
- **Avoid:** Avoid bubble and selection sort in interviews.

### Array and subarray decision tree

```mermaid title="Array and subarray diagnosis"
flowchart TD
  Start[Subarray or substring] --> Q1{Contiguous}
  Q1 -->|no| Q2{Pair or triplet plus target}
  Q2 -->|yes| Sorted{Sorted or sortable}
  Sorted -->|yes| TwoPointer[Two pointer, opposite ends]
  Sorted -->|no| SeenMap[Map complement lookup]
  Q2 -->|no| Count{Count or frequency}
  Count -->|yes| Hash[Map or Set]
  Count -->|no| Other[Sort, heap, or DP]
  Q1 -->|yes| Q3{Maximum sum only}
  Q3 -->|yes| Kadane[Kadane]
  Q3 -->|no| Q4{Fixed size k}
  Q4 -->|yes| Fixed[Fixed sliding window]
  Q4 -->|no| Q5{Exact sum or XOR}
  Q5 -->|yes| Prefix[Prefix sum or XOR plus Map]
  Q5 -->|no| Variable[Variable sliding window]
```

## Structure patterns

### Stack

- **Core rule:** Nearest, previous, or next greater/smaller, matching pairs, or expression evaluation means a stack, often monotonic.
- **Triggers:**
  - Balanced parentheses or pair matching
  - Next / previous greater or smaller
  - Largest rectangle or histogram span
  - Infix, prefix, or postfix evaluation
  - Brute-force inner loop bounded by the outer index
- **Tool:** Monotonic stack for spans and nearest elements. `O(n)`.
- **Avoid:** If the required order is FIFO, use a queue or deque instead.

### Linked list

- **Core rule:** In-place reversal, cycle or middle detection, k-group work, or an `O(1)` cache design means a linked list, often with fast and slow pointers.
- **Triggers:**
  - Reverse a list or a k-group
  - Cycle or loop detection
  - Middle or n-th node from the end
  - Frequent insert/delete where arrays would shift
  - LRU or LFU cache design
- **Tool:** Fast/slow pointers, dummy heads, and doubly linked list + Map for caches.
- **Avoid:** If random access dominates, an array is simpler.

### Tree

- **Core rule:** Path, depth, height, diameter, subtree, or ancestor means DFS. Level, distance, zigzag, or side view means BFS.
- **Triggers:**
  - Height, depth, diameter, or path sum
  - Subtree match or lowest common ancestor
  - Level order, zigzag, or side view
  - Nodes at distance k
- **Tool:** Recursive DFS with return values; queue-based BFS for level processing.
- **Avoid:** Do not use BFS for root-to-leaf state unless you carry that state explicitly.

### Heap

- **Core rule:** Top-K, k-th, repeatedly extract best, merge k sorted streams, or running median means a heap.
- **Triggers:**
  - Top K or K-th largest/smallest
  - K closest points
  - Repeatedly extract the current min or max
  - Merge k sorted lists
  - Running median from a stream
- **Tool:** Min-heap or max-heap; two heaps for the median. Updates `O(log n)`.
- **Avoid:** Need full sorted order? Sort. `O(1)` lookup? Map. Contiguous range? Sliding window.

### Trie

- **Core rule:** Repeated prefix queries across many strings, autocomplete, or a dictionary on a grid means a trie.
- **Triggers:**
  - Prefix search, `startsWith`, or autocomplete
  - Count words with a prefix
  - Wildcard dictionary
  - Dictionary words on a 2D grid
- **Tool:** Trie + DFS for grid word search. `O(m)` per query, `O(n × m)` space.
- **Avoid:** Exact word lookup only? Set. Single substring match? KMP.

## Paradigm patterns

### Backtracking

- **Core rule:** Multiple choices per step plus a need for all valid answers means backtracking. Prune invalid branches as early as possible.
- **Triggers:**
  - All subsets, combinations, or permutations
  - Print all valid paths
  - N-Queens, Sudoku, or word search
  - Constraint satisfaction
- **Tool:** DFS with choose / explore / unchoose and early pruning.
- **Avoid:** Only count or optimize? Use DP or greedy. Only existence? Use DFS/BFS.

### Divide and conquer

- **Core rule:** Split into independent subproblems, solve recursively, then combine. There are no shared overlapping states.
- **Triggers:**
  - Merge sort or quick select
  - Count inversions
  - Balanced binary recursion
  - Combine results from independent halves
- **Tool:** Write the recurrence and identify the merge cost.
- **Avoid:** Overlapping subproblems point to DP, not divide and conquer.

### Graph

- **Core rule:** Connectivity and unweighted shortest paths mean BFS/DFS. Weighted paths mean Dijkstra or Bellman-Ford. Ordering means topological sort. Dynamic connectivity means DSU.
- **Triggers:**
  - Connected components, islands, or flood fill
  - Shortest path in an unweighted graph or grid
  - Weighted edges, non-negative or negative
  - Prerequisites or course schedule
  - Cycle detection or dynamic connectivity
- **Tool:** Adjacency list `O(V + E)`; BFS, DFS, Dijkstra, Bellman-Ford, topological sort, DSU.
- **Avoid:** Do not use Dijkstra with negative weights; use Bellman-Ford.

### Dynamic programming

- **Core rule:** Define a state. If the same state repeats and optimal substructure holds, use DP. The state variables choose the DP type.
- **Triggers:**
  - Overlapping subproblems + optimal substructure
  - Count ways, min, or max across choices
  - State over index, capacity, range, grid, two sequences, tree, or bitmask
  - The recurrence keeps solving the same state
- **Tool:** Memoization or tabulation; keep only the dimensions the transition needs.
- **Avoid:** No repeated state means recursion or divide and conquer. A choice never revisited means greedy.

### Greedy

- **Core rule:** A locally optimal, irrevocable choice leads to the global optimum. Prove the choice property or test it against DP.
- **Triggers:**
  - Activity selection or non-overlapping intervals
  - Minimum removals or minimum platforms
  - Job scheduling with deadlines
  - Jump Game or Huffman coding
  - Sort first, then pick the best available
- **Tool:** Sort + scan. Exchange-argument proof. Often `O(n log n)`.
- **Avoid:** If a local choice can block a better global answer, use DP.

### Graph decision table

| Requirement | Tool | Cost |
| --- | --- | --- |
| Connected components, islands, flood fill | BFS or DFS | `O(V + E)` |
| Fewest edges in an unweighted graph | BFS | `O(V + E)` |
| Any path, cycle, or component | DFS | `O(V + E)` |
| Non-negative weighted shortest path | Dijkstra + heap | `O((V + E) log V)` |
| Negative edges or negative-cycle detection | Bellman-Ford | `O(V · E)` |
| All-pairs shortest path | Floyd-Warshall | `O(V³)` |
| Prerequisites, build order | Topological sort | `O(V + E)` |
| Dynamic connectivity, duplicate merge | Union-find | near `O(1)` per op |

### DP diagnostic

1. Can the problem be defined by a state? If no, it is not DP.
2. Does the same state get solved more than once? If no, recursion or divide and conquer.
3. What are the state variables?

| State | DP type | Classic problems |
| --- | --- | --- |
| `i` | Linear DP | Climbing Stairs, House Robber, LIS |
| `(index, capacity)` | Knapsack DP | 0/1 Knapsack, Coin Change, Subset Sum |
| `(left, right)` | Interval DP | Matrix Chain, Burst Balloons, Palindrome Partitioning |
| `(row, column)` | Grid DP | Unique Paths, Minimum Path Sum |
| `(i, j)` | Sequence DP | LCS, Edit Distance, Wildcard Matching |
| `(node)` | Tree DP | House Robber III, Tree Diameter |
| `(bitmask)` | Bitmask DP | TSP, Assignment Problem (`n ≤ 20`) |

> [!WARNING]
> The most expensive misdiagnosis is treating a DP problem as greedy. If a local choice can block a better global answer, greedy fails. Test a small counterexample before committing to the greedy proof.

### Searching decision tree

```mermaid title="Searching diagnosis"
flowchart TD
  Start[Search or min/max question] --> Sorted{Sorted or monotonic}
  Sorted -->|yes| Index[Binary search on index]
  Sorted -->|no| Predicate{Is there a monotonic predicate}
  Predicate -->|yes| Answer[Binary search on the answer]
  Predicate -->|no| Hash{Need exact membership}
  Hash -->|yes| Map[Map or Set]
  Hash -->|no| Linear[Linear scan or sort first]
```

## Brute-force signals

| Brute-force shape | Likely pattern | Why |
| --- | --- | --- |
| Every pair `(i, j)` | Two pointers or hashing | Remove the inner pair scan |
| Every subarray `[i, j]` | Sliding window or prefix sum | Maintain incremental state |
| Recomputing a prefix or suffix | Prefix/suffix arrays | Precompute once |
| Searching a monotonic answer | Binary search on answer | The predicate flips once |
| Repeated min/max extraction | Heap | Partial order is enough |
| Repeated subtree work | Tree DP or memoization | Cache by node |
| Trying every subset or permutation | Backtracking | Output-bound by definition |
| Re-solving the same state | DP | Cache the state, not the call path |
| Repeated component merges | Union-find | Dynamic connectivity |

## Production notes

- The pattern names are a shared vocabulary in design reviews, not just interviews.
- Name the constraint that justifies the pattern; “use a heap” without “we need top-k from a stream” is cargo cult.
- If two patterns fit, state both and choose by the operation you do most.
- The input bound is part of the diagnosis: `n ≤ 20` opens exponential options; `n = 10^6` closes them.
- Write the invariant after naming the pattern; it prevents the implementation from drifting.

## Bottlenecks

- Starting to code before naming the pattern.
- Choosing a pattern from a keyword without checking the constraint.
- Using a sliding window with negative numbers and a sum condition.
- Using Dijkstra with negative edges.
- Using greedy without a proof or a counterexample check.
- Using backtracking when only a count or an optimum is required.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Pattern-first diagnosis | Faster, explainable solution | Slower first minute |
| Hash map | `O(1)` average lookup | Memory and collisions |
| Sorting first | Enables two pointers and binary search | `O(n log n)` |
| Heap | `O(log n)` updates | No full order |
| DP | Correct on overlapping states | Table memory |
| Greedy | Simple and fast | Requires a proof |

## Common mistakes

- Memorizing pattern names without their triggers.
- Ignoring “contiguous” in a sliding-window problem.
- Forcing two pointers onto unsorted data.
- Treating a rotated array as unsorted for binary search.
- Using BFS for a weighted shortest path.
- Claiming a greedy proof without an exchange argument.

## Signals to verify

- You can name the pattern from the prompt in under a minute.
- You can state the trigger and the complexity in one sentence.
- You can distinguish DP from divide and conquer by repeated states.
- You can choose the graph algorithm from the edge weights and the required output.
- You can find a counterexample to a greedy choice before committing.

## Key takeaways

- Diagnose before you code.
- Contiguity, sortedness, monotonicity, and graph shape are the strongest signals.
- The constraint often chooses the complexity class.
- Two patterns can fit; state both and decide by the dominant operation.
- A named pattern with an invariant is easier to defend than clever code.

## Next

Return to the [DSA patterns overview](/topics/dsa-patterns) for the production framing, or practice the array and string problems in the [master sheet](/topics/arrays-and-strings-master-sheet).
