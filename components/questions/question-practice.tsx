"use client";

import { useEffect, useRef } from "react";
import { Icon } from "@/components/ui/icon";
import { RESULT_LABELS } from "@/lib/content/derive";
import { useHydrated, useQuestionProgress } from "@/lib/progress/hooks";
import { recordQuestionAttempt, setQuestionNotes } from "@/lib/progress/store";
import type { QuestionResult } from "@/lib/progress/types";
import { cn } from "@/lib/utils/cn";

const RESULT_ORDER: QuestionResult[] = ["nailed", "partial", "missed"];

const RESULT_ICONS: Record<QuestionResult, string> = {
  nailed: "CheckCheck",
  partial: "CircleDot",
  missed: "X",
};

const RESULT_ACTIVE_CLASSES: Record<QuestionResult, string> = {
  nailed: "border-success/30 bg-success/10 text-success",
  partial: "border-warning/30 bg-warning/10 text-warning",
  missed: "border-danger/30 bg-danger/10 text-danger",
};

export function QuestionPractice({ id }: { id: string }) {
  const hydrated = useHydrated();
  const questionProgress = useQuestionProgress(id);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const savedAnswer = hydrated ? (questionProgress?.notes ?? "") : "";
  const attempts = hydrated ? (questionProgress?.attempts ?? 0) : 0;
  const result = hydrated ? questionProgress?.result : undefined;

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    if (document.activeElement !== element && element.value !== savedAnswer) {
      element.value = savedAnswer;
    }
  }, [savedAnswer]);

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Answer it yourself</h2>
          <p className="mt-0.5 text-xs text-muted">
            Write the answer before revealing the model answer.
          </p>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
          {attempts} {attempts === 1 ? "attempt" : "attempts"}
        </span>
      </div>

      <div className="p-4">
        <label htmlFor={`answer-${id}`} className="sr-only">
          Your answer
        </label>
        <textarea
          id={`answer-${id}`}
          ref={textareaRef}
          defaultValue={savedAnswer}
          onBlur={(event) => setQuestionNotes(id, event.target.value)}
          placeholder="Short answer, internals, trade-offs, production example, and the follow-ups you expect…"
          className="min-h-36 w-full rounded-lg border border-border bg-background/40 p-3 text-sm leading-6 text-foreground outline-none transition-colors placeholder:text-muted focus:border-accent/50 focus-visible:ring-2 focus-visible:ring-ring/70"
        />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {RESULT_ORDER.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => recordQuestionAttempt(id, value)}
                aria-pressed={result === value}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  result === value
                    ? RESULT_ACTIVE_CLASSES[value]
                    : "border-border bg-surface text-muted-strong hover:border-border-strong hover:bg-surface-2 hover:text-foreground"
                )}
              >
                <Icon name={RESULT_ICONS[value]} className="size-3.5" />
                {RESULT_LABELS[value]}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-muted">Notes save locally on blur</span>
        </div>
      </div>
    </section>
  );
}
