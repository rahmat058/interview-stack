import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { KIND_LABELS, accentStyle } from "@/lib/content/derive";
import type { ItemContext } from "@/lib/content/types";
import { cn } from "@/lib/utils/cn";

export function OccurrenceList({ occurrences }: { occurrences: ItemContext[] }) {
  if (!occurrences.length) return null;

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">Where this appears</h2>
        <p className="mt-0.5 text-xs text-muted">
          {occurrences.length} source {occurrences.length === 1 ? "context" : "contexts"} across the
          curriculum
        </p>
      </div>
      <ul className="divide-y divide-border">
        {occurrences.map(({ track, section, item }) => {
          const accent = accentStyle(track.accent);
          return (
            <li key={item.id} className={cn(accent.root)}>
              <div className="flex items-start gap-3 px-4 py-3">
                <Icon name={track.icon} className={cn("mt-0.5 size-4 shrink-0", accent.text)} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/topics/track/${track.slug}`}
                      className="text-sm font-medium text-foreground transition-colors hover:text-accent"
                    >
                      {track.title}
                    </Link>
                    <Icon name="ChevronRight" className="size-3 text-border-strong" />
                    <Link
                      href={`/topics/track/${track.slug}#${section.anchor}`}
                      className="text-xs text-muted transition-colors hover:text-foreground"
                    >
                      {section.title}
                    </Link>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {KIND_LABELS[item.kind]} ·{" "}
                    <span className="font-mono text-[11px]">
                      {item.source.file}:{item.source.line}
                    </span>
                  </p>
                </div>
                <ButtonLink
                  href={`/topics/track/${track.slug}#${section.anchor}`}
                  variant="ghost"
                  size="sm"
                  className="hidden shrink-0 sm:inline-flex"
                >
                  Open
                  <Icon name="ArrowUpRight" className="size-3" />
                </ButtonLink>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
