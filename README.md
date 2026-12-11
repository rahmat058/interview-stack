# Interview Stack

A content-first engineering interview workspace built from the outlines in `content/catalog/` and the authored lessons in `content/topics/`.

**Learn the stack. Explain the trade-offs.**

## What is in this build

- **7 outline tracks** from 7 source markdown files: software engineering core, frontend, backend/system design, Node.js/JavaScript, full-stack toolkit, must-know checklist, and senior frontend/databases.
- **41 sections · 721 outline items · 655 canonical topics.**
- **12 authored lessons** across Node.js, Express, and NestJS, with syntax-highlighted code, Mermaid diagrams, TOC/scroll-spy, and an animated lesson tree.
- **43 authored questions** with model answers, senior follow-ups, and common mistakes, grouped by lesson and topic.
- **82 outline questions + 8 challenges** with self-answer space and self-ratings.
- **20 LLD/HLD design canvases + 20 production-scenario canvases.**
- **111 Git/Linux/Docker/Kubernetes commands** with hints, copy buttons, and risk flags.
- **Local-first progress:** bookmarks, status, confidence, prompt checks, notes, question attempts, design canvases, streaks, and JSON export/import. No account, server, or database.

Outline topics without a lesson keep the study-sheet experience. Topics covered by a lesson render the lesson at the same `/topics/[slug]` URL, so links and progress keys stay stable.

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
| `pnpm content:lessons` | Render lessons and questions into `content/generated/` |
| `pnpm content:search` | Merge catalog, lessons, and questions into `public/search-index.json` |
| `pnpm content:build` | Run all three content stages |
| `pnpm content:check` | Validate the catalog, lessons, questions, and search index |

## Content pipeline

```text
content/catalog/*.md            →  content/curriculum.json
content/topics/**/*.md          →  content/generated/lessons/**
content/questions/**/*.md       →  content/generated/questions/**
                                      │
                                      ▼
                               public/search-index.json
```

- `scripts/build-content.mjs` keeps the original outline parser (BOM/CRLF handling, escaped headings, nested lists, title fixes) and emits the canonical curriculum.
- `scripts/build-lessons.mjs` renders authored Markdown at build time: Shiki code, heading IDs/TOC, and Mermaid figure placeholders. Each lesson becomes its own JSON document plus a generated loader map.
- `scripts/build-questions.mjs` parses the question blocks under `content/questions/`, renders model answers, and writes one JSON document per question.
- `scripts/build-search.mjs` merges catalog, lesson, and authored-question entries.
- `scripts/validate-lessons.mjs` fails the build on unknown topic mappings, slug collisions, missing answers, broken TOC ids, or missing search entries.

Generated files are committed so cold clones and IDE type-checking work. A content hash cache under `content/generated/.cache.json` (gitignored) keeps rebuilds fast.

See [`content/README.md`](content/README.md) for the lesson and question authoring format.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Overview, real counts, tracks, practice surfaces, content status |
| `/tracks` · `/tracks/[track]` | Track catalogue and section/item browser |
| `/topics` | Guided lesson hub plus the searchable canonical topic library |
| `/topics/[slug]` | Authored lesson (when available) or the canonical study sheet |
| `/questions` | Guided questions with model answers, plus the outline self-practice bank |
| `/questions/[slug]` | Authored question detail with revealable model answer and follow-ups |
| `/system-design` · `/system-design/[slug]` | LLD/HLD/scenario catalogue and structured canvas |
| `/commands` | Git/Linux/Docker/Kubernetes cheatsheets |
| `/progress` | Local dashboard, export/import/reset |
| `/search` | Full-page search over the same index as the ⌘K palette |
| `/roadmap` | Content status, authoring workflow, and deferred phases |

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

The 12 lessons are a seed for the backend path. Additional tracks, subjects, lessons, and questions are additive: add Markdown, run `pnpm content:build`, and the validation pipeline checks the result.

See `/roadmap` for the current status and the phase plan.
