import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { formatNumber } from "@/lib/utils/format";
import { BrandMark } from "./brand";
import { SearchButton } from "./search-button";
import { SidebarNav } from "./sidebar-nav";
import type { ShellStats } from "./types";

export function Sidebar({ stats }: { stats: ShellStats }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-[260px] shrink-0 flex-col border-r border-border bg-surface/30 lg:flex">
      <div className="flex h-16 shrink-0 items-center border-b border-border px-4">
        <BrandMark />
      </div>
      <div className="p-3">
        <SearchButton />
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <SidebarNav />
      </div>
      <div className="border-t border-border p-3">
        <div className="rounded-lg border border-border bg-surface-2/60 p-3">
          <div className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-md bg-accent/10 text-accent">
              <Icon name="CircleDot" className="size-3.5" />
            </span>
            <p className="text-xs font-medium text-foreground">Local-first workspace</p>
          </div>
          <p className="mt-2 text-[11px] leading-5 text-muted">
            {formatNumber(stats.tracks)} tracks · {formatNumber(stats.topics)} topics ·{" "}
            {formatNumber(stats.items)} outline items. Progress and notes stay in this browser.
          </p>
          <Link
            href="/progress"
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
          >
            View progress
            <Icon name="ArrowRight" className="size-3" />
          </Link>
        </div>
      </div>
    </aside>
  );
}
