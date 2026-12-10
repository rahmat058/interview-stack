"use client";

import { useEffect, useRef } from "react";
import { useHydrated, useTopicProgress } from "@/lib/progress/hooks";
import { setTopicNotes } from "@/lib/progress/store";

export function LessonNotes({ slug }: { slug: string }) {
  const hydrated = useHydrated();
  const topicProgress = useTopicProgress(slug);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const savedNotes = hydrated ? (topicProgress?.notes ?? "") : "";

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    if (document.activeElement !== element && element.value !== savedNotes) {
      element.value = savedNotes;
    }
  }, [savedNotes]);

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Lesson notes</h2>
          <p className="mt-0.5 text-xs text-muted">
            Write the explanation you would give in an interview.
          </p>
        </div>
        <span className="text-[11px] text-muted">Saved locally on blur</span>
      </div>
      <div className="p-4">
        <label htmlFor={`lesson-notes-${slug}`} className="sr-only">
          Lesson notes
        </label>
        <textarea
          id={`lesson-notes-${slug}`}
          ref={textareaRef}
          defaultValue={savedNotes}
          onBlur={(event) => setTopicNotes(slug, event.target.value)}
          placeholder="Summarize the lesson, note the trade-offs, and add the production example you want to remember…"
          className="min-h-36 w-full rounded-lg border border-border bg-background/40 p-3 text-sm leading-6 text-foreground outline-none transition-colors placeholder:text-muted focus:border-accent/50 focus-visible:ring-2 focus-visible:ring-ring/70"
        />
      </div>
    </section>
  );
}
