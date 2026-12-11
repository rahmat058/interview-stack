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
            {topic.prompts.length} questions · answers below
          </p>
        </div>
        <CopyButton value={studySheet} label="Copy sheet" />
      </div>

      <ul className="divide-y divide-border">
        {topic.prompts.map((prompt) => (
          <li key={prompt.id} className="px-4 py-4">
            <p className="text-sm font-medium leading-6 text-foreground">
              {prompt.label}
            </p>
            <div className="mt-2 rounded-lg border border-border bg-surface-2/40 px-3 py-3">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-strong">
                <Icon name="Lightbulb" className="size-3.5 text-accent" />
                Answer
              </p>
              <p className="mt-2 text-sm leading-6 text-foreground">
                {solutions[prompt.label] ?? "No answer yet."}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
