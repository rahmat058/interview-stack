"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { formatNumber } from "@/lib/utils/format";
import { BrandMark } from "./brand";
import { SearchButton } from "./search-button";
import { SidebarNav } from "./sidebar-nav";
import type { ShellStats } from "./types";

export function MobileNav({ stats }: { stats: ShellStats }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open navigation menu"
        aria-haspopup="dialog"
        className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-muted-strong transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
      >
        <Icon name="Menu" className="size-4" />
      </button>

      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        onMouseDown={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        aria-label="Navigation"
        className="m-0 h-dvh max-h-none w-80 max-w-[85vw] border-r border-border bg-surface p-0 text-foreground backdrop:bg-black/60 backdrop:backdrop-blur-sm"
      >
        <div className="flex h-16 items-center justify-between gap-3 border-b border-border px-4">
          <BrandMark />
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close navigation"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted-strong transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            <Icon name="X" className="size-4" />
          </button>
        </div>
        <div className="p-3">
          <SearchButton />
        </div>
        <div className="h-[calc(100dvh-10.5rem)] overflow-y-auto px-3 pb-6">
          <SidebarNav onNavigate={() => setOpen(false)} />
          <div className="mt-6 rounded-lg border border-border bg-surface-2/60 p-3">
            <p className="text-xs font-medium text-foreground">Local-first workspace</p>
            <p className="mt-1 text-[11px] leading-5 text-muted">
              {formatNumber(stats.tracks)} tracks · {formatNumber(stats.topics)} topics ·{" "}
              {formatNumber(stats.items)} outline items.
            </p>
          </div>
        </div>
      </dialog>
    </>
  );
}
