import { ContentText } from "@/components/i18n/content-text";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/ui/breadcrumbs";
import { ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import { KindBadge } from "@/components/ui/kind-badge";
import { accentStyle } from "@/lib/content/derive";
import type { ItemContext, Topic } from "@/lib/content/types";
import { cn } from "@/lib/utils/cn";
import { TopicControls } from "./topic-controls";

export function TopicHeader({
  topic,
  context,
  lessonLink,
}: {
  topic: Topic;
  context?: ItemContext;
  lessonLink?: { href: string; label: string };
}) {
  const primaryKind = topic.kinds[0] ?? "concept";
  const track = context?.track;
  const section = context?.section;
  const item = context?.item;
  const accent = track ? accentStyle(track.accent) : undefined;

  const designHref =
    item?.designSlug && (item.kind === "design" || item.kind === "scenario")
      ? `/system-design/${item.designSlug}`
      : undefined;
  const practiceHref =
    item && (item.kind === "question" || item.kind === "challenge")
      ? `/questions/library#${item.anchor}`
      : undefined;

  const crumbs: BreadcrumbItem[] = [{ label: "Topics", href: "/topics" }];
  if (track) crumbs.push({ label: track.title, href: `/topics/track/${track.slug}` });
  if (track && section) {
    crumbs.push({
      label: section.title,
      href: `/topics/track/${track.slug}#${section.anchor}`,
    });
  }
  crumbs.push({ label: topic.title });

  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-2xl border border-border bg-surface p-5 sm:p-6",
        accent?.root
      )}
    >
      <div className="hero-glow pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />

      <div className="relative">
        <Breadcrumbs items={crumbs} />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {topic.kinds.map((kind) => (
            <KindBadge key={kind} kind={kind} />
          ))}
          {topic.authored ? (
            <Badge tone="success">Reference answer</Badge>
          ) : (
            <Badge tone="muted">Study sheet</Badge>
          )}
        </div>

        <h1 className="mt-3 max-w-3xl text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {topic.title}
        </h1>

        {lessonLink ? (
          <Link
            href={lessonLink.href}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-medium text-accent transition-colors hover:border-accent/50 hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            <Icon name="BookOpen" className="size-3.5" />
            {lessonLink.label}
            <Icon name="ArrowRight" className="size-3" />
          </Link>
        ) : null}

        {primaryKind === "challenge" && topic.summary ? (
          <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-strong">
            <ContentText text={topic.summary} />
          </p>
        ) : null}

        {primaryKind === "scenario" && topic.summary ? (
          <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-strong">
            <span className="font-medium text-foreground">Source fix:</span>{" "}
            <ContentText text={topic.summary} />
          </p>
        ) : null}

        {primaryKind === "command" ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-border bg-background/50 px-3 py-2 font-mono text-sm">
            <span className="text-accent">$</span>
            <code className="min-w-0 flex-1 overflow-x-auto">{topic.title}</code>
            <CopyButton value={topic.title} label="Copy" compact />
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <TopicControls slug={topic.slug} />
          {designHref ? (
            <ButtonLink href={designHref} size="sm">
              Open design canvas
              <Icon name="ArrowRight" className="size-3.5" />
            </ButtonLink>
          ) : null}
          {practiceHref ? (
            <ButtonLink href={practiceHref} variant="secondary" size="sm">
              Practice this question
            </ButtonLink>
          ) : null}
        </div>

        <p className="mt-4 text-[11px] text-muted">
          {topic.appearsIn.length} source {topic.appearsIn.length === 1 ? "context" : "contexts"}
          {item ? (
            <>
              {" · "}
              <span className="font-mono">
                {item.source.file}:{item.source.line}
              </span>
            </>
          ) : null}
          {" · "}Progress is saved in this browser.
        </p>
      </div>
    </section>
  );
}
