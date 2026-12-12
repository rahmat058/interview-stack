"use client";

import { useId, useState } from "react";
import type { TopicGuideCodeTabs } from "@/lib/content/topic-guide-types";
import { cn } from "@/lib/utils/cn";

export function CodeTabs({ codeTabs }: { codeTabs: TopicGuideCodeTabs }) {
  const [active, setActive] = useState(0);
  const baseId = useId();

  return (
    <div className="mt-6">
      {codeTabs.title ? (
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
          {codeTabs.title}
        </h3>
      ) : null}

      <div className="code-tabs mt-2 overflow-hidden rounded-xl border border-border bg-surface-2">
        <div
          role="tablist"
          aria-label={codeTabs.title ?? "Code examples"}
          className="flex flex-wrap gap-1 border-b border-border bg-surface px-2 py-2"
        >
          {codeTabs.tabs.map((tab, index) => (
            <button
              key={tab.label}
              type="button"
              role="tab"
              id={`${baseId}-tab-${index}`}
              aria-controls={`${baseId}-panel-${index}`}
              aria-selected={index === active}
              tabIndex={index === active ? 0 : -1}
              onClick={() => setActive(index)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                index === active
                  ? "bg-accent/10 text-foreground"
                  : "text-muted hover:bg-surface-2 hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {codeTabs.tabs.map((tab, index) => (
          <div
            key={tab.label}
            role="tabpanel"
            id={`${baseId}-panel-${index}`}
            aria-labelledby={`${baseId}-tab-${index}`}
            hidden={index !== active}
            className="lesson-article"
            dangerouslySetInnerHTML={{ __html: tab.html }}
          />
        ))}
      </div>
    </div>
  );
}
