---
title: DSA patterns for interviews
summary: A pattern-first tour of arrays, hashing, two pointers, sliding window, binary search, recursion, graphs, heaps, tries, union-find, and dynamic programming — with the production version of each pattern, naive-versus-optimized code, and the checks that prove an answer is correct.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [dsa, algorithms, arrays, hashing, sliding-window, graphs, dynamic-programming, heap, trie, interview]
objectives:
  - Recognize the data structure a problem is asking for before writing code
  - Apply the common interview patterns under time pressure, with the invariant stated
  - Analyze time and space complexity, including the constants that matter at scale
  - Avoid the classic off-by-one, duplicate-handling, and mutation bugs
---

## Overview

The pattern habit shows up in production, not only in interviews. On `shop.example.com`, search-as-you-type has to answer 6,000 queries per second against a 400,000-SKU catalog. The first implementation filters the whole catalog per keystroke:

```
catalog.filter((sku) => sku.title.startsWith(query))
```

That is 400,000 string comparisons per keystroke, and at 6,000 queries per second the search pod sits at 94 % CPU with a p99 of 380 ms. Replacing the scan with a prefix trie plus a precomputed top-k per node drops the same query to 4 ms. The algorithm was never the hard part; recognizing that "prefix" means "trie" was.

The same recognition applies to three other features on the same product: "trending searches" is a top-k heap problem, "customers also bought" is a graph traversal, and "merge duplicate accounts" is union-find. Interviewers test the same skill in 45 minutes: read the constraints, name the pattern, state the invariant, then write the code.

## The 10-lesson path

This overview is the entry point. The rest of the path turns the pattern map into practice.

| Step | Lesson | What it builds |
| --- | --- | --- |
| 02 | [Learning plan and strategy](/topics/dsa-learning-plan) | The practice loop, notebook, repo, and schedule |
| 03 | [Logic-building foundations](/topics/logic-building-foundations) | Conditionals, loops, recursion, arrays, strings |
| 04 | [Star and number patterns](/topics/star-and-number-patterns) | Nested-loop control and index math |
| 05 | [Time-complexity cheat sheet](/topics/time-complexity-cheatsheet) | Reading loops and recurrences |
| 06 | [25 time-complexity patterns](/topics/time-complexity-patterns) | Worked derivations for real code shapes |
| 07 | [30 space-complexity patterns](/topics/space-complexity-patterns) | Stacks, buffers, and peak live memory |
| 08 | [Arrays and strings master sheet](/topics/arrays-and-strings-master-sheet) | 100 foundation drills and 110 pattern problems |
| 09 | [Quick revision guide](/topics/quick-revision-guide) | 20 core topics, APIs, and templates |
| 10 | [Pattern identification](/topics/pattern-identification) | Decision trees for 15 interview paradigms |

## What patterns solve — and what they do not solve

| Pattern | What it solves | Production example |
| --- | --- | --- |
| Hash map or set | O(1) membership and counts | Deduplication, seen-once checks, session lookup |
| Two pointers | Linear scans over sorted or symmetric data | Merge two sorted feeds, palindrome checks |
| Sliding window | Contiguous-range conditions | Rate windows, longest unique run, moving average |
| Binary search | Monotonic predicates and sorted data | Pagination cursors, version lookup, capacity search |
| BFS | Fewest edges | Shortest path, friend-of-friend, dependency depth |
| DFS and backtracking | Reachability, cycles, enumeration | Category trees, permission inheritance, permutations |
| Heap | Streaming top-k and medians | Trending queries, p99 latency over a window |
| Trie | Prefix structure | Autocomplete, IP routing tables, dictionary filters |
| Union-find | Dynamic connectivity | Duplicate account merge, network partition detection |
| Dynamic programming | Optimal substructure with overlap | Pricing rules, edit distance, allocation plans |

| What it does not solve | Use instead |
| --- | --- |
| A slow query with the right algorithm | An index or a better data model |
| Distributed top-k over shards | Merge per-shard heaps at a coordinator |
| Prefix search over a changing catalog at scale | A search engine such as OpenSearch or a trie in a service |
| Memory-bound data larger than RAM | External sort, streaming, or a disk-backed index |
| Concurrency correctness | Locks, atomics, transactional constraints |
| Approximate membership with deletions | Counting bloom filter or a real set |
| Shortest path with arbitrary weights | Dijkstra with a heap, or Bellman-Ford for negative edges |

> [!INFO]
> Interviews reward the narrative, not the leap. Say the brute force, its complexity, and its bottleneck out loud, then optimize. "Sort first, then two-pointer, O(n log n) time and O(1) extra space" is a stronger answer than silent optimized code with no stated cost.

## How it works

### The pattern map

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

### Sliding window: keep the invariant explicit

Every sliding-window problem has one invariant that must hold after each step, plus one rule for when and how far `left` moves. For "longest substring without repeating characters" the invariant is *the window `[left, right]` contains no duplicate*, and the rule is *move `left` to one past the previous occurrence of the incoming character, but only if that occurrence is inside the window*.

```mermaid title="Sliding window state and decisions"
flowchart LR
  L[left pointer] --> W[Window with no duplicate]
  R[right pointer] --> W
  W --> Seen{Character seen inside window}
  Seen -->|yes| MoveLeft[Move left past previous index]
  Seen -->|no| Grow[Advance right]
  MoveLeft --> Record[Record best length]
  Grow --> Record
  Record --> Next[Next character or finish]
```

The `previous >= left` condition is the whole trick. Without it, a character seen long before the window started would incorrectly pull `left` backwards.

### Binary search: search the predicate, not the array

Two forms cover nearly everything:

- **Find an exact value**: `while (lo <= hi)`, compare the midpoint, shrink one side.
- **Find the first index satisfying a monotonic predicate**: `while (lo < hi)`, always keep the answer inside `[lo, hi]`, and return `lo`.

The second form generalizes to "minimize a capacity such that the system still works" — the shape behind autoscaling thresholds, rate-limit tuning, and batch sizing. Getting the boundary right matters more than the loop, so write the invariant in a comment before the code.

### BFS and DFS

BFS explores by distance, so the first time it reaches a node it has the fewest edges. DFS explores a branch completely, which makes it the tool for cycles, topological order, and backtracking.

- Mark visited **when enqueuing**, not when dequeuing, or the same node can enter the queue many times.
- Use an index pointer instead of `Array.prototype.shift()` on large queues.
- Recursion depth is a real limit: a 100,000-node chain overflows the stack in Node.js at the default size.

### Heaps, tries, and union-find

- **Binary heap** — a complete tree in an array: children of `i` sit at `2i+1` and `2i+2`. `push` and `pop` are O(log n); `peek` is O(1). Top-k keeps a heap of size `k`, giving O(n log k) instead of O(n log n).
- **Trie** — one node per character, with a child map and a word flag. Lookup cost depends on the query length, not the dictionary size, which is why prefix search is its natural fit.
- **Union-find** — `find` with path compression plus `union` by rank makes connectivity checks nearly constant time. It answers "are these connected?" but not "what is the path?".

### Dynamic programming

1. Define the state.
2. Write the recurrence.
3. Choose the base cases.
4. Decide top-down memoization or bottom-up tabulation.
5. Reduce space if only the previous row matters.

Common forms: knapsack, longest common subsequence, edit distance, coin change, and grid paths. If the state has more than two dimensions, look for a greedy formulation or a different decomposition — three-dimensional DP is usually a sign the model is wrong.

## Implementation: naive versus optimized

The three groups below are the same three decisions the audit found in the search service: window scanning, top-k selection, and prefix lookup.

```ts tab="Naive" group="window" groupTitle="Longest substring without repeats"
export function longestUniqueSubstringNaive(text: string): number {
  let best = 0;

  // O(n^2): rebuild a set for every start index.
  for (let start = 0; start < text.length; start += 1) {
    const seen = new Set<string>();
    for (let end = start; end < text.length; end += 1) {
      if (seen.has(text[end])) break;
      seen.add(text[end]);
      best = Math.max(best, end - start + 1);
    }
  }

  return best;
}
```

```ts tab="Optimized" group="window"
export function longestUniqueSubstring(text: string): number {
  const lastSeen = new Map<string, number>();
  let left = 0;
  let best = 0;

  for (let right = 0; right < text.length; right += 1) {
    const char = text[right];
    const previous = lastSeen.get(char);

    // Only jump when the previous occurrence is inside the current window.
    if (previous !== undefined && previous >= left) {
      left = previous + 1;
    }

    lastSeen.set(char, right);
    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

```ts tab="Naive" group="topk" groupTitle="Trending searches with a full sort versus a bounded heap"
export function topKNaive(counts: Map<string, number>, k: number) {
  // O(n log n) and a full copy of every entry, on every refresh.
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([term, hits]) => ({ term, hits }));
}
```

```ts tab="Optimized" group="topk"
export class MinHeap<T> {
  private items: T[] = [];

  constructor(private readonly compare: (a: T, b: T) => number) {}

  get size() {
    return this.items.length;
  }

  peek(): T | undefined {
    return this.items[0];
  }

  push(value: T) {
    this.items.push(value);
    let index = this.items.length - 1;

    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.compare(this.items[index], this.items[parent]) >= 0) break;
      [this.items[index], this.items[parent]] = [this.items[parent], this.items[index]];
      index = parent;
    }
  }

  pop(): T | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (top === undefined || last === undefined || this.items.length === 0) return top;

    this.items[0] = last;
    let index = 0;

    for (;;) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;

      if (left < this.items.length && this.compare(this.items[left], this.items[smallest]) < 0) {
        smallest = left;
      }
      if (right < this.items.length && this.compare(this.items[right], this.items[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === index) break;

      [this.items[index], this.items[smallest]] = [this.items[smallest], this.items[index]];
      index = smallest;
    }

    return top;
  }
}

export function topK(counts: Map<string, number>, k: number) {
  // O(n log k) time, O(k) space: the heap holds only the current best k.
  const heap = new MinHeap<[string, number]>((a, b) => a[1] - b[1]);

  for (const entry of counts.entries()) {
    heap.push(entry);
    if (heap.size > k) heap.pop();
  }

  const result: Array<{ term: string; hits: number }> = [];
  while (heap.size > 0) {
    const [term, hits] = heap.pop()!;
    result.push({ term, hits });
  }

  return result.reverse();
}
```

```ts tab="Naive" group="prefix" groupTitle="Autocomplete: filter the catalog versus walk a trie"
export function suggestNaive(titles: string[], query: string, limit = 10) {
  // O(n * m): every keystroke scans every title.
  return titles.filter((title) => title.toLowerCase().startsWith(query)).slice(0, limit);
}
```

```ts tab="Optimized" group="prefix"
class TrieNode {
  children = new Map<string, TrieNode>();
  isWord = false;
  top: string[] = []; // precomputed suggestions, capped per node
}

export class Trie {
  private readonly root = new TrieNode();

  insert(word: string) {
    let node = this.root;

    for (const char of word) {
      let next = node.children.get(char);
      if (!next) {
        next = new TrieNode();
        node.children.set(char, next);
      }
      // Keep the best few suggestions precomputed for this prefix.
      if (node.top.length < 10 && !node.top.includes(word)) node.top.push(word);
      node = next;
    }

    node.isWord = true;
  }

  suggest(prefix: string, limit = 10): string[] {
    let node = this.root;

    // Cost depends on the prefix length, not on the number of words.
    for (const char of prefix) {
      const next = node.children.get(char);
      if (!next) return [];
      node = next;
    }

    return node.top.slice(0, limit);
  }
}
```

The trie is not free: it costs memory per character and needs a rebuild or a dual-write path when the catalog changes. At 400,000 SKUs with an average title of 40 characters, that is tens of millions of nodes — which is why the production version stores top-k at each node instead of doing a fresh DFS per query.

> [!WARNING]
> `Array.prototype.shift()` on a large queue is O(n) per call, so a BFS that shifts `n` times is O(n²) even though the "algorithm" is O(V + E). Use an index pointer (`let head = 0; queue[head++]`) or a deque. The same trap hides in `splice(0, 1)`, `unshift`, and rebuilding arrays inside a loop.

## Complexity and communication

State time and space complexity for every answer. Clarify constraints first: input size, sortedness, duplicates, and whether values fit in memory. A brute force followed by an optimization is often the best interview narrative.

Useful numbers to have ready:

| Input size | Acceptable complexity | Why |
| --- | --- | --- |
| n ≤ 20 | O(2^n) or O(n!) | Backtracking and permutation enumeration |
| n ≤ 1,000 | O(n²) | Nested loops are fine |
| n ≤ 100,000 | O(n log n) | Sort or heap |
| n ≤ 10,000,000 | O(n) | One or two passes, streaming |
| n beyond memory | O(n) with external sort | Disk or a streaming index |

## Production notes

The same reasoning applies to production code, but the constants matter more. Measure before optimizing, and optimize the path the profiler shows rather than the one that looks clever in review.

- **Measure with production-sized data.** A micro-benchmark on ten rows says nothing about 400,000 rows, allocation pressure, or cache misses.
- **Prefer the readable complexity.** An O(n log n) sort that the team can maintain often beats an O(n) state machine with a subtle bug.
- **Bound the input.** Enforce request limits before the algorithm runs; an unbounded input turns a linear pass into an outage.
- **Watch allocations per request.** New arrays, sets, and closures multiply garbage-collection work under load even when the Big-O is unchanged.
- **State the invariant in code.** A sliding window, binary search bound, or DP state without a comment is a future regression.
- **Respect shared state.** A data structure used across requests or worker threads needs immutability, a lock, or a single owner; an in-place algorithm on shared data is a race.
- **Profile the real runtime.** Use `node --prof`, `perf_hooks`, or a flame graph before replacing a simple structure with a trie or a heap.

## Bottlenecks

- **Quadratic scans.** O(n²) at n = 100,000 is 10^10 comparisons, which is hours, not milliseconds.
- **Hidden array cost.** `shift`, `unshift`, `splice` in the middle, and string concatenation in a loop all turn linear code into quadratic code.
- **Repeated allocation.** A `new Set()` per start index or a new array per keystroke multiplies garbage-collection pressure.
- **Recursion depth.** Node.js and most JVM stacks overflow somewhere around 10,000–20,000 frames.
- **Hash collisions.** A poor hash makes the average case linear; objects and arrays as map keys need care.
- **Memory per node.** A trie with a `Map` per character is heavy; use a plain object or a compressed radix tree when memory matters.
- **Sorting on every request.** Sorting a 400,000-item list per keystroke is the wrong design even though the sort itself is `n log n`.
- **Unbounded memoization.** A memo cache keyed on full input strings grows without limit in a long-running process.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Hash map | O(1) average lookup | O(n) memory, no ordering |
| Sort then two pointers | Simple and predictable | O(n log n) and a copy of the input |
| Sliding window | Linear time | Only works for contiguous ranges |
| Binary search on a predicate | Log time on huge spaces | Needs a monotonic predicate and careful bounds |
| Heap for top-k | O(n log k), streaming | No fully sorted output |
| Full sort for top-k | Simple and simpler to debug | O(n log n) and a full copy |
| Trie | Prefix queries in prefix length | Memory per character, expensive updates |
| Bloom filter | Tiny memory for negative checks | False positives, no deletion |
| Union-find | Near-constant connectivity | No path reconstruction, no deletion |
| Memoized DP | Avoids repeated subproblems | Memory proportional to states |

## Common mistakes

- Mutating the input when the interviewer expects it unchanged.
- Off-by-one errors in binary search boundaries.
- Forgetting to mark visited nodes in graph traversal.
- Recomputing overlapping subproblems without memoization.
- Choosing a heap when a full sort is simpler and fast enough.
- Marking nodes visited on dequeue instead of enqueue in BFS, so the queue explodes.
- Moving `left` in a sliding window without checking that the previous index is inside the window.
- Treating `COUNT`-style counting questions with a set when duplicates matter.
- Ignoring integer overflow on sums of large inputs.
- Writing an optimized answer without ever stating the brute force it replaces.

## Signals to verify

A DSA answer is not done when it compiles. Check these before calling it finished:

- **Invariant stated.** One sentence per pointer, window, or DP state, written as a comment.
- **Complexity stated.** Time and space, with the variable that drives each.
- **Edge cases exercised.** Empty input, single element, all duplicates, already sorted, reverse sorted, maximum constraints.
- **Randomized cross-check.** Compare the optimized function against the brute force on 1,000 random inputs; delete the harness afterwards.
- **No hidden quadratic.** Grep for `shift`, `splice(0`, `unshift`, and string `+=` inside loops.
- **Depth bounded.** Convert deep recursion to an explicit stack when the input can be a long chain.
- **Mutation contract.** Document whether the input is sorted in place or copied.

## Key takeaways

- Identify the pattern before writing code.
- State the invariant for sliding window and binary search.
- Use BFS for unweighted shortest paths and Dijkstra for weighted ones.
- Explain complexity and trade-offs out loud.
- The same patterns drive production code: tries for prefixes, heaps for top-k, union-find for merging identities.
- A brute force plus a measured optimization beats silent cleverness in an interview and in review.

## Next

Start the operating manual in [DSA learning plan and interview strategy](/topics/dsa-learning-plan). If you already practice deliberately, go to [Logic-building foundations](/topics/logic-building-foundations).
