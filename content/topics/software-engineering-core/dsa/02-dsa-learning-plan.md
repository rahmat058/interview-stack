---
title: DSA learning plan and interview strategy
summary: A 10-lesson path from logic building to pattern recognition, with the seven-step practice loop, the notebook and GitHub workflow, a four-week schedule, and the rules that make practice transfer to interviews.
difficulty: beginner
catalogTracks: [software-engineering-core]
tags: [dsa, learning-plan, interview-strategy, practice-loop, github, revision]
objectives:
  - Run a repeatable brute-force, complexity, optimize loop on every problem
  - Build a practice repository and notebook that make revision cheap
  - Allocate four weeks across logic, complexity, structures, and recognition
  - Avoid random-problem grinding and measure progress by pattern coverage
---

## Why this matters in production

An interview is a 45-minute engineering conversation, not a race to recall a solution. The candidate who says “brute force is O(n²), the bottleneck is the repeated pair scan, I can remove it with a hash map and get O(n)” is easier to hire than the candidate who silently writes a clever solution and cannot explain why it works.

The same skill shows up in production. When a search endpoint jumps from 120 ms to 900 ms at 4,000 requests per second, the fix is rarely “write a faster loop”; it is recognizing the pattern: an unbounded scan that should be an index lookup, a quadratic join that should be a hash join, or a per-request sort that should move to write time. Pattern recognition is the transferable skill. The language and the exact problem change; the reasoning loop does not.

This lesson is the operating manual for the nine lessons that follow. It gives you the path, the loop, the artifacts, and the schedule. The rest of the path supplies the patterns.

## The 10-lesson path

| Step | Lesson | What it builds | Prerequisite |
| --- | --- | --- | --- |
| 01 | DSA patterns for interviews | The pattern map and the production framing | None |
| 02 | Learning plan and strategy | The practice loop, notebook, repo, and schedule | 01 |
| 03 | Logic-building foundations | Conditionals, loops, recursion, arrays, strings | 02 |
| 04 | Star and number patterns | Nested-loop control and index math | 03 |
| 05 | Time-complexity cheat sheet | Reading loops and recurrences | 03 |
| 06 | 25 time-complexity patterns | Worked derivations for real code shapes | 05 |
| 07 | 30 space-complexity patterns | Auxiliary memory, stacks, and peak live storage | 05 |
| 08 | Arrays and strings master sheet | Operations, 100 foundation drills, 110 pattern problems | 03–07 |
| 09 | Quick revision guide | 20 core topics, JS APIs, and templates | 05–08 |
| 10 | Pattern identification | Decision trees for 15 interview paradigms | 09 |

> [!INFO]
> Do not jump to the 110-problem index on day one. The index is a menu, not a curriculum. Finish the logic and complexity modules first, then use the index to practice one pattern group at a time.

## The seven-step practice loop

Every problem, from a one-line drill to a hard interview question, goes through the same loop. Write the steps in your notebook before you write code.

```mermaid title="The practice loop"
flowchart TD
  Read[Read constraints and examples] --> Brute[Write the brute force]
  Brute --> Cost[State time and space]
  Cost --> Find[Find the redundant work]
  Find --> Pattern[Name the pattern]
  Pattern --> Optimize[Write the optimized version]
  Optimize --> Test[Test edge cases]
  Test --> Explain[Explain the trade-off out loud]
  Explain --> Note[Record the pattern in the notebook]
```

1. **Read the constraints first.** Input size, sortedness, duplicates, value range, memory limit, and whether the input can be mutated. The constraint usually names the pattern: `n ≤ 20` suggests backtracking; `n ≤ 100,000` rules out quadratic; “sorted” suggests two pointers or binary search.
2. **Write a brute force that is obviously correct.** Do not optimize the first draft. You need a reference answer and a baseline complexity.
3. **State the cost.** Count the loops, name the recurrence, and write the Big-O before you change anything.
4. **Find the redundant work.** What does the brute force compute more than once? A pair scan, a repeated substring, a repeated subtree, a repeated state.
5. **Name the pattern.** Hashing, two pointers, sliding window, prefix sums, binary search, stack, heap, BFS/DFS, DP, greedy. If you cannot name it, you are not ready to optimize.
6. **Write the optimized version and prove the invariant.** The invariant is one sentence: “the window contains no duplicate”, “`left` is the smallest index that can still improve the answer”, “`dp[i]` is the best result for the first `i` items”.
7. **Test and explain.** Empty input, one element, duplicates, already sorted, reverse sorted, and maximum constraints. Then say the brute force, its cost, the bottleneck, the pattern, and the new cost in that order.

### The loop as code

```js tab="Brute force first" group="loop" groupTitle="The same problem, before and after the pattern"
function maxSubarrayBrute(nums) {
  let best = -Infinity;
  for (let start = 0; start < nums.length; start++) {
    let sum = 0;
    for (let end = start; end < nums.length; end++) {
      sum += nums[end];
      best = Math.max(best, sum);
    }
  }
  return best;
}
```

```js tab="Optimized after naming the pattern" group="loop"
function maxSubarray(nums) {
  let best = -Infinity;
  let current = 0;

  for (const value of nums) {
    // Invariant: current is the best sum of a subarray ending here.
    current = Math.max(value, current + value);
    best = Math.max(best, current);
  }

  return best;
}
```

The second version is not “clever”. It is the first version with the repeated work removed: the inner loop recomputes every suffix sum, while Kadane carries the only suffix that can still improve the answer.

## Notebook and repository workflow

Keep two artifacts: a notebook for reasoning and a repository for code. The notebook is where patterns become yours; the repository is where you prove you can implement them.

```text
dsa-practice/
├── 01-logic/
│   ├── conditionals.js
│   ├── loops.js
│   └── recursion.js
├── 02-patterns/
│   ├── two-pointers/
│   ├── sliding-window/
│   ├── prefix-sum/
│   ├── binary-search/
│   └── dynamic-programming/
├── 03-structures/
│   ├── linked-list.js
│   ├── stack-queue.js
│   └── graph.js
└── notes/
    ├── patterns.md
    └── mistakes.md
```

For every solved problem, record five lines in the notebook:

```text
Problem: Longest substring without repeating characters
Brute force: check every substring with a Set — O(n²) time, O(k) space
Bottleneck: rebuilding the Set for every start index
Pattern: variable sliding window + last-seen map
Optimized: O(n) time, O(k) space; left jumps past the previous occurrence
```

Commit the brute force and the optimized version separately. The diff between the two commits is the lesson.

```bash tab="Practice repository commands" group="repo" groupTitle="A commit history that shows the reasoning"
git add 02-patterns/sliding-window/longest-unique.js
git commit -m "brute force: longest substring without repeats (O(n^2))"

git add 02-patterns/sliding-window/longest-unique.js
git commit -m "optimize: sliding window with last-seen index (O(n))"
```

## A four-week schedule

| Week | Focus | Daily output | Checkpoint |
| --- | --- | --- | --- |
| 1 | Logic, loops, recursion, arrays, strings | 5–8 drills per day | Write every loop from memory |
| 2 | Time and space complexity | 3 derivations per day | Derive 10 random snippets without help |
| 3 | Arrays and strings patterns | 2–3 pattern problems per day | Explain the invariant for each group |
| 4 | Revision and pattern identification | 1 mixed set per day | Diagnose an unseen problem in 5 minutes |

> [!WARNING]
> Volume without a written loop is wasted. Fifty random problems with no stated complexity, no invariant, and no revision notes teach you fifty solutions and zero patterns. Five problems per pattern with a written derivation teach you the pattern.

## Bottlenecks

- **Random problem selection.** Jumping between unrelated patterns prevents recognition from forming. Work one pattern group at a time.
- **Solution copying.** Reading an editorial before attempting the problem creates familiarity, not recall. Attempt first; ask for the algorithmic idea only after a real attempt.
- **No brute force.** Skipping the baseline makes the optimization impossible to explain and the edge cases impossible to reason about.
- **No written invariant.** Code that works once but cannot be explained will fail under a follow-up question.
- **No revision.** A pattern you solved once is not a pattern you own. Re-solve from a blank file after three days.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Pattern-first practice | Recognition transfers to unseen problems | Slower start than random problem grinding |
| Brute force every time | Reference answer and a baseline cost | More writing per problem |
| Notebook per problem | Cheap revision and interview recall | Discipline to keep it current |
| Small daily sets | Sustainable and spaced | Less short-term volume |
| One language for practice | Fluency under pressure | Less exposure to other runtimes |

## Common mistakes

- Reading the solution before writing a brute force.
- Practicing only easy problems and calling it pattern coverage.
- Memorizing code without the invariant or the complexity.
- Ignoring constraints and writing an O(n²) solution for `n = 200,000`.
- Treating Big-O as a label instead of a derivation.
- Never re-solving a problem after the first success.

## Signals to verify

- You can state the brute force, its complexity, the bottleneck, the pattern, and the optimized complexity in under two minutes.
- Your notebook has one entry per problem with a named pattern and a stated invariant.
- Your repository has separate brute-force and optimized commits.
- You can derive the complexity of a loop or recurrence without running the code.
- You can name at least three triggers for each pattern you have practiced.

## Key takeaways

- The interview tests the reasoning loop, not memorized code.
- Brute force first, then remove the redundant work with a named pattern.
- Write the invariant before the optimized loop.
- Keep a notebook for patterns and a repository for implementations.
- Measure progress by patterns covered and problems explained, not problems attempted.

## Next

Start the logic foundation in [Logic-building foundations](/topics/logic-building-foundations). If you already write loops and recursion comfortably, go straight to [Time-complexity cheat sheet](/topics/time-complexity-cheatsheet).
