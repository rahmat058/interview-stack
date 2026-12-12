---
title: Git workflow and essential commands
summary: The daily Git commands plus the team workflow behind them — snapshots and refs, the index and the three reset modes, feature branches and pull requests, merge versus rebase, conflict resolution, reflog recovery, release tags, and the guardrails that stop a bad push.
difficulty: beginner
catalogTracks: [full-stack-toolkit]
tags: [git, version-control, branching, merge, rebase, workflow, code-review, release]
objectives:
  - Use the daily Git commands confidently and know what each one changes
  - Explain the object model well enough to predict merge, rebase, and reset
  - Describe a feature-branch workflow with review, CI, and release tags
  - Resolve conflicts without losing either side of the change
  - Recover from a bad reset, rebase, or push using reflog and force-with-lease
---

## Overview

Git stores snapshots, not diffs. A commit points to a tree of files and a parent commit. Branches are movable pointers to commits. Understanding that model makes merge, rebase, and reset predictable.

The scenario is the `shop` repository: 35 engineers, `main` protected, CI on every pull request, a release cut every Tuesday with an annotated tag, and a mobile app that consumes the same API. Three incidents in one quarter explain why the workflow matters more than the command list:

1. **A force-push overwrote a teammate's work.** An engineer rebased `release/2026-02` and ran `git push --force`. Two commits that a colleague had pushed an hour earlier disappeared from the branch and shipped missing a fix.
2. **A production secret entered history.** A `.env` file was committed with `git add .`, pushed, and only caught by a scanner four hours later. Redeploying was easy; rotating the key and rewriting history was not.
3. **A hotfix was squashed away.** A one-line fix for an expired token was rebased during a conflict resolution and resolved by taking "ours", which silently put the old logic back.

Everything below is the model and the commands that make each of those preventable.

## What Git does — and what it does not do

Git is a distributed content-addressed snapshot store with a branching model. It is very good at tracking text history across many people. It enforces nothing about your process.

| Git does | Why it matters |
| --- | --- |
| Content-addressed snapshots with a commit graph | Any state can be reproduced exactly from a commit hash |
| Cheap branching and merging | Feature branches cost nothing to create |
| A staging area between work and commit | You decide what a commit contains |
| Merge, rebase, cherry-pick, revert | Different, deliberate ways to combine history |
| `reflog` for every move of `HEAD` | Almost all "lost" work is recoverable locally |
| Distributed clones with remotes | Everyone has the full history and can work offline |
| Cryptographic hashes and optional signing | Tampering is detectable |
| Hooks and attributes | Local automation and line-ending policy |

| Git does not do by itself | Use instead |
| --- | --- |
| Enforce review or block a bad push | Host branch protection and required status checks |
| Run tests before a merge | CI triggered on pull requests |
| Prevent secrets from being committed | Pre-commit scanning plus a secret manager |
| Store large binaries efficiently | Git LFS or an artifact registry |
| Manage deployments and environments | A pipeline and a release tool |
| Resolve semantic conflicts | A human who understands both changes |
| Replace backups of the remote | Your host's retention plus mirrors you control |
| Guarantee a linear or readable history | A team convention applied consistently |
| Make a bad commit private after it is pushed | A coordinated history rewrite, or a revert |

> [!INFO]
> "Distributed" means every clone is a full copy of the graph. That is why `git reset --hard` is not really destructive — the commits still exist until garbage collection, and `git reflog` can name them. It is also why a secret that was pushed to a shared remote should be treated as leaked even after you rewrite history: every colleague's clone and every CI cache still has it.

## How it works

Every file's content is hashed into a blob, directories become trees, and a commit records a tree plus a parent (or two, for a merge) plus author, committer, and message. A branch is a ref — a file containing a commit hash. `HEAD` is a pointer to the ref you have checked out. That is the entire model.

Three states sit between your edits and a commit, and almost every confusing command is about moving data between them:

```mermaid title="Which reset mode do I need"
flowchart TD
  Want[I need to undo a commit] --> Keep{Keep the code changes}
  Keep -->|keep them staged| Soft[reset soft keeps changes staged]
  Keep -->|keep them unstaged| Mixed[reset mixed keeps edits unstaged]
  Keep -->|discard them| Hard[reset hard discards the edits]
  Hard --> Shared{Already pushed to a shared branch}
  Shared -->|yes| Revert[git revert the commit instead]
  Shared -->|no| Reflog[git reflog finds it again if you were wrong]
```

| Command | Moves `HEAD` | Changes index | Changes files | Use when |
| --- | --- | --- | --- | --- |
| `git reset --soft HEAD~1` | Yes | No | No | Re-commit with a better message |
| `git reset HEAD~1` | Yes | Yes | No | Unstage a commit but keep the edits |
| `git reset --hard HEAD~1` | Yes | Yes | Yes | Throw the commit and its changes away |
| `git revert <sha>` | No, adds a commit | No | Yes | Undo something already shared |
| `git restore --staged <path>` | No | Yes | No | Unstage one file |
| `git restore <path>` | No | No | Yes | Discard local edits to one file |

Merge and rebase produce the same content with different graphs. A merge records both parents and preserves the history you actually had. A rebase copies each commit onto a new base, giving new hashes and a linear sequence. The commits are not the same commits afterwards — which is exactly why rebasing anything someone else has is a coordination problem, not a Git problem.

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

`git diff` shows working tree against the index; `git diff --staged` shows the index against `HEAD`. Confusing those two is the most common cause of "the commit is missing my change".

## Staging and committing: bad versus safe

The dangerous habits are all variations of "let Git decide what goes in the commit".

```bash tab="Bad" group="staging" groupTitle="Staging and committing: bad versus safe"
# Stages the local .env, the built dist folder, and an unrelated refactor.
git add .
git commit -m "wip"
git push
```

```bash tab="Safe" group="staging"
git status --short          # what changed, and what is untracked
git diff                    # edits that are not staged yet
git add -p src/orders/      # stage one hunk at a time, deliberately
git diff --staged           # exactly what the commit will contain
git commit -m "fix: reject expired tokens on order cancel"
```

A `.gitignore` covers the predictable cases — `node_modules/`, `dist/`, `.env`, `*.pem` — but it does not protect a file that was tracked before the rule was added. `git rm --cached .env` untracks it, and the value is still in history, so rotate it as well.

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

The workflow only works when the host enforces it. In practice that means: `main` requires a pull request and one approval, required status checks must pass, force-pushes to `main` are disabled, and merges are squash-only if the team wants a clean `main`. Without those settings the branch model is a suggestion, and the release branch incident above happens.

Small branches are the actual mechanism. A 200-line pull request gets a real review; a 4,000-line one gets an approval and a comment about line length. Prefer several stacked or sequential pull requests, each independently deployable behind a flag, over one branch that lives for three weeks.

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

```bash tab="Bad" group="rewrite" groupTitle="Rewriting a branch: bad versus safe"
# A teammate has this branch checked out; these commits are already on the remote.
git rebase -i origin/main
git push --force origin feature/orders
```

```bash tab="Safe" group="rewrite"
git fetch origin
git log --oneline origin/feature/orders..HEAD   # commits only you have
git rebase origin/main

# The lease fails the push if anyone else pushed in the meantime.
git push --force-with-lease origin feature/orders
```

`--force-with-lease` is the single most valuable habit in this lesson. Plain `--force` deletes whatever is on the remote; `--force-with-lease` refuses when the remote moved since your last fetch, which converts a lost-commits incident into a failed command.

> [!WARNING]
> Never rebase `main`, a release branch, or any branch with open pull requests from other people. Rebasing rewrites commit hashes, so every clone that already has the old commits now disagrees with the remote. The recovery is a reflog hunt on your machine and a re-push from somebody who still has the old objects — while the release clock runs.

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

Two working rules:

- **Read both sides before choosing.** The three markers are "the version in the branch you are on", "the version coming in", and the common ancestor (`|||||||` in a diff3 conflict). Deleting one side because it looks unfamiliar is how the hotfix above vanished.
- **Resolve, then test.** A conflict that compiles is not a conflict that is correct. Run the tests after every multi-file resolution, before `git rebase --continue`.

For repeated conflicts on the same files, `git config rerere.enabled true` records your resolutions and reapplies them, which turns a rebase across twenty commits into one decision. For a conflict you cannot face now, `git checkout --merge` and `git restore` beat guessing.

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

```bash tab="Bad" group="recovery" groupTitle="Recovering from a mistake: bad versus safe"
# The work is still there, but this habit throws away the pointer to it.
git reset --hard HEAD~3
git clean -fd
```

```bash tab="Safe" group="recovery"
git reflog --date=iso | head -n 20
# 8f14e45 HEAD@{2}: commit: feat: add order cancellation

git branch rescue/order-cancel 8f14e45   # pin the commit before anything else
git switch rescue/order-cancel
git log --oneline -n 5
```

Recovery, in the order worth trying: `git reflog` for a moved branch, `git stash list` for something you shelved, `git fsck --lost-found` for an unreferenced commit, and the host's pull-request page for a branch someone deleted. `git bisect` is the other half of recovery — when you know a commit broke something but not which one, `git bisect run npm test` finds it in logarithmic time.

## Commits, tags, and releases

- Write messages that explain the *why*: `fix: reject expired tokens`.
- Keep commits focused; separate refactors from behavior changes.
- Tag releases: `git tag -a v1.2.0 -m "release 1.2.0"` and `git push --tags`.
- Use conventional commits when tooling generates changelogs.

An annotated tag is a real object with a tagger, a date, and a message; a lightweight tag is a bare pointer. Releases want the annotated form, because the changelog tool, the deploy job, and the audit trail all read it. `git push --tags` pushes everything you have locally, including scratch tags — `git push origin v1.2.0` is the precise version.

## Production notes

The repository is production infrastructure, and the guardrails belong in the host, not in a wiki page.

- **Protect `main` and every release branch.** Require a pull request, a review, passing checks, and no force-push. A force-push to a protected ref is refused server-side, which is the only reliable defense.
- **Scan for secrets on the way in.** A pre-commit hook with a scanner catches most of it; server-side push protection catches the rest. A committed key is compromised the moment it reaches the remote.
- **Normalize line endings and file modes.** `.gitattributes` with `* text=auto eol=lf` plus explicit binary rules stops the "every line changed" pull requests and keeps `chmod` changes out of commits.
- **Keep generated files out.** Build output in the repository means every deploy fights every other branch. Commit lockfiles; ignore `dist/`.
- **Use Git LFS for binaries.** Large images, videos, or design files committed directly make every clone slow forever, because they never leave the history.
- **Prepare rollback before merging.** A release tag plus a revert commit is the rollback; a database migration usually is not reversible, so the migration needs its own expand-and-contract plan.
- **Sign releases.** Signed tags and `git log --show-signature` prove the artifact came from your pipeline.

## Bottlenecks

- **Repository size and clone time.** Signal: `git clone` over a minute, `git gc` runs that take hours, a `.git` directory in gigabytes. Cause: committed binaries, vendored dependencies, or a monorepo with years of generated files.
- **Long-lived branches.** Signal: a pull request open for weeks with a conflict every day. The cost is not the merge, it is the review quality collapse.
- **Slow CI on every push.** Signal: pipeline duration above the developer's patience, so people batch changes and reviews get bigger.
- **Merge-commit noise.** Signal: a `main` history where most commits are merges of `main` into feature branches.
- **Monorepo build fan-out.** Signal: every change triggers every project's tests. Fix with affected-file detection rather than more runners.
- **Too many refs.** Signal: `git branch -a` output in the hundreds, and CI fetching all of them. Prune merged branches.
- **Huge files inside commits.** Signal: `git count-objects -vH` grows and `git gc` cannot shrink it — history must be rewritten, not garbage collected.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Merge | Preserves history | Noisy graph |
| Rebase | Linear history | Rewrites shared commits |
| Squash merge | Clean main history | Loses individual commits |
| Long-lived branch | Isolated work | Painful conflicts |
| Short-lived branch | Easy review | More integration work |
| Trunk-based development | Continuous integration is real | Needs feature flags and discipline |
| Protected `main` | Prevents the worst pushes | Slower emergency fixes |
| Monorepo | Atomic cross-project changes | Tooling and clone size |
| Many small repositories | Clear ownership and fast clones | Version coordination across repos |

## Common mistakes

- Rebasing a branch others are using.
- Committing secrets or build output.
- Writing "fix stuff" as a message.
- Resolving conflicts by deleting the other side.
- Using `git reset --hard` to undo something recoverable.
- Running `git push --force` instead of `--force-with-lease`.
- Adding a `.gitignore` rule for a file that is already tracked and assuming it is now ignored.
- Committing with `git add .` in a repository with local config files.
- Resolving a rebase by choosing one side without running the tests.
- Tagging a release with a lightweight tag that the pipeline cannot distinguish from a branch pointer.
- Deleting a "merged" branch that was actually merged into a different release branch.

## Signals to verify

- `git status --short` is clean before you start a rebase or a branch switch.
- `git log --oneline origin/main..HEAD` shows only your commits before a force-push.
- `git diff --staged` matches the intent of the commit message.
- Every pull request has a review, green checks, and a scope someone can describe in one sentence.
- Branch protection blocks force-push on `main` and on each release branch.
- Secret scanning has no open alerts; anything found is rotated, not just deleted.
- Release tags are annotated, signed, and match the deployed artifact.
- `git reflog` is enabled and not expired before you need it.

## Key takeaways

- A branch is a pointer; commits are snapshots.
- Use feature branches, small commits, and pull requests.
- Rebase private branches; merge shared ones.
- `reflog`, `stash`, and `restore` are your recovery tools.
- `--force-with-lease` turns a lost-work incident into a failed command.
- Git enforces nothing about your process; branch protection and CI do.

## Next

Read [Linux commands for full-stack developers](/topics/linux-command-line) for the terminal side of the workflow, then [Docker](/topics/docker) for what the pipeline builds from each tag.
