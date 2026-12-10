"use client";

import { useEffect, useRef } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import { Progress } from "@/components/ui/progress";
import type { DesignEntry } from "@/lib/content/types";
import { getDesignSections, type DesignSection } from "@/lib/design";
import { useDesignProgress, useHydrated } from "@/lib/progress/hooks";
import {
  resetDesign,
  toggleDesignSection,
  updateDesignSection,
} from "@/lib/progress/store";
import { cn } from "@/lib/utils/cn";

function DesignField({
  entrySlug,
  section,
  checked,
  value,
}: {
  entrySlug: string;
  section: DesignSection;
  checked: boolean;
  value: string;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    if (document.activeElement !== element && element.value !== value) {
      element.value = value;
    }
  }, [value]);

  return (
    <div
      className={cn(
        "rounded-xl border bg-surface p-4 transition-colors",
        checked ? "border-accent/30" : "border-border"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => toggleDesignSection(entrySlug, section.id)}
          aria-pressed={checked}
          className="flex items-center gap-2 text-left text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <span
            className={cn(
              "flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
              checked
                ? "border-accent bg-accent text-accent-contrast"
                : "border-border bg-surface-2"
            )}
          >
            {checked ? <Icon name="Check" className="size-3" /> : null}
          </span>
          {section.label}
        </button>
        {checked ? (
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-accent">
            Done
          </span>
        ) : null}
      </div>

      <textarea
        ref={textareaRef}
        defaultValue={value}
        onBlur={(event) => updateDesignSection(entrySlug, section.id, event.target.value)}
        placeholder={section.placeholder}
        aria-label={`${section.label} notes`}
        className="mt-3 min-h-32 w-full rounded-lg border border-border bg-background/40 p-3 text-sm leading-6 text-foreground outline-none transition-colors placeholder:text-muted focus:border-accent/50 focus-visible:ring-2 focus-visible:ring-ring/70"
      />
    </div>
  );
}

export function DesignCanvas({ entry }: { entry: DesignEntry }) {
  const hydrated = useHydrated();
  const progress = useDesignProgress(entry.slug);
  const sections = getDesignSections(entry.item);
  const values = hydrated ? (progress?.sections ?? {}) : {};
  const checked = hydrated ? (progress?.checked ?? []) : [];
  const checkedCount = sections.filter((section) => checked.includes(section.id)).length;
  const percent = sections.length ? (checkedCount / sections.length) * 100 : 0;

  const markdown = [
    `# ${entry.item.label}`,
    "",
    `Source: ${entry.track.title} · ${entry.section.title}`,
    ...sections.map(
      (section) => `## ${section.label}\n\n${values[section.id] ?? ""}`
    ),
  ].join("\n\n");

  function handleReset() {
    if (
      window.confirm(
        "Reset this canvas? Your notes for this design will be cleared."
      )
    ) {
      resetDesign(entry.slug);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-48">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
            <span>Canvas completeness</span>
            <span className="font-mono">
              {checkedCount}/{sections.length}
            </span>
          </div>
          <Progress
            value={percent}
            className="mt-1.5"
            label={`${checkedCount} of ${sections.length} canvas sections done`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-muted">Saved locally on blur</span>
          <CopyButton
            value={markdown}
            label="Copy as Markdown"
            className="whitespace-nowrap"
          />
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 text-xs font-medium text-muted-strong transition-colors hover:border-danger/30 hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            <Icon name="RotateCcw" className="size-3.5" />
            Reset
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-[11px] leading-5 text-muted">
        Write the answer as if you were at the whiteboard. Check a section when the explanation is
        complete enough for an interview, then copy the canvas into your notes.
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        {sections.map((section) => (
          <DesignField
            key={section.id}
            entrySlug={entry.slug}
            section={section}
            checked={checked.includes(section.id)}
            value={values[section.id] ?? ""}
          />
        ))}
      </div>
    </div>
  );
}
