"use client";

import { useEffect, useRef } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import { Progress } from "@/components/ui/progress";
import type { Topic } from "@/lib/content/types";
import { useHydrated, useTopicProgress } from "@/lib/progress/hooks";
import { setTopicNotes, togglePrompt } from "@/lib/progress/store";
import { cn } from "@/lib/utils/cn";

export function StudyPrompts({ topic }: { topic: Topic }) {
  const hydrated = useHydrated();
  const topicProgress = useTopicProgress(topic.slug);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const checked = hydrated ? (topicProgress?.checkedPrompts ?? []) : [];
  const savedNotes = hydrated ? (topicProgress?.notes ?? "") : "";
  const checkedCount = topic.prompts.filter((prompt) => checked.includes(prompt.id)).length;
  const percent = topic.prompts.length ? (checkedCount / topic.prompts.length) * 100 : 0;

  useEffect(() => {
    const element = notesRef.current;
    if (!element) return;
    if (document.activeElement !== element && element.value !== savedNotes) {
      element.value = savedNotes;
    }
  }, [savedNotes]);

  const studySheet = [
    `# ${topic.title}`,
    "",
    ...topic.prompts.map(
      (prompt) => `- [${checked.includes(prompt.id) ? "x" : " "}] ${prompt.label}`
    ),
    ...(savedNotes ? ["", "## Notes", "", savedNotes] : []),
  ].join("\n");

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Study sheet</h2>
          <p className="mt-0.5 text-xs text-muted">
            {checkedCount} of {topic.prompts.length} prompts checked · work the answer, then save
            notes locally
          </p>
        </div>
        <CopyButton value={studySheet} label="Copy sheet" />
      </div>

      <div className="px-4 pt-3">
        <Progress
          value={percent}
          label={`${checkedCount} of ${topic.prompts.length} study prompts checked`}
        />
      </div>

      <ul className="divide-y divide-border">
        {topic.prompts.map((prompt) => {
          const isChecked = checked.includes(prompt.id);
          return (
            <li key={prompt.id}>
              <button
                type="button"
                onClick={() => togglePrompt(topic.slug, prompt.id)}
                aria-pressed={isChecked}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                    isChecked
                      ? "border-accent bg-accent text-accent-contrast"
                      : "border-border bg-surface-2"
                  )}
                >
                  {isChecked ? <Icon name="Check" className="size-3" /> : null}
                </span>
                <span
                  className={cn(
                    "text-sm leading-6",
                    isChecked ? "text-muted" : "text-foreground"
                  )}
                >
                  {prompt.label}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="border-t border-border p-4">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`topic-notes-${topic.slug}`}
            className="text-xs font-medium text-muted-strong"
          >
            Your notes
          </label>
          <span className="text-[11px] text-muted">Saved locally on blur</span>
        </div>
        <textarea
          id={`topic-notes-${topic.slug}`}
          ref={notesRef}
          defaultValue={savedNotes}
          onBlur={(event) => setTopicNotes(topic.slug, event.target.value)}
          placeholder="Write the answer you would give in an interview, including internals and trade-offs…"
          className="mt-2 min-h-40 w-full rounded-lg border border-border bg-background/40 p-3 text-sm leading-6 text-foreground outline-none transition-colors placeholder:text-muted focus:border-accent/50 focus-visible:ring-2 focus-visible:ring-ring/70"
        />
      </div>
    </section>
  );
}
