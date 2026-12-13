---
title: Quick revision guide
summary: Twenty core DSA topics with JavaScript APIs, complexity tables, and copy-ready templates for stacks, queues, linked lists, hashing, windows, two pointers, binary search, trees, tries, heaps, graphs, backtracking, DP, and bit manipulation.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [dsa, revision, javascript, stack, queue, linked-list, heap, trie, graph, dynamic-programming, bit-manipulation]
covers: [recursion, backtracking, linked-lists, stacks-and-queues, heaps-priority-queue, binary-trees, binary-search-trees, tries]
objectives:
  - Recall the API and complexity of the 20 core DSA topics
  - Reconstruct the standard template for each structure or paradigm
  - Choose the right structure from the operation, not from habit
  - Revise a topic in under five minutes before an interview
---

## Why this matters in production

Interview recall fails under pressure when the API and the complexity are stored as separate facts. The revision guide puts them together: what the structure is for, which JavaScript operations are `O(1)`, which are `O(n)`, and the template you would write from a blank file. The same recall is useful in code review: choosing a `Map` over an array scan, a deque over `shift()`, or a heap over a full sort is a production decision, not an interview trick.

## Mental model

```mermaid title="The four revision groups"
flowchart LR
  L[Linear: array, string, stack, queue, list, intervals] --> W[Windows and hashing: map, two pointers, sliding window, binary search]
  W --> N[Non-linear: tree, trie, heap, graph]
  N --> P[Paradigms: greedy, recursion, backtracking, DP, bits]
```

> [!INFO]
> Revise by reconstructing the template from memory, then checking the complexity. Reading the table is not revision; writing the loop is.

## The 20-topic summary

| Topic | Core idea | Typical time | Typical space |
| --- | --- | --- | --- |
| Array | Indexed contiguous storage | Access `O(1)`, search `O(n)` | `O(n)` input |
| String | Immutable character sequence | Access `O(1)`, compare `O(n)` | `O(n)` |
| Stack | Last-in, first-out | push/pop `O(1)` | `O(n)` |
| Queue | First-in, first-out | enqueue/dequeue `O(1)` | `O(n)` |
| Linked list | Pointer-connected nodes | front `O(1)`, search `O(n)` | `O(n)` |
| Intervals | Start-end ranges | merge `O(n log n)` | `O(n)` |
| Hashing | Key to value | average `O(1)` | `O(n)` |
| Two pointer | Two moving indices | `O(n)` | `O(1)` |
| Sliding window | Contiguous range state | `O(n)` | `O(1)` or `O(k)` |
| Binary search | Halve a monotonic space | `O(log n)` | `O(1)` |
| Tree | Hierarchical nodes | traversal `O(n)` | `O(h)` or `O(w)` |
| Trie | Prefix tree | `O(m)` per query | `O(n × m)` |
| Heap | Partial order | push/pop `O(log n)` | `O(n)` |
| Graph | Vertices and edges | BFS/DFS `O(V + E)` | `O(V + E)` |
| Greedy | Irrevocable local choice | usually `O(n log n)` | `O(1)` |
| Recursion | Smaller subproblem | depth-dependent | `O(depth)` |
| Backtracking | Choose, explore, unchoose | `O(2^n)` or `O(n!)` | `O(n)` plus output |
| 1D DP | One index of state | `O(n)` | `O(n)` or `O(1)` |
| 2D DP | Two indices of state | `O(n × m)` | `O(n × m)` |
| Bit manipulation | Binary operations | `O(1)` per operation | `O(1)` |

## Linear structures

### Array

- **Definition:** Elements stored in contiguous memory and accessed by index.
- **Complexity:** access `O(1)`, search `O(n)`, insert/delete `O(n)`.
- **JavaScript API:** `arr[i]`, `arr.length`, `push`, `pop`, `slice`, `splice`, `indexOf`, `includes`.
- **Rule:** `push`/`pop` are amortized `O(1)`; `shift`, `unshift`, and middle `splice` are `O(n)`.

### String

- **Definition:** A sequence of characters; immutable in JavaScript.
- **Complexity:** access `O(1)`, slice `O(k)`, compare `O(n)`.
- **JavaScript API:** `str[i]`, `slice`, `split`, `join`, `[...str]`, `charCodeAt`, `fromCharCode`.
- **Rule:** assign to an array of characters and join when you need many edits.

### Stack

- **Definition:** Last-in, first-out structure for nesting and recent state.
- **Complexity:** push/pop/peek `O(1)`, search `O(n)`.
- **JavaScript API:** `push`, `pop`, `at(-1)`.

```js
function isBalanced(text) {
  const stack = [];
  const pairs = { ")": "(", "]": "[", "}": "{" };

  for (const char of text) {
    if (char === "(" || char === "[" || char === "{") {
      stack.push(char);
      continue;
    }
    if (pairs[char] && stack.pop() !== pairs[char]) return false;
  }

  return stack.length === 0;
}
```

### Queue

- **Definition:** First-in, first-out structure used by BFS and scheduling.
- **Complexity:** enqueue/dequeue `O(1)` with an index pointer, `O(n)` with `shift`.
- **JavaScript API:** `push`, `queue[head++]`, or a deque.

```js
function bfs(graph, start) {
  const queue = [start];
  const visited = new Set([start]);

  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    for (const next of graph[node] ?? []) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push(next);
    }
  }

  return [...visited];
}
```

### Linked list

- **Definition:** Nodes connected by pointers instead of contiguous memory.
- **Complexity:** front `O(1)`, index/search `O(n)`.
- **Patterns:** dummy head, reverse, fast/slow, merge.

```js
function reverseList(head) {
  let previous = null;
  let current = head;

  while (current) {
    const next = current.next;
    current.next = previous;
    previous = current;
    current = next;
  }

  return previous;
}
```

### Intervals

- **Definition:** Start-end ranges that can overlap, merge, or intersect.
- **Complexity:** merge `O(n log n)`, insert `O(n)`, intersect `O(n + m)`.
- **Rule:** sort by start, then scan and merge when `current.start <= last.end`.

```js
function mergeIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged = [sorted[0]];

  for (const [start, end] of sorted.slice(1)) {
    const last = merged[merged.length - 1];
    if (start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }

  return merged;
}
```

## Hashing and windows

### Hashing

- **Definition:** Maps keys to values for average constant-time lookup.
- **Complexity:** average `O(1)`, worst `O(n)`.
- **JavaScript API:** `Map` and `Set`: `set`, `get`, `has`, `delete`.

```js
function twoSum(nums, target) {
  const seen = new Map();
  for (let index = 0; index < nums.length; index++) {
    const complement = target - nums[index];
    if (seen.has(complement)) return [seen.get(complement), index];
    seen.set(nums[index], index);
  }
  return [];
}
```

### Two pointer

- **Definition:** Two indices move toward each other or in the same direction.
- **Complexity:** `O(n)` time, `O(1)` space.
- **Rule:** sorted or structured input for opposite ends; a read/write pointer for in-place compaction.

```js
function removeDuplicates(nums) {
  if (!nums.length) return 0;
  let write = 1;

  for (let read = 1; read < nums.length; read++) {
    if (nums[read] !== nums[write - 1]) nums[write++] = nums[read];
  }

  return write;
}
```

### Sliding window

- **Definition:** Maintain a contiguous range and update it incrementally.
- **Complexity:** `O(n)` time, `O(1)` or `O(k)` space.
- **Rule:** expand the right edge, shrink the left edge until the window is valid.

```js
function longestUnique(text) {
  const lastSeen = new Map();
  let left = 0;
  let best = 0;

  for (let right = 0; right < text.length; right++) {
    const char = text[right];
    const previous = lastSeen.get(char);
    if (previous !== undefined && previous >= left) left = previous + 1;
    lastSeen.set(char, right);
    best = Math.max(best, right - left + 1);
  }

  return best;
}
```

### Binary search

- **Definition:** Halve a sorted or monotonic search space each step.
- **Complexity:** `O(log n)` time, `O(1)` iterative space.
- **Rule:** write the invariant before the loop; use `lo <= hi` for exact search and `lo < hi` for the first valid predicate.

```js
function lowerBound(values, target) {
  let low = 0;
  let high = values.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (values[middle] < target) low = middle + 1;
    else high = middle;
  }

  return low;
}
```

## Non-linear structures

### Tree

- **Definition:** Hierarchical acyclic nodes with a root and parent-child links.
- **Complexity:** BST average `O(log n)`, traversal `O(n)`.
- **Patterns:** DFS for paths, BFS for levels, inorder for a BST.

```js
function depthFirst(node, visit) {
  if (!node) return;
  visit(node);
  depthFirst(node.left, visit);
  depthFirst(node.right, visit);
}

function breadthFirst(root, visit) {
  if (!root) return;
  const queue = [root];
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    visit(node);
    if (node.left) queue.push(node.left);
    if (node.right) queue.push(node.right);
  }
}
```

### Trie

- **Definition:** Prefix tree where each node stores character links.
- **Complexity:** `O(m)` per query, `O(n × m)` space.
- **Patterns:** insert, search, `startsWith`, DFS for wildcard matching.

```js
class TrieNode {
  children = new Map();
  isWord = false;
}

class Trie {
  root = new TrieNode();

  insert(word) {
    let node = this.root;
    for (const char of word) {
      if (!node.children.has(char)) node.children.set(char, new TrieNode());
      node = node.children.get(char);
    }
    node.isWord = true;
  }

  startsWith(prefix) {
    let node = this.root;
    for (const char of prefix) {
      node = node.children.get(char);
      if (!node) return false;
    }
    return true;
  }
}
```

### Heap / priority queue

- **Definition:** Complete binary tree maintaining min or max ordering.
- **Complexity:** insert/pop `O(log n)`, peek `O(1)`, heapify `O(n)`.
- **Patterns:** top-k, running median with two heaps, merge k sorted streams.

```js
function topK(values, k) {
  // A full sort is O(n log n); a bounded heap is O(n log k).
  return [...values].sort((a, b) => b - a).slice(0, k);
}
```

> [!WARNING]
> JavaScript has no built-in heap. In an interview, implement `push` and `pop` explicitly or state that you are treating the language’s priority queue as available. Do not claim `O(log k)` while calling `sort`.

### Graphs

- **Definition:** Vertices connected by directed or undirected edges.
- **Complexity:** BFS/DFS `O(V + E)`, Dijkstra `O((V + E) log V)`.
- **Rule:** mark visited when enqueueing, not when dequeuing.

```js
function shortestHops(graph, start, target) {
  const queue = [[start, 0]];
  const visited = new Set([start]);

  for (let head = 0; head < queue.length; head++) {
    const [node, distance] = queue[head];
    if (node === target) return distance;
    for (const next of graph[node] ?? []) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push([next, distance + 1]);
    }
  }

  return -1;
}
```

## Paradigms

### Greedy

- **Definition:** Commit to the locally best choice without revisiting it.
- **Complexity:** usually sorting plus a scan, `O(n log n)`.
- **Rule:** prove the exchange argument or test the greedy choice against a DP answer.

### Recursion

- **Definition:** A function solves smaller versions of the same problem.
- **Complexity:** stack depth equals recursion depth.
- **Rule:** base case, smaller input, combine step. Trace three calls before writing the code.

### Backtracking

- **Definition:** Choose, explore, and unchoose while pruning invalid branches.
- **Complexity:** subsets `O(2^n)`, permutations `O(n!)`.
- **Rule:** one `path` array, one `used` set, one prune condition.

```js
function subsets(values) {
  const result = [];
  const path = [];

  function walk(index) {
    if (index === values.length) {
      result.push([...path]);
      return;
    }
    walk(index + 1);
    path.push(values[index]);
    walk(index + 1);
    path.pop();
  }

  walk(0);
  return result;
}
```

### 1D dynamic programming

- **Definition:** Cache a single-index state to avoid repeated work.
- **Complexity:** `O(n)`, knapsack `O(n × W)`.
- **Rule:** define the state, write the recurrence, set the base case, then reduce space if only the previous state matters.

```js
function climbStairs(n) {
  let previous = 1;
  let current = 1;
  for (let step = 2; step <= n; step++) {
    [previous, current] = [current, previous + current];
  }
  return current;
}
```

### 2D dynamic programming

- **Definition:** State depends on two indices, a range, or two sequences.
- **Complexity:** `O(n × m)`, interval DP `O(n³)`.
- **Rule:** draw the table and the transition arrow before coding.

```js
function longestCommonSubsequence(first, second) {
  const table = Array.from({ length: first.length + 1 }, () =>
    new Array(second.length + 1).fill(0)
  );

  for (let i = 1; i <= first.length; i++) {
    for (let j = 1; j <= second.length; j++) {
      table[i][j] =
        first[i - 1] === second[j - 1]
          ? table[i - 1][j - 1] + 1
          : Math.max(table[i - 1][j], table[i][j - 1]);
    }
  }

  return table[first.length][second.length];
}
```

### Bit manipulation

- **Definition:** Operate directly on binary representations in constant time.
- **Complexity:** `O(1)` per operation.
- **Rule:** remember `n & (n - 1)` clears the lowest set bit; `n & -n` isolates it.

```js
function countSetBits(n) {
  let count = 0;
  while (n > 0) {
    n &= n - 1;
    count++;
  }
  return count;
}
```

## Complexity derivation

| Structure | Access | Search | Insert | Delete | Space |
| --- | --- | --- | --- | --- | --- |
| Array | `O(1)` | `O(n)` | `O(n)` | `O(n)` | `O(n)` |
| Linked list | `O(n)` | `O(n)` | `O(1)` front | `O(1)` known node | `O(n)` |
| Stack / queue | `O(n)` | `O(n)` | `O(1)` | `O(1)` | `O(n)` |
| Hash map | — | `O(1)` avg | `O(1)` avg | `O(1)` avg | `O(n)` |
| Balanced BST | `O(log n)` | `O(log n)` | `O(log n)` | `O(log n)` | `O(n)` |
| Heap | `O(1)` peek | `O(n)` | `O(log n)` | `O(log n)` | `O(n)` |
| Trie | — | `O(m)` | `O(m)` | `O(m)` | `O(n × m)` |

## Production notes

- Pick the structure from the operation you do most, not from the one you learned most recently.
- A `Map` is not free: keys, buckets, and iteration all cost memory. Measure before replacing a small array scan.
- A heap in JavaScript needs an implementation; a sorted array is often fast enough for small `n`.
- Graph traversal must mark visited at enqueue time; otherwise the queue can grow exponentially.
- Recursion depth is a production limit; convert long chains to an explicit stack.

## Bottlenecks

- `shift` and `splice` in queues or compaction loops.
- Re-sorting a collection on every request.
- Rebuilding a trie or graph on every call.
- Using an adjacency matrix for a sparse graph.
- Backtracking without pruning or memoization.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Array | Cache-friendly and simple | Middle insert/delete `O(n)` |
| Linked list | `O(1)` splice with a node | No random access |
| Hash map | Fast lookup | Memory and collision risk |
| Heap | Partial order in `O(log n)` | No full order |
| Trie | Prefix queries | Memory per character |
| DP | Removes repeated states | Table memory |

## Common mistakes

- Calling `shift()` inside a BFS loop and claiming `O(V + E)`.
- Forgetting the `n + 1` offset in prefix sums.
- Marking graph nodes visited on dequeue.
- Using a heap for a full sort.
- Writing a DP recurrence without a base case.
- Confusing a bitwise shift with arithmetic division for negative numbers.

## Signals to verify

- You can write the template for each structure from memory.
- You can name the operation that is `O(n)` in each JavaScript API.
- You can choose between an array, map, set, heap, and trie in one sentence.
- You can derive the DP state and transition before coding.
- You can explain why a bit trick works.

## Key takeaways

- Revision is reconstruction, not reading.
- Match the structure to the dominant operation.
- JavaScript’s convenience methods hide `O(n)` costs.
- Graphs and trees are traversal problems before they are code problems.
- DP is a state definition exercise.

## Next

Use the decision trees in [Pattern identification](/topics/pattern-identification) to choose a paradigm from an unseen prompt.
