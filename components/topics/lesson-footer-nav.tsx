import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import type { LessonRef } from "@/lib/content/lesson-types";

export function LessonFooterNav({
  prev,
  next,
}: {
  prev: LessonRef | null;
  next: LessonRef | null;
}) {
  if (!prev && !next) return null;

  return (
    <nav aria-label="Lesson navigation" className="grid gap-2 sm:grid-cols-2">
      {prev ? (
        <Link
          href={`/topics/${prev.urlSlug}`}
          className="group flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <Icon
            name="ArrowLeft"
            className="size-4 shrink-0 text-muted transition-colors group-hover:text-accent"
          />
          <span className="min-w-0">
            <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Previous lesson
            </span>
            <span className="mt-0.5 block truncate text-sm font-medium text-foreground">
              {prev.title}
            </span>
          </span>
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}

      {next ? (
        <Link
          href={`/topics/${next.urlSlug}`}
          className="group flex items-center justify-end gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-right transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <span className="min-w-0">
            <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Next lesson
            </span>
            <span className="mt-0.5 block truncate text-sm font-medium text-foreground">
              {next.title}
            </span>
          </span>
          <Icon
            name="ArrowRight"
            className="size-4 shrink-0 text-muted transition-colors group-hover:text-accent"
          />
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}
    </nav>
  );
}
