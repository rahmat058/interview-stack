"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

type Tab = "guided" | "outline";

export function QuestionTabs({
  guided,
  outline,
  guidedCount,
  outlineCount,
}: {
  guided: ReactNode;
  outline: ReactNode;
  guidedCount: number;
  outlineCount: number;
}) {
  const [tab, setTab] = useState<Tab>("guided");

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "guided", label: "Guided practice", count: guidedCount },
    { id: "outline", label: "Outline bank", count: outlineCount },
  ];

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Question bank"
        className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5"
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`questions-panel-${item.id}`}
            id={`questions-tab-${item.id}`}
            onClick={() => setTab(item.id)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
              tab === item.id
                ? "bg-accent/10 text-foreground"
                : "text-muted hover:bg-surface-2 hover:text-foreground"
            )}
          >
            {item.label}
            <span className="font-mono text-[10px] text-muted">{item.count}</span>
          </button>
        ))}
      </div>

      <div
        id="questions-panel-guided"
        role="tabpanel"
        aria-labelledby="questions-tab-guided"
        hidden={tab !== "guided"}
      >
        {guided}
      </div>
      <div
        id="questions-panel-outline"
        role="tabpanel"
        aria-labelledby="questions-tab-outline"
        hidden={tab !== "outline"}
      >
        {outline}
      </div>
    </div>
  );
}
