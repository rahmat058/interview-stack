---
lesson: dsa-learning-plan
---

## What should you write before the optimized solution?

**Difficulty:** beginner
**Tags:** strategy, brute-force, complexity

**Options**
- [x] A correct brute force, its time and space cost, and the redundant work.
- [ ] The final optimized code and a comment describing the pattern.
- [ ] A list of every pattern you know.
- [ ] Unit tests for the optimized implementation only.

**Short answer**
Write the brute force, its complexity, and the bottleneck before changing the algorithm.

**Detailed answer**
The brute force is the reference answer and the baseline cost. The bottleneck is the sentence that connects it to the pattern: the inner pair scan, the repeated substring, the rebuilt set, or the repeated state. Without that sentence, the optimization becomes memorization and the edge cases become guesswork.

**Follow-up questions**
1. Why does the brute force make edge-case testing easier?
2. How do you identify the redundant work in a nested loop?
3. When is the baseline cost unacceptable even before optimization?

**Common mistakes**
- Coding the optimized version first.
- Naming a pattern without saying what it replaces.
- Testing only the final implementation.

---

## Which practice habit transfers best to unseen problems?

**Difficulty:** intermediate
**Tags:** practice, patterns, revision

**Options**
- [x] Work one pattern group at a time and write the invariant for each problem.
- [ ] Solve fifty random problems from a mixed list.
- [ ] Read as many editorials as possible before practicing.
- [ ] Memorize the top twenty solutions.

**Short answer**
Pattern-group practice with a written invariant builds recognition that transfers to new prompts.

**Detailed answer**
Random problems exercise recall of specific solutions. Pattern groups exercise the decision: which trigger in this prompt points to which pattern, and what invariant must hold. The written invariant is the bridge between recognition and implementation, and it is exactly what an interviewer asks you to explain.

**Follow-up questions**
1. How many problems per pattern are enough before moving on?
2. What belongs in a one-page pattern note?
3. How do you revisit a pattern after a week?

**Common mistakes**
- Counting problems instead of patterns.
- Practicing one pattern forever because it feels comfortable.
- Writing code without the invariant.

---

## What artifact makes revision cheap?

**Difficulty:** beginner
**Tags:** notes, revision, repository

**Options**
- [x] A short notebook entry with the problem, brute force, bottleneck, pattern, and optimized cost.
- [ ] A screenshot of the accepted solution.
- [ ] A starred list of problem names with no notes.
- [ ] A stopwatch record of how long each problem took.

**Short answer**
A five-line notebook entry per problem makes revision a reread instead of a re-solve.

**Detailed answer**
The entry should let you reconstruct the reasoning without the original code: what the brute force was, what the bottleneck was, which pattern removed it, and the final complexity. The repository holds the implementations; the notebook holds the decisions. Together they make a three-day-later review cheap.

**Follow-up questions**
1. What are the five lines you would keep?
2. Why commit the brute force and the optimized version separately?
3. How would you organize notes by pattern instead of by date?

**Common mistakes**
- Saving the code without the reasoning.
- Writing notes that only restate the problem.
- Never reviewing the notebook.
