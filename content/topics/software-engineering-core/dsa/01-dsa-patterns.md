---
title: DSA patterns for interviews
summary: A pattern-first tour of arrays, hashing, two pointers, sliding window, binary search, recursion, graphs, heaps, tries, union-find, and dynamic programming.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [dsa, algorithms, arrays, graphs, dynamic-programming, interview]
objectives:
  - Recognize the data structure a problem is asking for
  - Apply the common interview patterns under time pressure
  - Analyze time and space complexity
  - Avoid the classic off-by-one and duplicate-handling bugs
---

## Overview

Interview DSA is less about memorizing solutions and more about recognizing patterns. Most problems reduce to a small set: hash map lookup, two pointers, sliding window, binary search, BFS/DFS, heap, trie, union-find, or dynamic programming.

```mermaid title="Choosing a pattern"
flowchart TD
  Start[Read the problem] --> Sorted{Input sorted}
  Sorted -->|yes| Two[Two pointers or binary search]
  Sorted -->|no| Lookup{Need fast lookups}
  Lookup -->|yes| Hash[Hash map or set]
  Lookup -->|no| Window{Contiguous subarray or substring}
  Window -->|yes| Slide[Sliding window]
  Window -->|no| Graph{Relationships or paths}
  Graph -->|yes| BFS[Graph BFS or DFS]
  Graph -->|no| Opt{Optimal substructure}
  Opt -->|yes| DP[Dynamic programming]
  Opt -->|no| Heap[Heap or greedy]
```

## Core patterns

| Pattern | Use when | Complexity |
| --- | --- | --- |
| Hash map/set | Need membership or counts | O(n) time, O(n) space |
| Two pointers | Sorted array, pair sums, palindromes | O(n) |
| Sliding window | Longest/shortest subarray with a condition | O(n) |
| Binary search | Sorted data or monotonic predicate | O(log n) |
| BFS | Shortest path in an unweighted graph | O(V + E) |
| DFS | Components, cycles, backtracking | O(V + E) |
| Heap | Top-k, streaming median | O(n log k) |
| Trie | Prefix search and autocomplete | O(length) |
| Union-find | Connectivity and cycle detection | Near O(1) |
| DP | Overlapping subproblems and optimal substructure | Problem-specific |

## Sliding window

```ts title="algorithms/longest-unique-substring.ts"
export function longestUniqueSubstring(text: string): number {
  const lastSeen = new Map<string, number>();
  let left = 0;
  let best = 0;

  for (let right = 0; right < text.length; right += 1) {
    const char = text[right];
    const previous = lastSeen.get(char);
    if (previous !== undefined && previous >= left) {
      left = previous + 1;
    }
    lastSeen.set(char, right);
    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

Track the window invariant explicitly. Most bugs come from moving `left` incorrectly or forgetting to update the best answer.

## BFS

```ts title="algorithms/shortest-path.ts"
export function shortestPath(graph: Map<string, string[]>, start: string, goal: string) {
  const queue = [[start, 0]] as Array<[string, number]>;
  const visited = new Set([start]);

  while (queue.length) {
    const [node, distance] = queue.shift()!;
    if (node === goal) return distance;
    for (const next of graph.get(node) ?? []) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push([next, distance + 1]);
    }
  }

  return -1;
}
```

BFS gives the shortest path when every edge has the same cost. For weighted graphs, use Dijkstra with a heap.

## Trees, heaps, and tries

- **Binary tree traversal** — preorder, inorder, postorder, level order. Inorder on a BST yields sorted values.
- **Heap** — maintain the k largest or smallest elements without sorting everything.
- **Trie** — store characters by prefix; excellent for autocomplete and word search.
- **Union-find** — union by rank plus path compression makes connectivity checks nearly constant time.

## Dynamic programming

1. Define the state.
2. Write the recurrence.
3. Choose the base cases.
4. Decide top-down memoization or bottom-up tabulation.
5. Reduce space if only the previous row matters.

Common forms: knapsack, longest common subsequence, edit distance, coin change, and grid paths.

## Complexity and communication

State time and space complexity for every answer. Clarify constraints first: input size, sortedness, duplicates, and whether values fit in memory. A brute force followed by an optimization is often the best interview narrative.

## Common mistakes

- Mutating the input when the interviewer expects it unchanged.
- Off-by-one errors in binary search boundaries.
- Forgetting to mark visited nodes in graph traversal.
- Recomputing overlapping subproblems without memoization.
- Choosing a heap when a full sort is simpler and fast enough.

## Key takeaways

- Identify the pattern before writing code.
- State the invariant for sliding window and binary search.
- Use BFS for unweighted shortest paths and Dijkstra for weighted ones.
- Explain complexity and trade-offs out loud.

## Next

Read [SQL query patterns](/topics/sql-query-patterns) for the database side of interviews.
