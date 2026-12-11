import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { getSectionHref } from "@/lib/content";
import { ANSWER_FRAMEWORK } from "@/lib/content/study-framework";
import type { ItemContext, Topic } from "@/lib/content/types";

function uniqueStrings(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

export function TopicStudyBrief({
  topic,
  occurrences,
  related,
}: {
  topic: Topic;
  occurrences: ItemContext[];
  related: Topic[];
}) {
  const trackTitles = uniqueStrings(occurrences.map(({ track }) => track.title));
  const contexts = uniqueStrings(occurrences.map(({ section }) => section.title));
  const prompts = uniqueStrings(occurrences.map(({ item }) => item.prompt));
  const commands = uniqueStrings(occurrences.map(({ item }) => item.command));
  const symptoms = uniqueStrings(occurrences.map(({ item }) => item.symptom));
  const fixes = uniqueStrings(occurrences.map(({ item }) => item.fix));
  const children = uniqueStrings(
    occurrences.flatMap(({ item }) => item.children.map((child) => child.label))
  );

  const summary =
    topic.summary ||
    `Study guide for ${topic.title}, drawn from ${occurrences.length} source ${
      occurrences.length === 1 ? "context" : "contexts"
    }${contexts.length ? ` in ${contexts.join(", ")}` : ""}. Use the questions below to build a definition, a concrete example, and the trade-offs.`;

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Study guide</h2>
          <p className="mt-0.5 text-xs leading-5 text-muted">{summary}</p>
        </div>
        <Badge tone="info">
          Generated · {topic.prompts.length} {topic.prompts.length === 1 ? "answer" : "answers"}
        </Badge>
      </div>

      <div className="space-y-5 px-4 py-5 text-sm leading-6 text-muted">
        {prompts.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              Interview prompt
            </h3>
            <div className="mt-2 space-y-2">
              {prompts.map((prompt) => (
                <p
                  key={prompt}
                  className="rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-foreground"
                >
                  {prompt}
                </p>
              ))}
            </div>
          </div>
        ) : null}

        {symptoms.length || fixes.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {symptoms.length ? (
              <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-warning">
                  Symptom
                </p>
                <p className="mt-1 text-muted-strong">{symptoms.join(" ")}</p>
              </div>
            ) : null}
            {fixes.length ? (
              <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-success">
                  Fix
                </p>
                <p className="mt-1 text-muted-strong">{fixes.join(" ")}</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {commands.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              Command
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-background/60 p-3 font-mono text-xs leading-5 text-foreground">
              <code>{commands.join("\n")}</code>
            </pre>
          </div>
        ) : null}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            What a strong answer covers
          </h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {ANSWER_FRAMEWORK.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            Appears in
          </h3>
          <ul className="mt-2 space-y-2">
            {occurrences.map(({ track, section, item }) => (
              <li key={item.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <Link
                  href={getSectionHref(track.slug, section.anchor)}
                  className="font-medium text-foreground transition-colors hover:text-accent"
                >
                  {track.title}
                  <span className="px-1.5 text-muted">›</span>
                  {section.title}
                </Link>
                <span className="font-mono text-[10px] text-muted">
                  {item.source.file}:{item.source.line}
                </span>
              </li>
            ))}
          </ul>
          {trackTitles.length ? (
            <p className="mt-2 text-xs text-muted">Tracks: {trackTitles.join(" · ")}</p>
          ) : null}
        </div>

        {children.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              Subtopics
            </h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {children.map((child) => (
                <span
                  key={child}
                  className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] text-muted-strong"
                >
                  {child}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {related.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              Related topics
            </h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {related.map((item) => (
                <Link
                  key={item.slug}
                  href={`/topics/${item.slug}`}
                  className="rounded-full border border-border bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted-strong transition-colors hover:border-accent/40 hover:text-accent"
                >
                  {item.title}
                </Link>
              ))}
            </div>
          </div>
        ) : null}

        <p className="flex items-start gap-2 rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-xs leading-5">
          <Icon name="Info" className="mt-0.5 size-3.5 shrink-0 text-accent" />
          The questions and solutions are below. Write your answer first, then compare it with
          the exact solution or the study-brief answer outline.
        </p>
      </div>
    </section>
  );
}
