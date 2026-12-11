import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { BrandMark } from "./brand";
import { LanguageToggle } from "./language-toggle";
import { MobileNav } from "./mobile-nav";
import { SearchButton } from "./search-button";
import { ThemeToggle } from "./theme-toggle";
import type { ShellStats } from "./types";

export function TopBar({ stats }: { stats: ShellStats }) {
  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-2 lg:hidden">
        <MobileNav stats={stats} />
        <BrandMark compact />
      </div>

      <div className="hidden items-center gap-2 lg:flex">
        <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
          Workspace
        </span>
        <span className="size-1 rounded-full bg-border-strong" />
        <span className="text-xs text-muted">Content-first · Local progress</span>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div className="hidden sm:block">
          <SearchButton variant="compact" />
        </div>
        <div className="sm:hidden">
          <SearchButton variant="icon" />
        </div>
        <Link
          href="/progress"
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-muted-strong transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <Icon name="BarChart3" className="size-3.5" />
          <span className="hidden md:inline">Progress</span>
        </Link>
        <LanguageToggle />
        <ThemeToggle />
      </div>
    </header>
  );
}
