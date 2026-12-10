# Interview Stack

A content-first engineering interview workspace built from the outlines in `topics/`.

**Learn the stack. Explain the trade-offs.**

## What is in this build

- **7 tracks** generated from 7 source markdown files: software engineering core, frontend, backend/system design, Node.js/JavaScript, full-stack toolkit, must-know checklist, and senior frontend/databases.
- **39 sections · 669 outline items · 605 canonical topics.**
- **90 questions/challenges** with self-answer space and self-ratings.
- **20 LLD/HLD design canvases + 20 production-scenario canvases.**
- **59 Git/Linux commands** with hints, copy buttons, and risk flags.
- **Local-first progress:** bookmarks, status, confidence, prompt checks, notes, question attempts, design canvases, streaks, and JSON export/import. No account, server, or database.

The source files are outlines, not lessons. The UI is explicit about that: every topic page gives you a structured study sheet and marks reference answers as pending.

## Stack

- Next.js **16.5.1** App Router with Cache Components and Partial Prefetching
- React 19 + TypeScript
- Tailwind CSS v4 (`@tailwindcss/turbopack`)
- `lucide-react` icons

## Quick start

Requires Node.js 20.9+ and pnpm 11.

```bash
pnpm install
pnpm dev
```

Open <http://localhost:3000>. `pnpm dev` regenerates the curriculum before starting Next.js.

## Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Build content, then start the dev server |
| `pnpm build` | Build content, validate it, then create the production build |
| `pnpm start` | Serve the production build |
| `pnpm lint` | Run ESLint |
| `pnpm typecheck` | Run `tsc --noEmit` |
| `pnpm content:build` | Parse `topics/*.md` into `content/curriculum.json` and `public/search-index.json` |
| `pnpm content:check` | Validate counts, topic references, slugs, and search index invariants |

## Content pipeline

```text
topics/*.md
   │  scripts/build-content.mjs
   ▼
content/curriculum.json   ← typed server data
public/search-index.json  ← client search index (lazy fetch)
```

The parser intentionally handles the quirks in the source files:

- BOM and CRLF/LF normalization
- escaped `\.` headings
- two-H1 files
- H2/H3 sub-sections
- ordered, unordered, and nested lists
- trailing two-space hard breaks
- `(0 of N)` source counters
- bold challenge prompts
- `Symptom - Fix` pairs
- inline-code-only command rows
- explicit title fixes (for example, `Write Ahed Logging` → `Write-Ahead Logging`)

Generated files are committed so cold clones and IDE type-checking work. Re-run `pnpm content:build` after editing a source file.

The parser is conservative: unrecognized lines become warnings instead of disappearing. `pnpm content:check` fails on missing source files, empty sections, invalid slugs, dangling references, or unexpectedly small counts.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Overview, real counts, tracks, practice surfaces, content status |
| `/tracks` · `/tracks/[track]` | Track catalogue and section/item browser |
| `/topics` · `/topics/[slug]` | Searchable topic library and canonical study sheet |
| `/questions` | Question bank with self-answers and self-ratings |
| `/system-design` · `/system-design/[slug]` | LLD/HLD/scenario catalogue and structured canvas |
| `/commands` | Git/Linux cheatsheets |
| `/progress` | Local dashboard, export/import/reset |
| `/search` | Full-page search over the same index as the ⌘K palette |
| `/roadmap` | Content status, authoring workflow, and deferred phases |

The ⌘K / Ctrl+K palette is mounted globally in the app shell.

## Progress model

Everything is stored under the localStorage key `interview-stack.progress.v1`.

- Topic status: `new`, `learning`, `review`, `mastered`
- Confidence: 0–5
- Prompt checks, topic notes
- Question attempts and self-ratings (`nailed`, `partial`, `missed`)
- Design canvas sections and per-section checks
- Bookmarks and a daily study streak
- Export/import as JSON from `/progress`

Cross-tab updates are picked up through the `storage` event. If localStorage is unavailable, the UI degrades to in-memory state and shows a warning on `/progress`.

## Static by design

`app/layout.tsx` exports:

```ts
export const ensureStatic = "navigation";
```

With Next.js Cache Components, this makes the build fail if a route starts using request-time data. All filtering and search happen on the client, and every dynamic route exports `generateStaticParams`. The build output should show static routes (`○`).

## Deploying

Set `NEXT_PUBLIC_SITE_URL` to the public origin so canonical URLs, Open Graph metadata, `robots.txt`, and `sitemap.xml` are correct:

```bash
NEXT_PUBLIC_SITE_URL=https://your-domain.example pnpm build
```

The default is `http://localhost:3000`.

## What is deliberately not built

- Authentication, accounts, or cross-device sync
- A database or admin CMS
- Mock interview sessions and AI evaluation
- Spaced repetition
- Authored/reviewed reference answers

The data model already has an `authored` flag, and the generator detects `content/answers/<topic-slug>.md` when a reviewed answer file exists. Rendering authored answers is a Phase 2 task; the routes and progress model will not need to change.

See `/roadmap` for the current status and the phase plan.
