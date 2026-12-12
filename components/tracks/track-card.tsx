import Link from "next/link";
import { ProgressMeter } from "@/components/progress/progress-meter";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { accentStyle } from "@/lib/content/derive";
import type { Track } from "@/lib/content/types";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";

export function TrackCard({
  track,
  topicSlugs,
  lessonCount = 0,
  topicCount,
  href,
}: {
  track: Track;
  topicSlugs: string[];
  lessonCount?: number;
  topicCount?: number;
  href?: string;
}) {
  const accent = accentStyle(track.accent);
  const questionCount = track.stats.questions + track.stats.challenges;
  const designCount = track.stats.designs + track.stats.scenarios;

  return (
    <Link
      href={href ?? `/topics/track/${track.slug}`}
      className={cn(
        "group relative flex flex-col gap-4 overflow-hidden rounded-xl border border-border bg-surface p-5 transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
        accent.root
      )}
    >
      <div
        className="pointer-events-none absolute -right-10 -top-12 size-32 rounded-full accent-bg blur-3xl"
        aria-hidden="true"
      />
      <div className="relative flex items-start gap-3">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-lg border",
            accent.bg,
            accent.border,
            accent.text
          )}
        >
          <Icon name={track.icon} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            {track.title}
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">{track.description}</p>
        </div>
        <Icon
          name="ArrowUpRight"
          className="size-4 shrink-0 text-muted transition-colors group-hover:text-foreground"
        />
      </div>

      <div className="relative flex flex-wrap gap-1.5">
        <Badge tone="neutral">{formatNumber(track.stats.items)} items</Badge>
        {typeof topicCount === "number" ? (
          <Badge tone="accent">{formatNumber(topicCount)} topics</Badge>
        ) : null}
        {lessonCount ? (
          <Badge tone="success">{formatNumber(lessonCount)} guided lessons</Badge>
        ) : null}
        {questionCount ? <Badge tone="info">{questionCount} questions</Badge> : null}
        {designCount ? <Badge tone="accent">{designCount} designs</Badge> : null}
        {track.stats.commands ? (
          <Badge tone="neutral">{track.stats.commands} commands</Badge>
        ) : null}
      </div>

      <div className="relative mt-auto">
        <ProgressMeter topicSlugs={topicSlugs} compact barClassName="accent-bar" />
      </div>
    </Link>
  );
}
