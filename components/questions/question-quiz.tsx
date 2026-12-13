"use client";

import { useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { useHydrated, useQuestionProgress } from "@/lib/progress/hooks";
import { recordQuestionAttempt } from "@/lib/progress/store";
import { cn } from "@/lib/utils/cn";

type OptionState = "idle" | "correct" | "wrong";

const OPTION_STYLES: Record<OptionState, string> = {
  idle:
    "border-border bg-background/40 text-muted-strong hover:border-border-strong hover:bg-surface-2 hover:text-foreground",
  correct: "border-success/40 bg-success/10 text-foreground",
  wrong: "border-danger/40 bg-danger/10 text-foreground",
};

const LETTER_STYLES: Record<OptionState, string> = {
  idle: "border-border bg-surface-2 text-muted",
  correct: "border-success/40 bg-success/15 text-success",
  wrong: "border-danger/40 bg-danger/15 text-danger",
};

export function QuestionQuiz({
  id,
  options,
  correctOption,
  children,
  header,
}: {
  id: string;
  options: string[];
  correctOption: number;
  children: ReactNode;
  header?: ReactNode;
}) {
  const hydrated = useHydrated();
  const questionProgress = useQuestionProgress(id);
  const attempts = hydrated ? (questionProgress?.attempts ?? 0) : 0;
  const [selected, setSelected] = useState<number | null>(null);
  const [solutionOpen, setSolutionOpen] = useState(false);

  const answered = selected !== null;
  const correct = selected === correctOption;
  const solutionId = `solution-${id}`;

  function choose(index: number) {
    setSelected(index);
    recordQuestionAttempt(id, index === correctOption ? "nailed" : "missed");
  }

  function stateFor(index: number): OptionState {
    if (solutionOpen && index === correctOption) return "correct";
    if (selected !== index) return "idle";
    return index === correctOption ? "correct" : "wrong";
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        {header ?? (
          <div>
            <h2 className="text-sm font-semibold text-foreground">Quick check</h2>
            <p className="mt-0.5 text-xs text-muted">
              Pick the exact answer, then reveal the full solution.
            </p>
          </div>
        )}
        <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
          {attempts} {attempts === 1 ? "attempt" : "attempts"}
        </span>
      </div>

      <div className="p-4">
        <div role="group" aria-label="Answer choices" className="space-y-2">
          {options.map((option, index) => {
            const state = stateFor(index);
            const letter = String.fromCharCode(65 + index);

            return (
              <button
                key={`${letter}-${option}`}
                type="button"
                onClick={() => choose(index)}
                aria-pressed={selected === index}
                className={cn(
                  "flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left text-sm leading-6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  OPTION_STYLES[state]
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border font-mono text-[10px]",
                    LETTER_STYLES[state]
                  )}
                >
                  {letter}
                </span>
                <span className="min-w-0 flex-1">{option}</span>
                {state === "correct" ? (
                  <Icon name="Check" className="mt-1 size-4 shrink-0 text-success" />
                ) : null}
                {state === "wrong" ? (
                  <Icon name="X" className="mt-1 size-4 shrink-0 text-danger" />
                ) : null}
              </button>
            );
          })}
        </div>

        {answered ? (
          <p
            className={cn(
              "mt-3 flex items-center gap-1.5 text-xs",
              correct ? "text-success" : "text-danger"
            )}
          >
            <Icon name={correct ? "CheckCheck" : "TriangleAlert"} className="size-3.5" />
            {correct
              ? "Correct. Open the solution to lock in the reasoning."
              : "Not quite. Open the solution to compare the exact answer."}
          </p>
        ) : (
          <p className="mt-3 text-xs text-muted">Select one option to check your answer.</p>
        )}

        <button
          type="button"
          onClick={() => setSolutionOpen((current) => !current)}
          aria-expanded={solutionOpen}
          aria-controls={solutionId}
          className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-accent/30 bg-accent/10 px-3 text-xs font-semibold text-accent transition-colors hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <Icon name={solutionOpen ? "EyeOff" : "Eye"} className="size-3.5" />
          {solutionOpen ? "Hide solution" : "Show solution"}
          <Icon
            name="ChevronDown"
            className={cn("size-3.5 transition-transform", solutionOpen && "rotate-180")}
          />
        </button>

        <div
          id={solutionId}
          hidden={!solutionOpen}
          className="mt-4 space-y-5 border-t border-border pt-4"
        >
          {children}
        </div>
      </div>
    </section>
  );
}
