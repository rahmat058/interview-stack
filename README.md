# Interview Stack

A content-first engineering interview workspace built from the outlines in `content/catalog/` and the authored lessons in `content/topics/`.

**Learn the stack. Explain the trade-offs.**

## What is in this build

- **7 outline tracks · 35 subjects** from 7 source markdown files: software engineering core, frontend, backend/system design, Node.js/JavaScript, full-stack toolkit, must-know checklist, and senior frontend/databases.
- **41 sections · 721 outline items · 655 canonical topics.**
- **89 authored lessons** across all 7 tracks — including Redis, Docker, and Kafka — with tabbed code examples, syntax-highlighted snippets, Mermaid diagrams, production scenarios, bottlenecks, trade-offs, metrics, TOC/scroll-spy, and an animated lesson tree.
- **87 authored MCQs** — 67 lesson-scoped and 20 catalog-scoped — all using one markdown contract with four options, a model answer, senior follow-ups, and common mistakes.
- **82 outline questions + 8 challenges** rendered in the same MCQ pattern, with self-answer space and self-ratings.
- **20 LLD/HLD design canvases + 20 production-scenario canvases.**
- **111 Git/Linux/Docker/Kubernetes commands** with hints, copy buttons, and risk flags.
- **Local-first progress:** bookmarks, status, confidence, prompt checks, notes, question attempts, design canvases, streaks, and JSON export/import. No account, server, or database.

Outline topics without a lesson keep the study-sheet experience. Topics covered by a lesson render the lesson at the same `/topics/[slug]` URL, so links and progress keys stay stable.

### One MCQ contract

Every question — catalog item or lesson practice — is authored as markdown under `content/questions/`:

- `content/questions/<track>/<subject>/NN-<lesson>.md` for lesson-scoped practice
- `content/questions/catalog/<track>/<section>.md` for catalog items, bound by a `**Topic:** <slug>` line

The build enforces exactly four distinct options, one `[x]`, required difficulty/tags, short and detailed answers, follow-ups, and common mistakes. `content/outline-mcqs.mjs` remains only as a fallback for topics that have not been migrated to markdown yet; migrated topics take precedence automatically.

### Coverage status

`pnpm content:coverage` prints the exact backlog: catalog MCQs, lesson coverage, lesson question banks, command sheets, topic answers, and lessons missing diagrams/callouts. All **89 / 89 lessons** currently pass the style checks (diagram plus INFO/WARNING callouts); the remaining gap is the legacy catalog MCQ migration, currently **20 / 655**. Run with `-- --enforce` to fail when coverage is incomplete.

## Stack

- Next.js **16.5.1** App Router with Cache Components and Partial Prefetching
- React 19 + TypeScript
- Tailwind CSS v4 (`@tailwindcss/turbopack`)
- `lucide-react` icons
- Build-time Markdown: `unified`, `remark`, `rehype`, `gray-matter`
- Build-time syntax highlighting: `shiki`
- Client-rendered diagrams: `mermaid` (lazy-loaded only on pages with diagrams)

## Quick start

Requires Node.js 20.9+ and pnpm 11.

```bash
pnpm install
pnpm dev
```

Open <http://localhost:3000>. `pnpm dev` regenerates all content before starting Next.js.

## Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Build all content, then start the dev server |
| `pnpm build` | Build content, validate it, then create the production build |
| `pnpm start` | Serve the production build |
| `pnpm lint` | Run ESLint |
| `pnpm typecheck` | Run `tsc --noEmit` |
| `pnpm content:catalog` | Parse `content/catalog/*.md` into `content/curriculum.json` |
| `pnpm content:lessons` | Render lessons, then build lesson-scoped and catalog-scoped questions |
| `pnpm content:guides` | Build the normalization topic guides |
| `pnpm content:search` | Merge catalog, lessons, guides, and questions into `public/search-index.json` |
| `pnpm content:build` | Run every content stage (catalog runs twice so migrated MCQs are re-attached) |
| `pnpm content:check` | Validate the catalog, lessons, guides, questions, and coverage |
| `pnpm content:coverage` | Print the coverage matrix and write `content/generated/coverage.json` |

## Content pipeline

```text
content/catalog/*.md            →  content/curriculum.json
content/topics/**/*.md          →  content/generated/lessons/**
content/questions/**/*.md       →  content/generated/questions/**
content/topic-guides/*.md       →  content/generated/topic-guides/**
                                      │
                                      ▼
                               public/search-index.json
```

- `scripts/build-content.mjs` keeps the original outline parser (BOM/CRLF handling, escaped headings, nested lists, title fixes) and emits the canonical curriculum. It prefers a migrated catalog MCQ and falls back to `content/outline-mcqs.mjs` per topic.
- `scripts/build-lessons.mjs` renders authored Markdown at build time: Shiki code, heading IDs/TOC, Mermaid figure placeholders, and grouped code-tab panels from fence metadata. Each lesson becomes its own JSON document plus a generated loader map.
- `scripts/build-questions.mjs` parses both question scopes, binds catalog questions to canonical topics, rotates option order deterministically, and writes one JSON document per question.
- `scripts/build-search.mjs` merges catalog, lesson, guide, and question entries.
- `scripts/validate-lessons.mjs` fails the build on unknown topic mappings, slug collisions, missing answers, broken TOC ids, or missing search entries.
- `scripts/validate-coverage.mjs` reports catalog MCQ coverage, lesson coverage, command sheets, answer sheets, and lessons missing diagrams or callout cards.

The question contract is enforced at parse time: four distinct options, exactly one correct, required metadata, short and detailed answers, follow-ups, and common mistakes. A malformed question fails `pnpm content:build`, not the UI.

Generated files are committed so cold clones and IDE type-checking work. A content hash cache under `content/generated/.cache.json` (gitignored) keeps rebuilds fast.

See [`content/README.md`](content/README.md) for the lesson and question authoring format.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Overview, real counts, tracks, practice surfaces, content status |
| `/topics` | Track cards; pick a track to open its table of contents |
| `/topics/track/[track]` | Table of contents for one track: guided lessons, the canonical topic table, and the curriculum outline |
| `/topics/library` | Full canonical topic directory with track/kind filters |
| `/topics/[slug]` | Authored lesson (when available) or the canonical study sheet |
| `/questions` | Track cards; pick a track to open its question table of contents |
| `/questions/track/[track]` | Table of contents for one track: guided MCQs and the outline bank, with per-question status |
| `/questions/library` | Searchable and filterable guided + outline question bank |
| `/questions/[slug]` | Question detail with revealable model answer, follow-ups, and common mistakes |
| `/system-design` · `/system-design/[slug]` | LLD/HLD/scenario catalogue and structured canvas |
| `/topics/dsa-patterns` | Entry point to the 10-lesson DSA path: logic, patterns, complexity, arrays/strings, revision, and identification |
| `/vibecoding` | Frontend and backend startup guardrails, prompt folders with Markdown preview, and the 15-step playbook |
| `/commands` | Git/Linux/Docker/Kubernetes cheatsheets |
| `/progress` | Local dashboard, export/import/reset |
| `/search` | Full-page search over the same index as the ⌘K palette |
| `/roadmap` | Content status, authoring workflow, and deferred phases |

`/tracks` and `/tracks/[track]` are retired; `next.config.ts` redirects them to `/topics` and `/topics/track/[track]` so old links keep working.

The ⌘K / Ctrl+K palette is mounted globally in the app shell.

## Progress model

Everything is stored under the localStorage key `interview-stack.progress.v1`.

- Topic status: `new`, `learning`, `review`, `mastered`
- Confidence: 0–5
- Prompt checks, topic/lesson notes
- Question attempts and self-ratings (`nailed`, `partial`, `missed`)
- Design canvas sections and per-section checks
- Bookmarks and a daily study streak
- Export/import as JSON from `/progress`

Lesson progress reuses the topic slice keyed by the lesson URL slug. Authored questions use namespaced ids (`q:<track>/<subject>/<lesson>/<question>`), so adding or reordering outline items never orphans them. Cross-tab updates are picked up through the `storage` event.

## Static by design

`app/layout.tsx` exports:

```ts
export const ensureStatic = "navigation";
```

With Next.js Cache Components, this makes the build fail if a route starts using request-time data. Markdown and syntax highlighting run only in the build scripts; every dynamic route exports `generateStaticParams`. The build output should show static routes (`○`).

Mermaid diagrams are plain build-time placeholders in the HTML. A single small client island hydrates them, re-renders on theme change, and falls back to the diagram source if rendering fails. The Mermaid library is dynamically imported only on pages that contain diagrams.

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

The 89 lessons cover all 7 tracks and 35 subjects, including the Redis, Docker, and Kafka additions. Catalog MCQ migration is still in progress: add a markdown question under `content/questions/catalog/<track>/<section>.md`, run `pnpm content:build`, and the coverage report updates. The blocking rules (four options, one correct, required answers, topic binding, unique slugs) are already enforced; full coverage is tracked by `pnpm content:coverage` and flips to blocking with `-- --enforce`.

See `/roadmap` for the current status and the phase plan.
