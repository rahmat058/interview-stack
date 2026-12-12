---
title: Design an in-memory file system
summary: A node tree behind a hosted workspace API — path resolution and normalization, mkdir, write, list, move, and remove with cycle and non-empty guards, POSIX-style permissions, optimistic versioning, Express plus NestJS APIs, and PostgreSQL or MongoDB metadata with the verification checks that catch an orphaned subtree.
difficulty: advanced
topic: design-an-in-memory-file-system
catalogTracks: [backend-system-design]
tags: [system-design, lld, file-system, trie, tree, permissions, versioning, express, nestjs, postgresql, mongodb]
objectives:
  - Model directories, files, and paths efficiently
  - Implement create, read, write, move, and delete
  - Handle permissions and concurrent updates
  - Reject path escapes, move cycles, and non-empty deletes
  - Persist metadata in PostgreSQL and MongoDB
---

## Overview

An in-memory file system stores a tree of directories and files. Path resolution, directory listing, moves, and deletes are the core operations. The classic data structure is a trie keyed by path segment, with each node representing a directory or file.

The production example in this lesson is the workspace backend of a hosted coding environment at `files.ide.example.com`. Each user gets a sandbox with 200 to 3,000 files, the API serves path operations to the browser editor, and 40,000 sandboxes are active during a workday. The operations per second are modest — a few thousand — but every keystroke in the editor triggers a save, and every file-tree refresh triggers a list, so p99 for `writeFile` and `list` is the number users feel. Target is 12 ms at the API, with the tree itself resolving in microseconds.

> [!WARNING]
> A release added `fs.move` without a descendant check. A client sent `move("/src", "/src/vendor/src")`, the subtree was unlinked from its parent and re-attached inside itself, and 12,000 files across 340 workspaces became unreachable. Listing the directory looped until the request timed out. The fix is one identity walk up the target's ancestors, which is the `isDescendant` guard below.

> [!INFO]
> Every operation in this lesson is O(depth), not O(files). Splitting `/a/b/c.txt` is three map lookups. The expensive operations are not lookups: they are `list` on a directory with 50,000 entries, `move` of a subtree that has to rewrite materialized paths in SQL, and `remove` that forgets to release memory.

## What this design does — and what it does not do

| The design does | Why it belongs here |
| --- | --- |
| A node tree keyed by path segment | Path lookup is O(depth) instead of O(files) |
| Explicit node types | A file and a directory have different legal operations |
| Path normalization at the boundary | `..`, `//`, and trailing slashes must not reach the tree |
| Cycle and non-empty guards | The two ways a tree silently loses data |
| POSIX-style mode bits | Read and write permission per node |
| Optimistic versioning | Two tabs editing the same file need a conflict, not a lost write |
| Sorted directory listing | Stable UI and stable pagination |
| Materialized paths in SQL | Prefix queries for subtree listing |
| An immutable content version | Undo, diff, and audit |

| The design does not do by itself | Use instead |
| --- | --- |
| Storing large file content | Object storage with a content hash in the tree |
| Atomic multi-file transactions | A database transaction or a journal with replay |
| Cross-sandbox sharing and permissions inheritance | A graph of ACLs or a group model |
| File locking between editors | A presence or lock service, since HTTP has no leases |
| Search over content | A search index fed by change events |
| Encryption at rest per workspace | Storage-layer encryption keyed per tenant |
| Crash-consistent durability | A write-ahead journal before acknowledgment |
| Quotas and billing | A quota service enforced at write time |
| Case-insensitive path semantics | A normalization policy fixed before launch |

## How it works

Split the path on `/`, ignore empty segments, and walk from the root. Reject `..` escapes above the root. Keep a `Node` with `type: "dir" | "file"`, an optional `children` map, and file content.

Each node holds its own name, its parent pointer, and a `children` map only when it is a directory. That is the whole trick: a path is not stored anywhere in memory, so there is no index to keep consistent when a subtree moves. A move is two map deletions and two pointer writes.

```mermaid title="Resolve a path"
flowchart LR
  Input[/a/b/c.txt] --> Split[Split segments]
  Split --> Root[Start at root]
  Root --> Walk[Walk each segment]
  Walk --> Missing{Missing node}
  Missing -->|yes| Error[ENOENT]
  Missing -->|no| Leaf[Return leaf]
```

```mermaid title="One workspace as a node tree"
flowchart TD
  Root[workspace root] --> Src[src]
  Root --> Docs[docs]
  Src --> Index[index.ts]
  Src --> Util[util.ts]
  Docs --> Readme[README.md]
  Util --> Guard[guard.ts]
```

```mermaid title="Move a subtree as pointer rewiring"
sequenceDiagram
  participant C as Client
  participant F as File system
  participant T as Target directory
  C->>F: move /src to /lib/src
  F->>F: resolve source and target parent
  F->>F: walk target ancestors looking for source
  alt target is inside source
    F-->>C: EINVAL and nothing changes
  else safe
    F->>F: unlink from old parent
    F->>T: attach node under new name
    F-->>C: ok
  end
```

That sequence is the reason a move never copies content: the subtree is a set of objects, and the only mutation is the parent pointer of its root. In a database with materialized paths, the same move is a prefix rewrite for every descendant — which is why the persistence section treats a move as a heavier operation there.

## Requirements

- Create and remove directories.
- Create, read, write, append, and delete files.
- List directory contents.
- Move and copy files or directories.
- Resolve absolute and relative paths.
- Enforce permissions.
- Search by name or content.
- Reject illegal names and path escapes.
- Detect concurrent modification of the same file.

## Core entities

```mermaid title="File system model"
classDiagram
  class Node {
    +name
    +type
    +parent
    +children
    +content
    +mode
    +ownerId
    +version
  }
  class FileSystem {
    +mkdir(path)
    +writeFile(path, content)
    +readFile(path)
    +list(path)
    +move(from, to)
    +remove(path)
  }
  class Permissions {
    +owner
    +group
    +mode
    +canRead(user)
  }
  FileSystem --> Node
  Node --> Node
  Node --> Permissions
```

## Core implementation: the tree

```ts tab="Tree implementation" group="fs-core" groupTitle="The node tree, permissions, and the guards that stop data loss"
type NodeType = "dir" | "file";

interface FsNode {
  name: string;
  type: NodeType;
  parent: FsNode | null;
  children: Map<string, FsNode>;
  content: string;
  mode: number;
}

function createNode(name: string, type: NodeType, parent: FsNode | null, mode = 0o755): FsNode {
  return { name, type, parent, children: new Map(), content: "", mode };
}

export class InMemoryFileSystem {
  private readonly root = createNode("/", "dir", null);

  private resolve(path: string): FsNode {
    const parts = path.split("/").filter(Boolean);
    let current = this.root;
    for (const part of parts) {
      if (part === ".") continue;
      if (part === "..") {
        // Clamped at the root, the way a chroot behaves. The API layer still
        // rejects paths that normalize above the workspace root before they
        // get here, because clamping silently accepts a hostile path.
        current = current.parent ?? this.root;
        continue;
      }
      const next = current.children.get(part);
      if (!next) throw new Error("ENOENT");
      current = next;
    }
    return current;
  }

  mkdir(path: string) {
    const parent = this.resolve(parentPath(path));
    const name = baseName(path);
    if (parent.children.has(name)) throw new Error("EEXIST");
    parent.children.set(name, createNode(name, "dir", parent));
  }

  writeFile(path: string, content: string) {
    const parent = this.resolve(parentPath(path));
    const name = baseName(path);
    const existing = parent.children.get(name);
    if (existing) {
      if (existing.type !== "file") throw new Error("EISDIR");
      existing.content = content;
      return;
    }
    const file = createNode(name, "file", parent, 0o644);
    file.content = content;
    parent.children.set(name, file);
  }

  readFile(path: string): string {
    const node = this.resolve(path);
    if (node.type !== "file") throw new Error("EISDIR");
    return node.content;
  }

  list(path: string): string[] {
    const node = this.resolve(path);
    if (node.type !== "dir") throw new Error("ENOTDIR");
    return [...node.children.keys()].sort();
  }

  remove(path: string) {
    const node = this.resolve(path);
    if (!node.parent) throw new Error("EPERM");
    node.parent.children.delete(node.name);
  }
}

function parentPath(path: string) {
  const parts = path.split("/").filter(Boolean);
  parts.pop();
  return `/${parts.join("/")}`;
}

function baseName(path: string) {
  return path.split("/").filter(Boolean).at(-1) ?? "/";
}
```

```ts tab="Permissions" group="fs-core"
export interface Principal {
  userId: string;
  isAdmin: boolean;
}

type Action = "read" | "write";

const OWNER_BITS: Record<Action, number> = { read: 0o400, write: 0o200 };
const GROUP_BITS: Record<Action, number> = { read: 0o040, write: 0o020 };

/**
 * Mode bits are the cheap half of the check. The expensive half is the
 * answer to "who is the owner of a node three levels up", and that has to be
 * answered before you get here.
 */
export function assertAccess(node: FsNode, principal: Principal, action: Action) {
  if (principal.isAdmin) return;

  const bits = node.ownerId === principal.userId ? OWNER_BITS : GROUP_BITS;
  if ((node.mode & bits[action]) === 0) throw new Error("EACCES");
}

/**
 * Every write path calls this, not just the HTTP handler: a background job
 * that writes a snapshot must obey the same rules as the editor.
 */
export function assertWritable(node: FsNode, principal: Principal) {
  if (node.type === "dir") throw new Error("EISDIR");
  assertAccess(node, principal, "write");
}
```

```ts tab="Move and remove guards" group="fs-core"
/**
 * Two small changes to the core class make it extensible: the `FsNode`
 * interface and the `parentPath`/`baseName` helpers are exported, and
 * `private resolve` becomes `protected resolve`. Nothing else changes.
 */
export function isDescendant(candidate: FsNode, node: FsNode): boolean {
  let current: FsNode | null = candidate;
  while (current) {
    if (current === node) return true;
    current = current.parent;
  }
  return false;
}

export class GuardedFileSystem extends InMemoryFileSystem {
  /**
   * A move rewires pointers, so the only two ways to corrupt the tree are a
   * cycle and a name collision. Both are checked before anything mutates.
   */
  move(from: string, to: string) {
    const source = this.resolve(from);
    if (!source.parent) throw new Error("EPERM");

    const targetParent = this.resolve(parentPath(to));
    const targetName = baseName(to);
    if (targetParent.type !== "dir") throw new Error("ENOTDIR");
    if (targetParent.children.has(targetName)) throw new Error("EEXIST");
    if (isDescendant(targetParent, source)) throw new Error("EINVAL");

    source.parent.children.delete(source.name);
    source.parent = targetParent;
    source.name = targetName;
    targetParent.children.set(targetName, source);
  }

  remove(path: string, recursive = false) {
    const node = this.resolve(path);
    if (!node.parent) throw new Error("EPERM");
    if (node.type === "dir" && node.children.size > 0 && !recursive) {
      throw new Error("ENOTEMPTY");
    }
    node.parent.children.delete(node.name);
    // Detach the parent pointer so a stale handle cannot keep the subtree
    // reachable, and so a later move of a dead node cannot reattach it.
    node.parent = null;
  }
}
```

The three guards are the whole difference between a demo and an API that keeps its data: a descendant check on `move`, an emptiness check on `remove`, and a normalization check at the boundary. Note that `remove` detaches the parent pointer but leaves the node object reachable from any caller that held it — if a handle can outlive the delete, tag the node with a `deletedAt` and reject operations on it, or index the tree by id and drop the id.

## API layer: Express and NestJS

```ts tab="Express routes" group="fs-api" groupTitle="The same five operations behind both frameworks"
import { Router } from "express";

export function fileRoutes(fs: InMemoryFileSystem) {
  const router = Router();

  router.post("/fs/mkdir", (req, res) => {
    fs.mkdir(req.body.path);
    res.status(201).json({ ok: true });
  });

  router.put("/fs/file", (req, res) => {
    fs.writeFile(req.body.path, req.body.content ?? "");
    res.json({ ok: true });
  });

  router.get("/fs/file", (req, res) => {
    res.json({ content: fs.readFile(String(req.query.path)) });
  });

  router.get("/fs/list", (req, res) => {
    res.json({ entries: fs.list(String(req.query.path)) });
  });

  router.delete("/fs", (req, res) => {
    fs.remove(String(req.query.path));
    res.status(204).end();
  });

  return router;
}
```

```ts tab="NestJS service" group="fs-api"
import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { InMemoryFileSystem } from "../../shared/file-system";

@Injectable()
export class FsService {
  private readonly fs = new InMemoryFileSystem();

  mkdir(path: string) {
    try {
      this.fs.mkdir(path);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
  }

  write(path: string, content: string) {
    this.fs.writeFile(path, content);
  }

  read(path: string) {
    try {
      return this.fs.readFile(path);
    } catch {
      throw new NotFoundException("ENOENT");
    }
  }

  list(path: string) {
    return this.fs.list(path);
  }

  remove(path: string) {
    this.fs.remove(path);
  }
}
```

```ts tab="NestJS controller" group="fs-api"
@Controller("fs")
export class FsController {
  constructor(private readonly fs: FsService) {}

  @Post("mkdir")
  mkdir(@Body() body: { path: string }) {
    return this.fs.mkdir(body.path);
  }

  @Get("file")
  read(@Query("path") path: string) {
    return { content: this.fs.read(path) };
  }
}
```

Mapping errors is part of the design, not a detail. `ENOENT` is a 404, `EEXIST` and `ENOTEMPTY` are 409, `EACCES` is 403, `EINVAL` on a move cycle is 400, and `ENOTDIR`/`EISDIR` are 400. One in-memory tree per process also means the tree is per replica: with four API replicas behind a load balancer, a file written to replica A is invisible to replica B. Keep the in-memory tree as a cache in front of durable metadata, or pin a workspace to one replica.

## Persistence: metadata in a database

```sql tab="PostgreSQL" group="fs-store" groupTitle="Metadata as nodes with materialized paths"
CREATE TABLE fs_nodes (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID REFERENCES fs_nodes (id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL CHECK (type IN ('dir', 'file')),
  content   TEXT,
  mode      INTEGER NOT NULL DEFAULT 420,
  path      TEXT NOT NULL UNIQUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX fs_nodes_parent_idx ON fs_nodes (parent_id, name);

-- Optimistic concurrency for writes coming from two editor tabs.
ALTER TABLE fs_nodes ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX fs_nodes_path_idx ON fs_nodes (path);
```

```ts tab="MongoDB" group="fs-store"
import { Schema, model } from "mongoose";

const FsNodeSchema = new Schema(
  {
    parentId: { type: Schema.Types.ObjectId, ref: "FsNode", default: null },
    name: { type: String, required: true },
    type: { type: String, enum: ["dir", "file"], required: true },
    content: String,
    mode: { type: Number, default: 0o644 },
    path: { type: String, required: true, unique: true },
    version: { type: Number, default: 1 },
  },
  { timestamps: true }
);

FsNodeSchema.index({ parentId: 1, name: 1 });

export const FsNode = model("FsNode", FsNodeSchema);
```

Store the materialized path for fast lookups and the parent id for tree operations. Moving a subtree requires updating the path prefix in a transaction.

```sql title="Move a subtree in one statement"
BEGIN;

-- The guard runs first, inside the same transaction as the rewrite.
SELECT 1
  FROM fs_nodes
 WHERE path = '/lib/src'
   AND path LIKE '/src/%';   -- a hit here means the move would create a cycle

UPDATE fs_nodes
   SET path = '/lib/src' || substr(path, length('/src') + 1),
       updated_at = now(),
       version = version + 1
 WHERE path = '/src' OR path LIKE '/src/%';

COMMIT;
```

MongoDB documents map naturally to nodes. Use a transaction for cross-document moves on a replica set. The relational model wins when you need `LIKE '/src/%'` prefix reads and a unique path constraint; the document model wins when a node and its children are read together and the subtree is small enough to embed or fetch in one aggregation.

## Concurrency: optimistic versioning

Node runs the tree operations synchronously, so a single process cannot interleave them. What it can interleave is a request that reads, awaits something, and writes — two editor tabs saving the same file 40 ms apart.

```ts tab="Versioned writes" group="fs-concurrency" groupTitle="Conflict detection instead of lost updates"
import { Pool } from "pg";

/**
 * The version check is a compare-and-set. A save that read version 7 and finds
 * version 8 has to be rejected with the current content, not silently applied.
 */
export async function writeFileVersioned(
  db: Pool,
  nodeId: string,
  content: string,
  expectedVersion: number
) {
  const { rows } = await db.query(
    `UPDATE fs_nodes
        SET content = $3, version = version + 1, updated_at = now()
      WHERE id = $1 AND type = 'file' AND version = $2
      RETURNING version`,
    [nodeId, expectedVersion, content]
  );

  if (rows[0]) return { ok: true, version: rows[0].version };

  const current = await db.query(
    `SELECT version, content FROM fs_nodes WHERE id = $1`,
    [nodeId]
  );
  if (!current.rows[0]) throw new Error("ENOENT");
  return { ok: false, version: current.rows[0].version, content: current.rows[0].content };
}
```

```ts tab="Tests" group="fs-concurrency"
import test from "node:test";
import assert from "node:assert/strict";
import { GuardedFileSystem } from "../shared/file-system";

test("nested directories and file content round trip", () => {
  const fs = new GuardedFileSystem();
  fs.mkdir("/a");
  fs.mkdir("/a/b");
  fs.writeFile("/a/b/c.txt", "hello");
  assert.equal(fs.readFile("/a/b/c.txt"), "hello");
  assert.deepEqual(fs.list("/a"), ["b"]);
});

test("writing an existing file replaces content", () => {
  const fs = new GuardedFileSystem();
  fs.writeFile("/notes.md", "one");
  fs.writeFile("/notes.md", "two");
  assert.equal(fs.readFile("/notes.md"), "two");
});

test("listing a directory is sorted", () => {
  const fs = new GuardedFileSystem();
  fs.mkdir("/d");
  fs.writeFile("/d/zeta.txt", "");
  fs.writeFile("/d/alpha.txt", "");
  assert.deepEqual(fs.list("/d"), ["alpha.txt", "zeta.txt"]);
});

test("moving a directory into itself fails and changes nothing", () => {
  const fs = new GuardedFileSystem();
  fs.mkdir("/src");
  fs.mkdir("/src/vendor");
  fs.writeFile("/src/vendor/lib.ts", "x");

  assert.throws(() => fs.move("/src", "/src/vendor/src"), /EINVAL/);
  // The guard runs before any mutation, so the subtree is still where it was.
  assert.deepEqual(fs.list("/src/vendor"), ["lib.ts"]);
});

test("moving onto an existing name fails instead of overwriting", () => {
  const fs = new GuardedFileSystem();
  fs.mkdir("/a");
  fs.mkdir("/b");
  fs.writeFile("/b/file.ts", "");
  assert.throws(() => fs.move("/a", "/b"), /EEXIST/);
});

test("deleting a non-empty directory without recursive fails", () => {
  const fs = new GuardedFileSystem();
  fs.mkdir("/docs");
  fs.writeFile("/docs/readme.md", "");
  assert.throws(() => fs.remove("/docs"), /ENOTEMPTY/);
  fs.remove("/docs", true);
  assert.throws(() => fs.list("/docs"), /ENOENT/);
});

test("dot dot is clamped at the root, so the API must reject it earlier", () => {
  const fs = new GuardedFileSystem();
  fs.writeFile("/../../passwd", "x");
  // The tree clamps at the root: this lands at /passwd, not outside the tree.
  assert.deepEqual(fs.list("/"), ["passwd"]);
  assert.equal(fs.readFile("/passwd"), "x");
});
```

The test that matters most in review is the fourth one. A `move` without the descendant check passes every other test in this list and destroys a workspace the first time a client sends a self-referential path.

## Concurrency and edge cases

- **Concurrent writes** — use a per-node version or a lock keyed by path.
- **Move cycles** — reject moving a directory into its own descendant.
- **Delete non-empty directory** — require recursive or return `ENOTEMPTY`.
- **Name limits** — reject empty names, `/`, and `.`/`..` as stored names.
- **Permissions** — check the mode bits at every operation; root bypasses by convention.
- **Per-process tree** — with more than one API replica, the in-memory tree is a cache, not the record.
- **Stale handles** — a deleted node still referenced by a caller must be unusable.
- **Case sensitivity** — decide once. Two nodes named `README.md` and `readme.md` on a case-insensitive client is a support ticket.
- **Long paths** — cap total path length and segment count; a 10,000-segment path is a denial-of-service vector on the recursive walk.

## Production notes

- **Normalize before you resolve.** Reject null bytes, backslashes, absolute paths outside the workspace root, and `..` segments that would cross it. Every path-based vulnerability in a file API starts with a path the tree accepted.
- **Content out of the tree.** Keep content in object storage keyed by content hash once files exceed a few hundred kilobytes, and keep the tree for names and metadata. A tree that holds 200 MB of blobs cannot be replicated or snapshotted cheaply.
- **Snapshots and undo.** Version each file instead of rewriting in place when the product promises undo. A `fs_versions` table with `(node_id, version, content_ref, created_at)` is enough, and it makes "restore this file" a read.
- **Workspace isolation.** One tree per workspace, never a global tree with workspace prefixes. Isolation at the data structure level is what prevents a path bug in one workspace from touching another.
- **Quotas.** Enforce inode count and byte count at write time, in the same transaction as the write. A quota checked before the write is a quota that can be exceeded by concurrency.
- **Deletes are soft first.** Mark deleted, close any open handles, then purge. Hard delete first is how a crash during a recursive delete leaves half a tree.
- **Listing pagination.** `list` on a directory with 50,000 entries is a slow response and a slow render. Page it and return a cursor, or the file tree UI becomes the bottleneck rather than the tree.

## Bottlenecks

- **Depth of the walk.** A deep path costs one map lookup per segment. It is microseconds until somebody writes a 2,000-segment path.
- **Wide directories.** Listing is O(entries) plus a sort. A build output directory with 100,000 files turns `list` into the hottest endpoint.
- **Recursive deletes.** Freeing a large subtree blocks the event loop in one synchronous loop. Chunk the work across ticks or unlink the root and let a background sweep collect.
- **Prefix rewrites in SQL.** A move of a directory with 8,000 descendants is an 8,000-row update plus index maintenance. Do it in a transaction and accept the latency, or store only `parent_id` and compute paths on read.
- **Unique path index contention.** Two clients creating `/a/b` at the same time serialise on the index entry. That is the desired outcome, but the conflict must return 409 and not a 500.
- **JSON body size on write.** A whole-file save of a large file is a large request body. Chunked or diff-based writes matter once files grow.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Trie / node tree | O(depth) path operations | Memory overhead |
| Materialized path in SQL | Fast prefix queries | Path updates on move |
| In-memory | Fastest | Not durable, per process |
| Mongo nodes | Flexible and document-shaped | Transactions for moves |
| Content in DB | Simple and searchable | Large blobs belong elsewhere |
| Parent pointer only | Moves are O(1) | Subtree listing needs recursion |
| Soft delete | Undo and audit | Every read filters, and purge is needed |
| Optimistic versioning | No locks, detects conflicts | Callers must handle ECONFLICT |
| Pessimistic locks | Simple callers | Leases, timeouts, and lost locks |
| Per-workspace tree | Isolation | More objects to manage |

## Common mistakes

- Checking the destination path with a string prefix test (`startsWith`) instead of an identity walk over ancestors.
- Normalizing paths after resolving them instead of before.
- Letting `remove` free a directory with children without saying so.
- Storing one global tree for all users and relying on prefixes for isolation.
- Assuming the in-memory tree is shared across API replicas.
- Writing file content into the same table as metadata without a size cap.
- Listing a huge directory with no pagination.
- Handing out node references that survive a delete.
- Treating `..` as an error in the tree but forgetting to validate it at the HTTP boundary.
- Forgetting the unique `(parent_id, name)` style constraint, so two children with the same name become possible.

## Metrics to watch

| Metric | Why it matters | Alert threshold |
| --- | --- | --- |
| `resolve` and `list` p99 | The operations users feel | above 12 ms |
| Path operations per second per sandbox | A runaway client loop | above the expected ceiling |
| Error mix by code | `ENOENT` is normal, `EACCES` and `EINVAL` are not | `EINVAL` above zero |
| Tree size and node count per workspace | Memory and quota pressure | above the workspace quota |
| Move latency for large subtrees | Prefix rewrite cost | above 500 ms |
| Version conflicts per file | Two tabs editing, or a broken client | above 5 percent of saves |
| Heap used by trees | Leaked nodes after deletes | steady upward slope |
| Object storage operations for content | Blob path health and cost | error rate above 0.1 percent |

Verification before a release: a test that moves a directory into its own descendant and asserts nothing changed, a test that deletes a non-empty directory without recursive and asserts `ENOTEMPTY`, a test that writes `../../etc/passwd` and asserts the file lands inside the workspace root, and a property test that generates random path sequences and asserts `list` and `resolve` agree with a reference model.

## Key takeaways

- Model paths as a tree with explicit node types.
- Path resolution is the core operation; validate `..` escapes.
- Moves and deletes need cycle and non-empty checks.
- Keep metadata in the database and large blobs in object storage.
- The descendant guard on `move` is the one check that prevents silent data loss.
- Version every write, and decide what a conflict looks like to the client before you ship.

## Next

Read [Design a task scheduler](/topics/design-a-task-scheduler) for scheduling and worker coordination.
