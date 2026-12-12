import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { accentStyle } from "@/lib/content/derive";
import type { Track } from "@/lib/content/types";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";

export function QuestionTrackCard({
  track,
  guidedCount,
  outlineCount,
  challengeCount,
}: {
  track: Track;
  guidedCount: number;
  outlineCount: number;
  challengeCount: number;
}) {
  const accent = accentStyle(track.accent);
  const total = guidedCount + outlineCount + challengeCount;

  return (
    <Link
      href={`/questions/track/${track.slug}`}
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
          <h3 className="text-base font-semibold tracking-tight text-foreground">
            {track.title}
          </h3>
          <p className="mt-1 text-sm leading-6 text-muted">{track.description}</p>
        </div>
        <Icon
          name="ArrowUpRight"
          className="size-4 shrink-0 text-muted transition-colors group-hover:text-foreground"
        />
      </div>

      <div className="relative flex flex-wrap gap-1.5">
        {guidedCount ? (
          <Badge tone="success">{formatNumber(guidedCount)} guided MCQs</Badge>
        ) : null}
        {outlineCount ? (
          <Badge tone="info">{formatNumber(outlineCount)} outline questions</Badge>
        ) : null}
        {challengeCount ? (
          <Badge tone="warning">{formatNumber(challengeCount)} challenges</Badge>
        ) : null}
        {!total ? <Badge tone="neutral">No questions yet</Badge> : null}
      </div>

      <div className="relative mt-auto flex items-center gap-1 text-xs font-medium text-accent">
        Open table of contents
        <Icon
          name="ArrowRight"
          className="size-3 transition-transform group-hover:translate-x-0.5"
        />
      </div>
    </Link>
  );
}
