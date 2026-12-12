import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DesignCanvas } from "@/components/system-design/design-canvas";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { ButtonLink } from "@/components/ui/button";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import { Icon } from "@/components/ui/icon";
import { LessonInteractions } from "@/components/topics/lesson-interactions";
import { LessonToc } from "@/components/topics/lesson-toc";
import { accentStyle } from "@/lib/content/derive";
import {
  getDesignBySlug,
  getDesignEntries,
} from "@/lib/content";
import { getLessonByTopicSlug, loadLessonDoc } from "@/lib/content/lessons";
import { cn } from "@/lib/utils/cn";

export function generateStaticParams() {
  return getDesignEntries().map((entry) => ({ slug: entry.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = getDesignBySlug(slug);

  if (!entry) return { title: "Design not found" };

  const lesson = getLessonByTopicSlug(entry.item.topicSlug);
  const typeLabel =
    entry.item.kind === "scenario"
      ? "Production scenario"
      : entry.item.designType === "lld"
        ? "Low-level design"
        : "High-level design";
  const description = lesson
    ? entry.item.kind === "scenario"
      ? `Complete production-scenario solution for ${entry.item.label}: symptom, diagnosis, root cause, fix, prevention, code, and diagrams.`
      : `Complete reference solution for ${entry.item.label}: requirements, architecture, data models, code, diagrams, bottlenecks, and trade-offs.`
    : entry.item.kind === "scenario" && entry.item.fix
      ? `Structured production-scenario canvas for ${entry.item.label}: ${entry.item.fix}.`
      : `Structured ${typeLabel} canvas for ${entry.item.label}: requirements, architecture, bottlenecks, and trade-offs.`;

  return {
    title: entry.item.label,
    description,
    alternates: { canonical: `/system-design/${entry.slug}` },
    openGraph: {
      title: entry.item.label,
      description,
      url: `/system-design/${entry.slug}`,
    },
  };
}

export default function DesignPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <DesignContent params={params} />
    </Suspense>
  );
}

async function DesignContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const entry = getDesignBySlug(slug);

  if (!entry) notFound();

  const { item, track, section } = entry;
  const accent = accentStyle(track.accent);
  const isScenario = item.kind === "scenario";
  const lesson = getLessonByTopicSlug(item.topicSlug);
  const solution = lesson ? await loadLessonDoc(lesson.key) : undefined;
  const typeLabel = isScenario
    ? "Production scenario"
    : item.designType === "lld"
      ? "Low-level design"
      : "High-level design";

  return (
    <div className="space-y-5">
      <div
        className={cn(
          "relative overflow-hidden rounded-2xl border border-border bg-surface p-5 sm:p-6",
          accent.root
        )}
      >
        <div className="hero-glow pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />
        <div className="relative">
          <Breadcrumbs
            items={[
              { label: "System design", href: "/system-design" },
              { label: typeLabel },
              { label: item.label },
            ]}
          />

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Badge tone={isScenario ? "danger" : "accent"}>{typeLabel}</Badge>
            {solution ? (
              <>
                <Badge tone="success">Complete reference solution</Badge>
                <Badge tone="muted">
                  {lesson?.difficulty} · {lesson?.readTimeMinutes} min
                </Badge>
              </>
            ) : isScenario ? (
              <Badge tone="muted">Practice canvas</Badge>
            ) : (
              <Badge tone="muted">Reference solution pending</Badge>
            )}
          </div>

          <div className="mt-3 flex items-start gap-3">
            <span
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-lg border",
                accent.bg,
                accent.border,
                accent.text
              )}
            >
              <Icon name={isScenario ? "TriangleAlert" : "Network"} className="size-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {item.label}
              </h1>
              <p className="mt-2 text-xs text-muted">
                {track.title} · {section.title} ·{" "}
                <span className="font-mono">
                  {item.source.file}:{item.source.line}
                </span>
              </p>
            </div>
          </div>

          {isScenario && item.fix ? (
            <p className="mt-3 max-w-3xl rounded-lg border border-border bg-background/40 px-3 py-2 text-sm leading-6 text-muted-strong">
              <span className="font-medium text-foreground">Source fix:</span> {item.fix}
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            {lesson ? (
              <ButtonLink href={`/topics/${lesson.slug}`} variant="secondary" size="sm">
                Open topic page
                <Icon name="ArrowRight" className="size-3.5" />
              </ButtonLink>
            ) : null}
            <ButtonLink href="/system-design" variant="secondary" size="sm">
              <Icon name="ArrowLeft" className="size-3.5" />
              Back to system design
            </ButtonLink>
            <ButtonLink
              href={`/topics/track/${track.slug}#${section.anchor}`}
              variant="ghost"
              size="sm"
            >
              Open source section
            </ButtonLink>
          </div>
        </div>
      </div>

      {solution ? (
        <div className="space-y-4">
          <details className="group rounded-xl border border-border bg-surface xl:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
              <Icon name="ListFilter" className="size-4 text-muted" />
              On this page
              <Icon
                name="ChevronDown"
                className="ml-auto size-4 text-muted transition-transform group-open:rotate-180"
              />
            </summary>
            <div className="border-t border-border p-4">
              <LessonToc headings={solution.headings} />
            </div>
          </details>

          <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_15rem]">
            <div className="min-w-0">
              <article
                id="design-solution"
                data-content-translate
                className="lesson-article"
                dangerouslySetInnerHTML={{ __html: solution.html }}
              />
              <LessonInteractions
                articleId="design-solution"
                diagrams={solution.diagrams}
              />
            </div>

            <aside className="hidden xl:block">
              <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto">
                <LessonToc headings={solution.headings} />
              </div>
            </aside>
          </div>
        </div>
      ) : (
        <DesignCanvas entry={entry} />
      )}
    </div>
  );
}
