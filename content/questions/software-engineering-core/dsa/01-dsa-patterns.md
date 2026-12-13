---
lesson: dsa-patterns
---

## What is the first step when you see an unfamiliar DSA prompt?

**Difficulty:** beginner
**Tags:** strategy, constraints, interview

**Options**
- [x] Read the constraints and examples, then write a brute force before optimizing.
- [ ] Start typing the pattern you used on the previous problem.
- [ ] Open the editorial and copy the optimal solution.
- [ ] Sort the input immediately because sorting often helps.

**Short answer**
Read the constraints and examples first; they usually name the pattern and the acceptable complexity.

**Detailed answer**
The constraints decide the complexity class: `n ≤ 20` permits exponential work, `n ≤ 100,000` rules out quadratic, and “sorted” suggests two pointers or binary search. The examples expose the edge cases. Only after both are clear should you write a brute force and state its cost.

**Follow-up questions**
1. What does a constraint of `n ≤ 20` usually signal?
2. Which example would you ask for if the prompt only shows the happy path?
3. How does the output type change the pattern choice?

**Common mistakes**
- Choosing a pattern before reading the input bound.
- Treating the first example as the full specification.
- Optimizing before writing a correct baseline.

---

## Which statement describes a strong interview optimization?

**Difficulty:** intermediate
**Tags:** communication, brute-force, big-o

**Options**
- [x] State the brute force, its cost, the bottleneck, the named pattern, and the new cost.
- [ ] Write the optimal solution silently and let the code speak for itself.
- [ ] Memorize the final solution so the explanation is fast.
- [ ] Skip the brute force because it is obviously too slow.

**Short answer**
The interview signal is the reasoning chain from brute force and cost to bottleneck, pattern, and optimized cost.

**Detailed answer**
An interviewer is evaluating how you think, not whether you have seen the problem. The chain shows that the optimization is derived, not recalled: “pair scan is O(n²); the redundant work is the inner lookup; a hash map makes it O(n); space grows to O(n).” It also gives the interviewer places to help and follow up.

**Follow-up questions**
1. How would you decide whether the extra `O(n)` space is acceptable?
2. When is the brute force the right answer to ship?
3. How do you state an invariant in one sentence?

**Common mistakes**
- Presenting the optimized code without the baseline.
- Naming a pattern without its trigger.
- Ignoring the space trade-off.

---

## Which production feature most directly points to a trie?

**Difficulty:** advanced
**Tags:** trie, prefix-search, production, pattern-mapping

**Options**
- [x] Autocomplete over a 400,000-SKU catalog that answers prefix queries.
- [ ] A trending-searches endpoint that returns the top ten terms.
- [ ] A job that merges duplicate customer accounts.
- [ ] A route planner that finds the shortest path between two cities.

**Short answer**
Repeated prefix queries over a large string set are the trie signal.

**Detailed answer**
A trie stores one node per character, so a query costs the prefix length rather than the dictionary size. Top-k is a heap problem, account merging is union-find, and shortest paths are graph traversal. The production example is the same one used in the lesson: replacing a full catalog scan per keystroke with a trie plus precomputed suggestions.

**Follow-up questions**
1. Why is a hash map a poor fit for prefix queries?
2. What does a trie cost in memory for 400,000 titles?
3. When would a search engine be a better choice than a trie?

**Common mistakes**
- Choosing a trie for exact-match lookup.
- Ignoring the update cost when the catalog changes.
- Forgetting that memory per character is the trie’s main cost.
