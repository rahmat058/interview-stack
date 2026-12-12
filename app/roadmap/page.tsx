import type { Metadata } from "next";
import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { getSources, getStats, getTrack, getWarnings } from "@/lib/content";
import { getLessonSummaryList } from "@/lib/content/lessons";
import { getAuthoredQuestions } from "@/lib/content/questions";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Roadmap & content status",
  description:
    "What exists in Interview Stack right now, how to add reviewed content, and which platform features are deferred.",
  alternates: { canonical: "/roadmap" },
};

const PHASES: {
  title: string;
  status: string;
  tone: BadgeTone;
  items: string[];
}[] = [
  {
    title: "Phase 0 · Foundation",
    status: "Done",
    tone: "success",
    items: [
      "Next.js 16 App Router app with Tailwind v4 design tokens.",
      "Content pipeline for all seven topic outlines.",
      "Static routes, theme system, and local-first storage model.",
    ],
  },
  {
    title: "Phase 1 · Content-first workspace",
    status: "Done",
    tone: "success",
    items: [
      "Tracks, topic library, and canonical topic study sheets.",
      "Question bank with self-answers and self-ratings.",
      "System design canvases and command cheatsheets.",
      "Local progress, notes, bookmarks, streaks, export/import.",
      "Global search palette and full search page.",
    ],
  },
  {
    title: "Phase 2 · Authored lessons and guided practice",
    status: "Done",
    tone: "success",
    items: [
      "12 Node.js, Express, and NestJS lessons with production examples, tabbed code, and diagrams.",
      "Shiki-highlighted Markdown, TOC/scroll-spy, and an animated lesson tree.",
      "Authored lesson questions with model answers and senior follow-ups.",
      "Topic-wise question grouping and lesson-linked practice.",
      "Search, sitemap, and progress integration for lessons and authored questions.",
    ],
  },
  {
    title: "Phase 3 · Remaining curriculum tracks",
    status: "In progress",
    tone: "accent",
    items: [
      "Guided lessons across all seven curriculum tracks, with production examples, tabbed code, and diagrams.",
      "Frontend, software engineering core, full-stack toolkit, and must-know lessons authored.",
      "System design routes render complete LLD/HLD and production-scenario solutions.",
      "Every canonical topic page has a study sheet with answer text and a guide layer: lesson, authored reference, or generated study guide.",
      "Add prerequisites, curated learning paths, and timed practice sets.",
      "Author question sets for the remaining lessons.",
    ],
  },
  {
    title: "Phase 4 · Accounts and platform",
    status: "Later",
    tone: "neutral",
    items: [
      "Authentication, roles, and cross-device progress sync.",
      "PostgreSQL/Prisma content and progress schema.",
      "Admin CMS with draft, review, and publish workflow.",
      "Mock interview sessions and rubric-based feedback.",
    ],
  },
  {
    title: "Phase 5 · Advanced capabilities",
    status: "Later",
    tone: "neutral",
    items: [
      "AI-assisted evaluation with evidence and uncertainty labels.",
      "Explainable recommendations and personalized revision.",
      "Product analytics and learning-quality metrics.",
      "Collaborative system design workspace.",
    ],
  },
];

export default function RoadmapPage() {
  const stats = getStats();
  const sources = getSources();
  const warnings = getWarnings();
  const lessonCount = getLessonSummaryList().length;
  const authoredQuestionCount = getAuthoredQuestions().length;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Transparency"
        title="Roadmap & content status"
        description="What is real right now, what is pending, and how reviewed content gets added. The master plan is the source for this roadmap; it is not rendered as curriculum."
        actions={
          <ButtonLink href="/topics" variant="secondary" size="sm">
            Browse topics
            <Icon name="ArrowRight" className="size-3.5" />
          </ButtonLink>
        }
      />

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Tracks" value={formatNumber(stats.tracks)} />
        <Stat label="Sections" value={formatNumber(stats.sections)} />
        <Stat label="Outline items" value={formatNumber(stats.items)} />
        <Stat label="Canonical topics" value={formatNumber(stats.topics)} />
        <Stat
          label="Guided lessons"
          value={formatNumber(lessonCount)}
          hint={`${formatNumber(authoredQuestionCount)} authored questions`}
        />
      </div>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              Source inventory
            </h2>
            <p className="mt-1 text-sm text-muted">
              Every outline track is generated from a markdown file in{" "}
              <code>content/catalog/</code>. The master plan is excluded from parsing; authored
              lessons and questions live in <code>content/topics/</code> and{" "}
              <code>content/questions/</code>.
            </p>
          </div>
          <Link
            href="/topics"
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            Open tracks
            <Icon name="ArrowRight" className="size-3" />
          </Link>
        </div>

        <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-border bg-surface-2/60 text-[11px] uppercase tracking-[0.12em] text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Track</th>
                <th className="px-4 py-2.5 font-medium">Source file</th>
                <th className="px-4 py-2.5 text-right font-medium">Sections</th>
                <th className="px-4 py-2.5 text-right font-medium">Items</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sources.map((source) => {
                const track = getTrack(source.trackSlug);
                return (
                  <tr key={source.file}>
                    <td className="px-4 py-3">
                      <Link
                        href={`/topics/track/${source.trackSlug}`}
                        className="font-medium text-foreground hover:text-accent"
                      >
                        {track?.title ?? source.trackSlug}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <code className="break-all font-mono text-[11px] text-muted">
                        {source.file}
                      </code>
                    </td>
                    <td className="px-4 py-3 text-right text-muted">{source.sections}</td>
                    <td className="px-4 py-3 text-right text-muted">
                      {formatNumber(source.items)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold text-foreground">
            How to add a lesson and questions
          </h2>
          <ol className="mt-3 space-y-3 text-xs leading-5 text-muted">
            <li>
              <span className="font-medium text-muted-strong">1. Author the lesson.</span> Add a
              markdown file under{" "}
              <code className="font-mono">content/topics/&lt;track&gt;/&lt;subject&gt;</code> with
              the required frontmatter. Use the existing URL mapping rules in{" "}
              <code className="font-mono">content/README.md</code>.
            </li>
            <li>
              <span className="font-medium text-muted-strong">2. Add guided questions.</span> Add a
              matching file under{" "}
              <code className="font-mono">content/questions/&lt;track&gt;/&lt;subject&gt;</code>{" "}
              with one <code className="font-mono">##</code> block per question.
            </li>
            <li>
              <span className="font-medium text-muted-strong">3. Regenerate and validate.</span>
              <pre className="mt-1 overflow-x-auto rounded-lg border border-border bg-background/50 p-3 font-mono text-[11px] leading-6 text-muted-strong">
                {`pnpm content:build\npnpm content:check`}
              </pre>
            </li>
            <li>
              <span className="font-medium text-muted-strong">4. Verify and deploy.</span> Run{" "}
              <code className="font-mono">pnpm build</code>. The root layout enforces static routes,
              so accidental request-time data fails the build.
            </li>
          </ol>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold text-foreground">Parser warnings</h2>
          {warnings.length ? (
            <ul className="mt-3 space-y-2 text-xs leading-5 text-warning">
              {warnings.map((warning, index) => (
                <li key={`${warning.file}-${warning.line}-${index}`}>
                  <span className="font-mono text-[11px]">
                    {warning.file}:{warning.line}
                  </span>{" "}
                  — {warning.message}
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 p-3 text-xs leading-5 text-success">
              <Icon name="BadgeCheck" className="mt-0.5 size-4 shrink-0" />
              <p>
                No parser warnings. All source lines were classified, every section has content,
                and every canonical topic has at least one appearance.
              </p>
            </div>
          )}
          <p className="mt-3 text-[11px] leading-5 text-muted">
            The parser is intentionally conservative: unusual lines become warnings rather than
            silently disappearing.
          </p>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Product roadmap</h2>
        <p className="mt-1 text-sm text-muted">
          The content-first site is deliberate. Platform features arrive only after the learning
          and practice surfaces are reliable.
        </p>

        <div className="mt-3 space-y-2">
          {PHASES.map((phase) => (
            <div
              key={phase.title}
              className="rounded-xl border border-border bg-surface p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">{phase.title}</h3>
                <Badge tone={phase.tone}>{phase.status}</Badge>
              </div>
              <ul className="mt-2 grid gap-1 text-xs leading-5 text-muted sm:grid-cols-2">
                {phase.items.map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <Icon name="CircleDot" className="mt-1 size-3 shrink-0 text-border-strong" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface-2/40 p-4">
        <h2 className="text-sm font-semibold text-foreground">Explicitly deferred</h2>
        <p className="mt-1 text-xs leading-5 text-muted">
          These are not partially implemented or hidden behind empty buttons; they are out of
          scope for this build.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            "Accounts and auth",
            "Database sync",
            "Admin CMS",
            "Mock interview sessions",
            "AI evaluation",
            "Spaced repetition",
            "Question sets for remaining lessons",
            "Analytics",
          ].map((item) => (
            <Badge key={item} tone="neutral">
              {item}
            </Badge>
          ))}
        </div>
      </section>
    </div>
  );
}
