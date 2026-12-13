# Content authoring

There are four content surfaces:

| Directory | Purpose | Output |
| --- | --- | --- |
| `content/catalog/` | Seven outline source files parsed by the legacy outline parser | `content/curriculum.json` |
| `content/topics/` | Authored, topic-wise lessons | `content/generated/lessons/**` |
| `content/questions/` | Authored question sets grouped by lesson | `content/generated/questions/**` |
| `content/topic-guides/` | Authored study guides for selected canonical topics | `content/generated/topic-guides/**` |

The search index is produced from all four by `scripts/build-search.mjs`.

## Lesson tracks and subjects

`content/topics/_tracks.json` defines the lesson navigation:

```json
[
  {
    "id": "backend-engineering",
    "title": "Backend Engineering",
    "description": "Runtime internals, HTTP APIs, and the frameworks you build them with.",
    "icon": "Server",
    "accent": "violet",
    "order": 1,
    "subjects": [
      {
        "id": "nodejs",
        "title": "Node.js",
        "description": "The runtime, the event loop, async I/O, streams, and scaling.",
        "order": 1
      }
    ]
  }
]
```

Add a subject here before creating its directory. Current additions include Redis under Databases, Docker under Full-Stack Toolkit, and Kafka under Software Engineering Core.

## Lesson files

```text
content/topics/<track>/<subject>/NN-<lesson-slug>.md
```

The numeric prefix controls order and is stripped from the lesson slug. Each file needs frontmatter:

```yaml
---
title: The event loop, microtasks, and timer ordering
summary: How Node.js turns one JavaScript thread into ordered phases.
difficulty: intermediate          # beginner | intermediate | advanced
topic: what-is-the-event-loop     # optional canonical topic slug
catalogTracks: [nodejs-javascript] # optional catalog tracks that surface the lesson on /tracks/[track]
covers: [arrays, strings]         # optional canonical topics this lesson covers
tags: [node, event-loop, async]
prerequisites: []                 # optional lesson file slugs
objectives:
  - Name the phases of a Node.js event-loop tick
---
```

`catalogTracks` is how a lesson appears in the "Guided lessons" section of a
catalog track page. Use the catalog track slug(s) from `content/curriculum.json`
— for example `backend-system-design`, `nodejs-javascript`, or
`senior-frontend-databases`. A lesson can belong to more than one catalog track.

`covers` is optional and feeds `pnpm content:coverage`. Use exact canonical topic
slugs from `content/curriculum.json`; a topic may be listed by more than one
lesson.

URL rules:

- With `topic`, the lesson is served at `/topics/<topic>` and takes over that canonical topic page.
- Without `topic`, the lesson is served at `/topics/<lesson-slug>`, and that slug must not collide with a canonical topic.
- At most one lesson may map to a canonical topic.
- `topic` must exist in `content/curriculum.json`.

Body conventions:

- Start sections at `##`; they become the table of contents. `###` entries are nested in the TOC.
- The page title comes from frontmatter, not an H1.
- Use GitHub-flavored Markdown: lists, tables, blockquotes, task lists.
- Raw HTML is dropped. Use Markdown and fenced code instead.

### Callouts

Wrap a note in a blockquote and start it with a GitHub-style alert marker. It renders as a colored card with an icon and a title.

```md
> [!WARNING]
> Never rebase a shared branch. Merge `main` instead.
```

Supported types: `NOTE`, `INFO`, `TIP` / `HINT`, `IMPORTANT`, `WARNING`, `CAUTION` / `DANGER` / `ERROR`.

A blockquote that starts with a plain label also works: `> Hint: …`, `> Note: …`, `> Warning: …`, `> Info: …`, `> Tip: …`, and so on. Plain blockquotes without a label keep the default quote style.

### Code fences

Shiki highlights these languages: `javascript`, `typescript`, `jsx`, `tsx`, `json`, `bash`, `http`, `sql`, `lua`, `yaml`, `diff`, `css`, `html`, `markdown`. Aliases such as `js`, `ts`, `sh`, and `yml` work. Unknown languages render as plain code.

Add a title when it helps:

````md
```ts title="server.ts"
const app = express();
```
````

Every code block gets a copy button automatically.

### Tabbed code groups

Group adjacent code fences into one tabbed panel with `tab` and `group` metadata. The first fence in the group carries `groupTitle`; every fence uses the same `group` id:

````md
```ts tab="Express" group="api" groupTitle="The same guard in both frameworks"
export function idempotency(store: IdempotencyStore) {
  // ...
}
```

```ts tab="NestJS" group="api"
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {}
```
````

Rules:

- The fences must be adjacent with no prose between them. A blank line between fences is fine; a paragraph or list is not.
- A group needs at least two tabs. A single fence with `tab=` stays a plain code block.
- Use one unique `group` id per panel. Label each tab with `tab="..."`.
- `title="..."` can appear before or after `tab`; metadata order does not matter.
- Do not put Mermaid blocks inside a tab group.
- Tab groups work in lessons, questions, and topic guide bodies. The topic-guide frontmatter `codeTabs` panel remains available for a single guide-level comparison.

Use framework variants for framework lessons (Express/NestJS), database variants for data lessons (PostgreSQL/MongoDB), React/Next.js for frontend lessons, and honest variants such as Naive/Production or CLI/Config for conceptual topics.

### Mermaid diagrams

Use a `mermaid` fence. The caption comes from the `title` meta:

````md
```mermaid title="Request lifecycle"
sequenceDiagram
  Client->>Server: GET /users
  Server-->>Client: 200 OK
```
````

- Prefer single-line node labels. Multi-line labels can clip because Mermaid sizes nodes from its own text metrics.
- Diagrams render only in the browser and re-render when the theme changes. If rendering fails, the source remains visible.
- Avoid D3/HTML interactions; `securityLevel` is `strict`.

Recommended body shape: Overview with a real production scenario, What the topic does / does not do, How it works, a tailored diagram, Implementation (tabbed variants), Production notes or Operations, Bottlenecks, Trade-offs, Common mistakes, Metrics or signals to verify, Key takeaways, Next. Add at least one `INFO` and one `WARNING` callout.

## Question files

Mirror the lesson path:

```text
content/questions/<track>/<subject>/NN-<lesson-slug>.md
```

```md
---
lesson: event-loop
---

## Why does process.nextTick() run before a resolved promise?

**Difficulty:** advanced
**Tags:** node, event-loop, microtasks

**Short answer**
Node.js drains the nextTick queue before the promise microtask queue.

**Detailed answer**
...

**Follow-up questions**
1. Where does queueMicrotask run?

**Common mistakes**
- Treating nextTick as a timer.
```

Add the multiple-choice options under an `Options` heading. Mark exactly one correct answer with `[x]`; every other option uses `[ ]`:

```md
**Options**
- [x] The exact answer.
- [ ] A plausible distractor.
- [ ] Another distractor.
```

Questions render as an interactive MCQ with a solution toggle that reveals the full model answer. Option order is rotated deterministically at build time, so the correct answer is not always first.

Rules:

- The frontmatter `lesson` must match the lesson slug (filename without the numeric prefix).
- Each `##` heading is one question.
- `Options` with exactly four distinct entries and exactly one `[x]` is required.
- `Short answer`, `Detailed answer`, `Follow-up questions`, and `Common mistakes` are all required.
- Question ids are namespaced as `q:<track>/<subject>/<lesson>/<question-slug>` for progress storage.
- Question detail URLs are `/questions/<lesson-slug>-<question-slug>` and must be globally unique.
- For a coding problem, put the problem statement before the `**Difficulty:**` line so it renders above the options. Put the full brute-force and optimized solutions in the detailed answer as adjacent tabbed code fences; the lesson page renders the prompt, options, and solution toggle together.

## Catalog question files

Every catalog item gets exactly one MCQ, authored in the same markdown format as lesson questions. Files live at:

```text
content/questions/catalog/<catalog-track>/<section-slug>.md
```

Each `##` block binds to a canonical topic with a `Topic:` metadata line:

```md
## What does a load balancer actually do with a request?

**Difficulty:** intermediate
**Tags:** load-balancing, availability, http
**Topic:** load-balancing

**Options**
- [x] It picks a healthy backend, then forwards or proxies the request.
- [ ] It encrypts the request body so the backend cannot read it.
- [ ] It executes the application code before forwarding.
- [ ] It replaces the database by caching responses permanently.

**Short answer**
One or two sentences.

**Detailed answer**
Mechanism, trade-off, and failure mode in 3–6 sentences.

**Follow-up questions**
1. Why do sticky sessions complicate horizontal scaling?

**Common mistakes**
- Assuming the load balancer is transparent to clients.
```

Rules enforced by `scripts/build-questions.mjs` and `scripts/lib/question-parse.mjs`:

- exactly four options, all distinct, each at most 180 characters
- exactly one `[x]`; no "All/None of the above" options
- `Difficulty` and `Tags` required
- `Short answer`, `Detailed answer`, `Follow-up questions`, and `Common mistakes` required
- `Topic` is required in catalog scope and forbidden in lesson scope
- one catalog MCQ per canonical topic; duplicate topics fail the build
- catalog question URLs are `/questions/<topic-slug>` and must not collide with another question slug

`content/outline-mcqs.mjs` is legacy: the build prefers a migrated catalog question and falls back to the legacy map only for topics that have not been migrated yet. Delete the legacy map once every topic has a markdown question.

## Topic study guides

`content/topic-guides/<topic-slug>.md` replaces the generated study brief on `/topics/<slug>` with an authored guide. Frontmatter:

```yaml
---
topic: idempotency
title: Idempotency
summary: One line shown in the header.
codeTabs:
  title: The same guard in both frameworks
  tabs:
    - label: Express
      language: ts
      code: |
        export function idempotency(store: IdempotencyStore) {
          // ...
        }
    - label: NestJS
      language: ts
      code: |
        @Injectable()
        export class IdempotencyInterceptor implements NestInterceptor {}
solutions:
  - question: "What is Idempotency, in one or two sentences?"
    answer: "..."
---
```

- Every `##` heading becomes a TOC entry.
- `codeTabs` renders a tabbed, Shiki-highlighted panel with copy buttons. Use it for framework comparisons: Express/NestJS on the backend, React/Next.js on the frontend. At least two tabs are required. Body fences can also use the `tab`/`group` syntax above; use `codeTabs` when the guide needs one comparison panel rendered after the article.
- `solutions`, when present, must cover every study prompt exactly; the build fails otherwise.
- Without a guide, the page falls back to the generated brief, which now prefers authored answers or the catalog MCQ answer for the description, mechanism, and example.

## Coverage gate

```bash
pnpm content:coverage            # report: catalog MCQs, lesson coverage, command sheets, answers, style
pnpm content:coverage -- --enforce   # fail when anything is incomplete
```

`content:check` runs the report in warn mode until every batch lands, then `--enforce` becomes the default. Lesson style checks are currently clean: **89 / 89** lessons have a diagram plus INFO and WARNING callouts. The remaining backlog is the legacy catalog MCQ migration, answer sheets, and command sheets — treat the report as the content plan.

## Build and validation

```bash
pnpm content:build
pnpm content:check
```

`content:check` verifies:

- unique lesson keys and URL slugs
- canonical topic mappings exist and are one-to-one
- lesson-only slugs do not collide with canonical topics
- document/loader/manifest consistency
- required headings, TOC ids, diagrams, and reading time
- authored question ids, slugs, answers, and lesson references
- search index entries for every lesson and authored question

Run `pnpm build` before shipping; it runs both content stages and the static Next.js build.
