"use client";

import { useId, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils/cn";

type Tab = "lessons" | "library";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "lessons", label: "Guided lessons", icon: "BookOpen" },
  { id: "library", label: "Topic library", icon: "FolderTree" },
];

export function TopicsTabs({
  lessons,
  library,
  lessonCount,
  topicCount,
  lessonDescription,
  libraryDescription,
}: {
  lessons: ReactNode;
  library: ReactNode;
  lessonCount: number;
  topicCount: number;
  lessonDescription: string;
  libraryDescription: string;
}) {
  const [tab, setTab] = useState<Tab>("lessons");
  const baseId = useId();

  const counts: Record<Tab, number> = {
    lessons: lessonCount,
    library: topicCount,
  };

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();

    const index = TABS.findIndex((item) => item.id === tab);
    let next = index;

    if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = TABS.length - 1;

    const nextTab = TABS[next];
    setTab(nextTab.id);
    document.getElementById(`${baseId}-tab-${nextTab.id}`)?.focus();
  }

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Topics and lessons"
        onKeyDown={handleKeyDown}
        className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1"
      >
        {TABS.map((item) => {
          const active = tab === item.id;

          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.id}`}
              aria-selected={active}
              aria-controls={`${baseId}-panel-${item.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                active
                  ? "bg-accent/10 text-foreground"
                  : "text-muted hover:bg-surface-2 hover:text-foreground"
              )}
            >
              <Icon name={item.icon} className="size-4" />
              {item.label}
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-4",
                  active ? "bg-accent/15 text-accent-strong" : "bg-surface-2 text-muted"
                )}
              >
                {counts[item.id]}
              </span>
            </button>
          );
        })}
      </div>

      <p className="text-sm leading-6 text-muted">
        {tab === "lessons" ? lessonDescription : libraryDescription}
      </p>

      <div
        id={`${baseId}-panel-lessons`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-lessons`}
        hidden={tab !== "lessons"}
      >
        {lessons}
      </div>
      <div
        id={`${baseId}-panel-library`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-library`}
        hidden={tab !== "library"}
      >
        {library}
      </div>
    </div>
  );
}
