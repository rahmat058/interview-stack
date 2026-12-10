"use client";

import { Icon } from "@/components/ui/icon";
import { openSearchPalette } from "@/lib/search-events";
import { cn } from "@/lib/utils/cn";

export type SearchButtonVariant = "bar" | "compact" | "icon";

export function SearchButton({
  variant = "bar",
  className,
}: {
  variant?: SearchButtonVariant;
  className?: string;
}) {
  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={openSearchPalette}
        aria-label="Search Interview Stack"
        aria-keyshortcuts="Meta+K Control+K"
        className={cn(
          "inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-muted-strong transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
          className
        )}
      >
        <Icon name="Search" className="size-4" />
      </button>
    );
  }

  if (variant === "compact") {
    return (
      <button
        type="button"
        onClick={openSearchPalette}
        aria-label="Search Interview Stack"
        aria-keyshortcuts="Meta+K Control+K"
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-muted-strong transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
          className
        )}
      >
        <Icon name="Search" className="size-3.5" />
        <span className="hidden md:inline">Search</span>
        <span className="kbd hidden lg:inline-flex">⌘K</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openSearchPalette}
      aria-label="Search Interview Stack"
      aria-keyshortcuts="Meta+K Control+K"
      className={cn(
        "group flex h-9 w-full items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-xs text-muted transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
        className
      )}
    >
      <Icon name="Search" className="size-3.5" />
      <span className="flex-1 truncate text-left">Search everything…</span>
      <span className="kbd">⌘K</span>
    </button>
  );
}
