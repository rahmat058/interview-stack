import { getStats } from "@/lib/content";
import { CommandPalette } from "./command-palette";
import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";
import type { ShellStats } from "./types";

export function AppShell({ children }: { children: React.ReactNode }) {
  const stats = getStats();
  const shellStats: ShellStats = {
    tracks: stats.tracks,
    topics: stats.topics,
    items: stats.items,
  };

  return (
    <div className="flex min-h-dvh">
      <Sidebar stats={shellStats} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar stats={shellStats} />
        <main
          id="main"
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
        <footer className="border-t border-border px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-7xl flex-col gap-2 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
            <p>Interview Stack · Content-first engineering interview workspace</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em]">
              Progress saved locally · No account required
            </p>
          </div>
        </footer>
      </div>
      <CommandPalette />
    </div>
  );
}
