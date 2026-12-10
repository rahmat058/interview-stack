import { ProgressMeter } from "@/components/progress/progress-meter";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Stat } from "@/components/ui/stat";
import { accentStyle } from "@/lib/content/derive";
import type { Track } from "@/lib/content/types";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";

export function TrackHeader({
  track,
  topicSlugs,
}: {
  track: Track;
  topicSlugs: string[];
}) {
  const accent = accentStyle(track.accent);
  const questionCount = track.stats.questions + track.stats.challenges;
  const designCount = track.stats.designs + track.stats.scenarios;
  const firstSection = track.sections[0];

  return (
    <div className={cn("relative overflow-hidden rounded-2xl border border-border bg-surface", accent.root)}>
      <div className="hero-glow pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
      <div className="relative p-6 sm:p-8">
        <Breadcrumbs
          items={[
            { label: "Tracks", href: "/tracks" },
            { label: track.title },
          ]}
        />

        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-start">
          <span
            className={cn(
              "flex size-12 shrink-0 items-center justify-center rounded-xl border",
              accent.bg,
              accent.border,
              accent.text
            )}
          >
            <Icon name={track.icon} className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
              Track · {formatNumber(track.stats.sections)} sections
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {track.title}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{track.description}</p>
          </div>
        </div>

        <div className="mt-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Outline items"
            value={formatNumber(track.stats.items)}
            className="border-border/70 bg-background/40"
          />
          <Stat
            label="Questions"
            value={formatNumber(questionCount)}
            className="border-border/70 bg-background/40"
          />
          <Stat
            label="Designs"
            value={formatNumber(designCount)}
            className="border-border/70 bg-background/40"
          />
          <Stat
            label="Commands"
            value={formatNumber(track.stats.commands)}
            className="border-border/70 bg-background/40"
          />
        </div>

        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <ButtonLink
              href={firstSection ? `/tracks/${track.slug}#${firstSection.anchor}` : "/tracks"}
              size="sm"
            >
              Start track
              <Icon name="ArrowRight" className="size-3.5" />
            </ButtonLink>
            <ButtonLink href="/topics" variant="secondary" size="sm">
              Browse topics
            </ButtonLink>
            {questionCount ? (
              <ButtonLink href="/questions" variant="ghost" size="sm">
                Question bank
              </ButtonLink>
            ) : null}
          </div>
          <ProgressMeter topicSlugs={topicSlugs} className="sm:min-w-52" barClassName="accent-bar" />
        </div>
      </div>
    </div>
  );
}
