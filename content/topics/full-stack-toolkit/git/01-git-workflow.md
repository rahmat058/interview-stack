---
title: Git workflow and essential commands
summary: The daily Git commands plus a team workflow for feature branches, pull requests, rebases, merges, conflicts, and release tags.
difficulty: beginner
catalogTracks: [full-stack-toolkit]
tags: [git, version-control, branching, merge, rebase, workflow]
objectives:
  - Use the daily Git commands confidently
  - Describe a feature-branch workflow
  - Resolve conflicts without losing work
  - Know when to merge and when to rebase
---

## Overview

Git stores snapshots, not diffs. A commit points to a tree of files and a parent commit. Branches are movable pointers to commits. Understanding that model makes merge, rebase, and reset predictable.

## Daily commands

```bash title="Daily Git"
git --version
git init
git status
git add .
git commit -m "feat: add order cancellation"
git log --oneline --graph --decorate
git diff
git diff --staged
git branch feature/orders
git checkout -b feature/orders
git branch -a
git merge main
git branch -d feature/orders
git remote add origin git@example.com:team/app.git
git remote -v
git push -u origin feature/orders
```

## Feature-branch workflow

```mermaid title="Feature branch lifecycle"
gitGraph
  commit id: "main"
  branch feature-orders
  checkout feature-orders
  commit id: "add endpoint"
  commit id: "add tests"
  checkout main
  commit id: "release 1.2"
  merge feature-orders
  commit id: "release 1.3"
```

1. Create a branch from an up-to-date `main`.
2. Commit small, reviewable changes with meaningful messages.
3. Push the branch and open a pull request.
4. Keep the branch current by rebasing on `main` or merging `main` in.
5. Review, run CI, squash or merge, delete the branch.

## Merge versus rebase

- **Merge** preserves history and creates a merge commit. Safe for shared branches.
- **Rebase** replays your commits on top of another branch, producing a linear history. Never rebase a branch someone else is working from.

> [!TIP]
> Rebase only branches you own. If a shared branch needs updating, merge `main` instead of force-pushing.

```bash title="Keep a feature branch current"
git fetch origin
git rebase origin/main
# resolve conflicts, then
git add .
git rebase --continue
```

## Conflicts

A conflict happens when both sides changed the same lines. Git marks the file:

```text title="conflict markers"
<<<<<<< HEAD
const timeout = 5_000;
=======
const timeout = 10_000;
>>>>>>> feature/orders
```

Choose the correct result, remove the markers, stage the file, and continue. If a merge or rebase goes wrong, `git merge --abort` or `git rebase --abort` returns to the previous state.

## Inspecting and recovering

```bash title="Inspect and recover"
git log --oneline -n 10
git show <commit>
git blame src/orders.ts
git stash push -m "wip"
git stash list
git stash pop
git restore src/orders.ts
git reset --soft HEAD~1
git reflog
```

`git reflog` records where `HEAD` has been and can recover commits that look lost. `git reset --hard` discards work; use it deliberately.

## Commits, tags, and releases

- Write messages that explain the *why*: `fix: reject expired tokens`.
- Keep commits focused; separate refactors from behavior changes.
- Tag releases: `git tag -a v1.2.0 -m "release 1.2.0"` and `git push --tags`.
- Use conventional commits when tooling generates changelogs.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Merge | Preserves history | Noisy graph |
| Rebase | Linear history | Rewrites shared commits |
| Squash merge | Clean main history | Loses individual commits |
| Long-lived branch | Isolated work | Painful conflicts |
| Short-lived branch | Easy review | More integration work |

## Common mistakes

- Rebasing a branch others are using.
- Committing secrets or build output.
- Writing "fix stuff" as a message.
- Resolving conflicts by deleting the other side.
- Using `git reset --hard` to undo something recoverable.

## Key takeaways

- A branch is a pointer; commits are snapshots.
- Use feature branches, small commits, and pull requests.
- Rebase private branches; merge shared ones.
- `reflog`, `stash`, and `restore` are your recovery tools.

## Next

Read [Linux commands for full-stack developers](/topics/linux-command-line) for the terminal side of the workflow.
