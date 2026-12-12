"use client";

import { useTranslation } from "react-i18next";
import { Icon } from "@/components/ui/icon";
import { translatePrompt } from "@/lib/content/study-framework";
import { useHydrated } from "@/lib/progress/hooks";

export interface StudyPromptsTopic {
  slug: string;
  title: string;
  prompts: { id: string; label: string }[];
}

export function StudyPrompts({
  topic,
  solutions,
  solutionsBn,
}: {
  topic: StudyPromptsTopic;
  solutions: Record<string, string>;
  solutionsBn: Record<string, string>;
}) {
  const { i18n } = useTranslation();
  const hydrated = useHydrated();
  const isBn = hydrated && i18n.resolvedLanguage === "bn";

  const prompts = topic.prompts.map((prompt) => ({
    ...prompt,
    display: translatePrompt(prompt.label, isBn ? "bn" : "en", topic.title),
    answer: isBn
      ? solutionsBn[prompt.label] ?? solutions[prompt.label]
      : solutions[prompt.label],
  }));

  return (
    <section
      data-no-translate
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      <div className="border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Study sheet</h2>
          <p className="mt-0.5 text-xs text-muted">
            {isBn
              ? `${topic.prompts.length}টি প্রশ্ন · উত্তর দেখতে প্রশ্ন খুলুন`
              : `${topic.prompts.length} questions · open a question to reveal the answer`}
          </p>
        </div>
      </div>

      <ul className="divide-y divide-border">
        {prompts.map((prompt, index) => (
          <li key={prompt.id}>
            <details
              name={`study-${topic.slug}`}
              open={index === 0}
              className="group"
            >
              <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70 [&::-webkit-details-marker]:hidden">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 font-mono text-[10px] text-muted">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1 text-sm font-medium leading-6 text-foreground">
                  {prompt.display}
                </span>
                <Icon
                  name="ChevronDown"
                  className="mt-0.5 size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
                />
              </summary>

              <div className="px-4 pb-4 sm:pl-12">
                <div className="border-t border-border/70 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-strong">
                    {isBn ? "উত্তর" : "Answer"}
                  </p>
                  <p className="mt-1.5 whitespace-pre-line text-sm leading-6 text-foreground">
                    {prompt.answer ?? (isBn ? "এখনও কোনো উত্তর নেই।" : "No answer yet.")}
                  </p>
                </div>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
