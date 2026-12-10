import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import type { TopicNeighbor } from "@/lib/content/types";

export function PrevNext({
  prev,
  next,
}: {
  prev?: TopicNeighbor;
  next?: TopicNeighbor;
}) {
  if (!prev && !next) return null;

  return (
    <nav aria-label="Topic navigation" className="grid gap-2 sm:grid-cols-2">
      {prev ? (
        <Link
          href={`/topics/${prev.slug}`}
          className="group flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <Icon name="ArrowLeft" className="size-4 shrink-0 text-muted" />
          <span className="min-w-0">
            <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Previous
            </span>
            <span className="mt-0.5 block truncate text-sm text-foreground group-hover:text-accent">
              {prev.title}
            </span>
          </span>
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}

      {next ? (
        <Link
          href={`/topics/${next.slug}`}
          className="group flex items-center justify-end gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-right transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <span className="min-w-0">
            <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Next
            </span>
            <span className="mt-0.5 block truncate text-sm text-foreground group-hover:text-accent">
              {next.title}
            </span>
          </span>
          <Icon name="ArrowRight" className="size-4 shrink-0 text-muted" />
        </Link>
      ) : null}
    </nav>
  );
}
