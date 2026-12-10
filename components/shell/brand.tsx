import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils/cn";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-contrast">
        <Icon name="Layers" className="size-4" />
      </span>
      <span className={cn("min-w-0", compact && "hidden sm:block")}>
        <span className="block truncate text-sm font-semibold tracking-tight text-foreground">
          Interview Stack
        </span>
        {!compact ? (
          <span className="block truncate font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
            Learn · Practise · Design
          </span>
        ) : null}
      </span>
    </Link>
  );
}
