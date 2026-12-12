"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { ANSWER_FRAMEWORK } from "@/lib/content/study-framework";
import { useHydrated } from "@/lib/progress/hooks";
import { LessonInteractions } from "./lesson-interactions";

export interface StudyBriefOccurrence {
  itemId: string;
  trackSlug: string;
  trackTitle: string;
  sectionTitle: string;
  sectionAnchor: string;
  prompt?: string;
  command?: string;
  symptom?: string;
  fix?: string;
  childLabels: string[];
  sourceFile: string;
  sourceLine: number;
}

export interface StudyBriefTopic {
  slug: string;
  title: string;
  summary?: string;
  kinds: string[];
  promptCount: number;
}

export interface StudyBriefRelated {
  slug: string;
  title: string;
}

function sectionHref(trackSlug: string, anchor: string): string {
  return `/tracks/${trackSlug}#${anchor}`;
}

const ANSWER_FRAMEWORK_BN = [
  "এক বাক্যে define করুন এবং boundary বলুন।",
  "কেন এটি আছে, কী problem solve করে এবং alternative কী—বলুন।",
  "Mechanism বা data flow বর্ণনা করুন।",
  "Trade-offs, bottlenecks এবং failure modes বলুন।",
  "একটি concrete production example এবং কীভাবে verify করবেন—বলুন।",
];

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
  authored,
}: {
  topic: StudyBriefTopic;
  occurrences: StudyBriefOccurrence[];
  related: StudyBriefRelated[];
  authored?: {
    description?: string;
    mechanism?: string;
    example?: string;
  };
}) {
  const { i18n } = useTranslation();
  const hydrated = useHydrated();
  const isBn = hydrated && i18n.resolvedLanguage === "bn";

  const trackTitles = uniqueStrings(occurrences.map(({ trackTitle }) => trackTitle));
  const contexts = uniqueStrings(occurrences.map(({ sectionTitle }) => sectionTitle));
  const prompts = uniqueStrings(occurrences.map(({ prompt }) => prompt));
  const commands = uniqueStrings(occurrences.map(({ command }) => command));
  const symptoms = uniqueStrings(occurrences.map(({ symptom }) => symptom));
  const fixes = uniqueStrings(occurrences.map(({ fix }) => fix));
  const children = uniqueStrings(occurrences.flatMap(({ childLabels }) => childLabels));
  const kind = KIND_LABELS[topic.kinds[0] ?? "concept"] ?? "topic";
  const summary = topic.summary?.trim();
  const hasSummary =
    Boolean(summary) &&
    summary !== topic.title &&
    summary!.length >= 24 &&
    !summary!.endsWith("?");

  const description =
    authored?.description ||
    (hasSummary
      ? summary!
      : isBn
        ? `${topic.title} হলো ${contexts.join(", ") || "outline"}-এর একটি ${kind}। একটি strong answer-এ definition, কেন এটি আছে, একটি concrete example এবং trade-offs থাকা উচিত।`
        : `${topic.title} is a ${kind} in ${contexts.join(", ") || "the outline"}. A strong answer defines it, explains why it exists, gives a concrete example, and names the trade-offs.`);

  const mechanism = authored?.mechanism;

  const example = authored?.example || (commands.length
    ? isBn
      ? `\`${commands[0]}\` safe environment-এ run করুন। before state, exact command, after state এবং production-এ risk—দেখান।`
      : `Run \`${commands[0]}\` in a safe environment. Show the before state, the exact command, the after state, and the risk of running it against production.`
    : symptoms.length || fixes.length
      ? isBn
        ? `${topic.title}-এর একটি production example: ${symptoms[0] ?? "system-এ symptom দেখা যায়"}। ${
            fixes[0] ? `Fix হলো ${fixes[0]}।` : "Diagnosis এবং fix ব্যাখ্যা করুন।"
          }`
        : `A production example for ${topic.title}: ${symptoms[0] ?? "the system shows the symptom"}. ${
            fixes[0] ? `The fix is ${fixes[0]}.` : "Walk through the diagnosis and the fix."
          }`
      : isBn
        ? `একটি ছোট ${contexts[0] ?? "service"} scenario নিন: before state, ${topic.title}-এর কারণে কোন decision বদলায়, এবং after state-এ কী measure করবেন—দেখান।`
        : `Use a small ${contexts[0] ?? "service"} scenario: describe the before state, the decision that changes because of ${topic.title}, and the after state you would measure.`);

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
  const diagramCaption = isBn
    ? `${topic.title}-এর topic map এবং connection।`
    : `Where ${topic.title} sits and what it connects to.`;
  const framework = isBn ? ANSWER_FRAMEWORK_BN : ANSWER_FRAMEWORK;

  return (
    <section
      id={articleId}
      data-no-translate
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Study guide</h2>
          <p className="mt-0.5 text-xs leading-5 text-muted">
            {isBn
              ? `Outline context এবং ${topic.promptCount}টি study prompt থেকে generated।`
              : `Generated from the outline context and ${topic.promptCount} study prompts.`}
          </p>
        </div>
        <Badge tone="info">
          {isBn
            ? `Generated · ${topic.promptCount}টি answer`
            : `Generated · ${topic.promptCount} ${
                topic.promptCount === 1 ? "answer" : "answers"
              }`}
        </Badge>
      </div>

      <div className="space-y-5 px-4 py-5 text-sm leading-6 text-muted">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "বর্ণনা" : "Description"}
          </h3>
          <p className="mt-2">{description}</p>
        </div>

        {mechanism ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              {isBn ? "কীভাবে কাজ করে" : "How it works"}
            </h3>
            <p className="mt-2 whitespace-pre-line">{mechanism}</p>
          </div>
        ) : null}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "উদাহরণ" : "Example"}
          </h3>
          <p className="mt-2 whitespace-pre-line">{example}</p>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "ডায়াগ্রাম" : "Diagram"}
          </h3>
          <div className="lesson-article mt-2">
            <figure
              data-mermaid-id={diagramId}
              className="mermaid-block"
              aria-label={diagramCaption}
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
            {isBn ? "Trade-offs ও bottlenecks" : "Trade-offs and bottlenecks"}
          </h3>
          <p className="mt-2">
            {isBn
              ? `${topic.title}-এর benefits, cost/bottleneck, mitigation এবং production-এ কোন metric দেখবেন—এগুলো বলুন।`
              : `State the benefits of ${topic.title}, the cost or bottleneck it creates, the mitigation, and the metric you would watch.`}
          </p>
        </div>

        {prompts.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              {isBn ? "Interview prompt" : "Interview prompt"}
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
                  {isBn ? "লক্ষণ" : "Symptom"}
                </p>
                <p className="mt-1 text-muted-strong">{symptoms.join(" ")}</p>
              </div>
            ) : null}
            {fixes.length ? (
              <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-success">
                  {isBn ? "সমাধান" : "Fix"}
                </p>
                <p className="mt-1 text-muted-strong">{fixes.join(" ")}</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {commands.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              {isBn ? "Command" : "Command"}
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-background/60 p-3 font-mono text-xs leading-5 text-foreground">
              <code>{commands.join("\n")}</code>
            </pre>
          </div>
        ) : null}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "একটি strong answer-এ যা থাকা উচিত" : "What a strong answer covers"}
          </h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {framework.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "যেখানে আছে" : "Appears in"}
          </h3>
          <ul className="mt-2 space-y-2">
            {occurrences.map((occurrence) => (
              <li
                key={occurrence.itemId}
                className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
              >
                <Link
                  href={sectionHref(occurrence.trackSlug, occurrence.sectionAnchor)}
                  className="font-medium text-foreground transition-colors hover:text-accent"
                >
                  {occurrence.trackTitle}
                  <span className="px-1.5 text-muted">›</span>
                  {occurrence.sectionTitle}
                </Link>
                <span className="font-mono text-[10px] text-muted">
                  {occurrence.sourceFile}:{occurrence.sourceLine}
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
              {isBn ? "Subtopics" : "Subtopics"}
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
              {isBn ? "Related topics" : "Related topics"}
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
          {isBn
            ? "নিচের study sheet-এ একটি প্রশ্ন খুললে উত্তর দেখা যাবে।"
            : "Open a question in the study sheet below to reveal its answer."}
        </p>
      </div>

      <LessonInteractions
        articleId={articleId}
        diagrams={[{ id: diagramId, code: diagramCode, caption: diagramCaption }]}
      />
    </section>
  );
}
