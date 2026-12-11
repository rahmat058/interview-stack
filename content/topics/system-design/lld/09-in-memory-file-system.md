---
title: Design an in-memory file system
summary: A directory tree with files and folders, path resolution, permissions, search, and Express plus NestJS APIs backed by PostgreSQL and MongoDB.
difficulty: advanced
topic: design-an-in-memory-file-system
catalogTracks: [backend-system-design]
tags: [system-design, lld, file-system, trie, express, nestjs, postgresql, mongodb]
objectives:
  - Model directories, files, and paths efficiently
  - Implement create, read, write, move, and delete
  - Handle permissions and concurrent updates
  - Persist metadata in PostgreSQL and MongoDB
---

## Overview

An in-memory file system stores a tree of directories and files. Path resolution, directory listing, moves, and deletes are the core operations. The classic data structure is a trie keyed by path segment, with each node representing a directory or file.

## Requirements

- Create and remove directories.
- Create, read, write, append, and delete files.
- List directory contents.
- Move and copy files or directories.
- Resolve absolute and relative paths.
- Enforce permissions.
- Search by name or content.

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

## Path resolution

Split the path on `/`, ignore empty segments, and walk from the root. Reject `..` escapes above the root. Keep a `Node` with `type: "dir" | "file"`, an optional `children` map, and file content.

```mermaid title="Resolve a path"
flowchart LR
  Input[/a/b/c.txt] --> Split[Split segments]
  Split --> Root[Start at root]
  Root --> Walk[Walk each segment]
  Walk --> Missing{Missing node}
  Missing -->|yes| Error[ENOENT]
  Missing -->|no| Leaf[Return leaf]
```

## Core implementation

```ts title="shared/file-system.ts"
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

## Express implementation

```ts title="express/fs/fs.routes.ts"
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

## NestJS implementation

```ts title="nestjs/fs/fs.service.ts"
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

```ts title="nestjs/fs/fs.controller.ts"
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

## PostgreSQL persistence

```sql title="postgres/file_system.sql"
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
```

Store the materialized path for fast lookups and the parent id for tree operations. Moving a subtree requires updating the path prefix in a transaction.

## MongoDB persistence

```ts title="mongo/fs-node.model.ts"
import { Schema, model } from "mongoose";

const FsNodeSchema = new Schema(
  {
    parentId: { type: Schema.Types.ObjectId, ref: "FsNode", default: null },
    name: { type: String, required: true },
    type: { type: String, enum: ["dir", "file"], required: true },
    content: String,
    mode: { type: Number, default: 0o644 },
    path: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

FsNodeSchema.index({ parentId: 1, name: 1 });

export const FsNode = model("FsNode", FsNodeSchema);
```

MongoDB documents map naturally to nodes. Use a transaction for cross-document moves on a replica set.

## Concurrency and edge cases

- **Concurrent writes** — use a per-node version or a lock keyed by path.
- **Move cycles** — reject moving a directory into its own descendant.
- **Delete non-empty directory** — require recursive or return `ENOTEMPTY`.
- **Name limits** — reject empty names, `/`, and `.`/`..` as stored names.
- **Permissions** — check the mode bits at every operation; root bypasses by convention.

## Tests

- Create nested directories and read files back.
- Writing to an existing file replaces content.
- Listing a directory is sorted.
- Moving a directory into itself fails.
- Deleting a missing path returns `ENOENT`.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Trie / node tree | O(depth) path operations | Memory overhead |
| Materialized path in SQL | Fast prefix queries | Path updates on move |
| In-memory | Fastest | Not durable |
| Mongo nodes | Flexible and document-shaped | Transactions for moves |
| Content in DB | Simple and searchable | Large blobs belong elsewhere |

## Key takeaways

- Model paths as a tree with explicit node types.
- Path resolution is the core operation; validate `..` escapes.
- Moves and deletes need cycle and non-empty checks.
- Keep metadata in the database and large blobs in object storage.

## Next

Read [Design a task scheduler](/topics/design-a-task-scheduler) for scheduling and worker coordination.
