import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { getSectionHref } from "@/lib/content";
import { ANSWER_FRAMEWORK } from "@/lib/content/study-framework";
import type { ItemContext, Topic } from "@/lib/content/types";
import { LessonInteractions } from "./lesson-interactions";

function uniqueStrings(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function mermaidLabel(value: string): string {
  return value
    .replace(/&/g, "and")
    .replace(/["\[\]{}();#|<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

const KIND_LABELS: Record<string, string> = {
  concept: "concept",
  question: "interview question",
  challenge: "challenge",
  design: "design problem",
  scenario: "production scenario",
  command: "command",
};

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
  const kind = KIND_LABELS[topic.kinds[0] ?? "concept"] ?? "topic";
  const summary = topic.summary?.trim();
  const description =
    summary && summary !== topic.title && summary.length >= 24 && !summary.endsWith("?")
      ? summary
      : `${topic.title} is a ${kind} in ${contexts.join(", ") || "the outline"}. A strong answer defines it, explains why it exists, gives a concrete example, and names the trade-offs.`;
  const example = commands.length
    ? `Run \`${commands[0]}\` in a safe environment. Show the before state, the exact command, the after state, and the risk of running it against production.`
    : symptoms.length || fixes.length
      ? `A production example for ${topic.title}: ${symptoms[0] ?? "the system shows the symptom"}. ${
          fixes[0] ? `The fix is ${fixes[0]}.` : "Walk through the diagnosis and the fix."
        }`
      : `Use a small ${contexts[0] ?? "service"} scenario: describe the before state, the decision that changes because of ${topic.title}, and the after state you would measure.`;

  const connectionTitles = [...related.map((item) => item.title), ...children].slice(0, 4);
  const diagramCode = [
    "flowchart LR",
    `  Track["${mermaidLabel(trackTitles[0] ?? "Curriculum")}"] --> Section["${mermaidLabel(
      contexts[0] ?? "Topic"
    )}"]`,
    `  Section --> Topic["${mermaidLabel(topic.title)}"]`,
    ...connectionTitles.map(
      (title, index) => `  Topic --> R${index + 1}["${mermaidLabel(title)}"]`
    ),
  ].join("\n");
  const diagramId = `topic-map-${topic.slug}`;
  const articleId = `topic-guide-${topic.slug}`;
  const diagramCaption = `Where ${topic.title} sits and what it connects to.`;

  return (
    <section id={articleId} className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Study guide</h2>
          <p className="mt-0.5 text-xs leading-5 text-muted">
            Generated from the outline context and {topic.prompts.length} study prompts.
          </p>
        </div>
        <Badge tone="info">
          Generated · {topic.prompts.length} {topic.prompts.length === 1 ? "answer" : "answers"}
        </Badge>
      </div>

      <div className="space-y-5 px-4 py-5 text-sm leading-6 text-muted">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            Description
          </h3>
          <p className="mt-2">{description}</p>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            Example
          </h3>
          <p className="mt-2">{example}</p>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            Diagram
          </h3>
          <div className="lesson-article mt-2">
            <figure
              data-mermaid-id={diagramId}
              className="mermaid-block"
              aria-label={`Topic map for ${topic.title}`}
            >
              <div className="mermaid-render">
                <pre className="mermaid-fallback">{diagramCode}</pre>
              </div>
              <figcaption>{diagramCaption}</figcaption>
            </figure>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            Trade-offs and bottlenecks
          </h3>
          <p className="mt-2">
            State the benefits of {topic.title}, the cost or bottleneck it creates, the
            mitigation, and the metric you would watch.
          </p>
        </div>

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
          Open a question in the study sheet below to reveal its answer.
        </p>
      </div>

      <LessonInteractions
        articleId={articleId}
        diagrams={[{ id: diagramId, code: diagramCode, caption: diagramCaption }]}
      />
    </section>
  );
}
