import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import type { Topic } from "@/lib/content/types";

export function StudyPrompts({
  topic,
  solutions,
}: {
  topic: Topic;
  solutions: Record<string, string>;
}) {
  const studySheet = [
    `# ${topic.title}`,
    "",
    ...topic.prompts.flatMap((prompt) => [
      `## ${prompt.label}`,
      `Answer: ${solutions[prompt.label] ?? "No answer yet."}`,
      "",
    ]),
  ].join("\n");

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Study sheet</h2>
          <p className="mt-0.5 text-xs text-muted">
            {topic.prompts.length} questions · open a question to reveal the answer
          </p>
        </div>
        <CopyButton value={studySheet} label="Copy sheet" />
      </div>

      <ul className="divide-y divide-border">
        {topic.prompts.map((prompt, index) => (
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
                  {prompt.label}
                </span>
                <Icon
                  name="ChevronDown"
                  className="mt-0.5 size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
                />
              </summary>

              <div className="px-4 pb-4 sm:pl-12">
                <div className="rounded-lg border border-border bg-surface-2/40 px-3 py-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-strong">
                    <Icon name="Lightbulb" className="size-3.5 text-accent" />
                    Answer
                  </p>
                  <p className="mt-2 text-sm leading-6 text-foreground">
                    {solutions[prompt.label] ?? "No answer yet."}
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
