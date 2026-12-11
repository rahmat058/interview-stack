import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/ui/breadcrumbs";
import { ButtonLink } from "@/components/ui/button";
import { ContentText } from "@/components/i18n/content-text";
import { Icon } from "@/components/ui/icon";
import type { LessonDoc } from "@/lib/content/lesson-types";
import { TopicControls } from "./topic-controls";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

export function LessonHeader({
  lesson,
  questionCount,
}: {
  lesson: LessonDoc;
  questionCount: number;
}) {
  const crumbs: BreadcrumbItem[] = [
    { label: "Topics", href: "/topics" },
    { label: lesson.trackTitle },
    { label: lesson.subjectTitle },
    { label: lesson.title },
  ];

  return (
    <header className="border-b border-border pb-6">
      <Breadcrumbs items={crumbs} />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Badge tone={DIFFICULTY_TONES[lesson.difficulty] ?? "neutral"}>
          {lesson.difficulty}
        </Badge>
        <Badge tone="neutral">
          <Icon name="Clock" className="size-3" />
          {lesson.readTimeMinutes} min read
        </Badge>
        <Badge tone="muted">{lesson.subjectTitle}</Badge>
        {lesson.tags.map((tag) => (
          <span
            key={tag}
            className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted"
          >
            {tag}
          </span>
        ))}
      </div>

      <h1 className="mt-3 max-w-3xl text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        {lesson.title}
      </h1>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-strong">
        <ContentText text={lesson.summary} />
      </p>

      {lesson.objectives.length ? (
        <ul className="mt-4 grid gap-2 text-sm leading-6 text-muted-strong sm:grid-cols-2">
          {lesson.objectives.map((objective) => (
            <li key={objective} className="flex items-start gap-2">
              <Icon name="Check" className="mt-1 size-3.5 shrink-0 text-accent" />
              <span>
                <ContentText text={objective} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <TopicControls slug={lesson.slug} />
        {questionCount > 0 ? (
          <ButtonLink href="#practice-questions" variant="secondary" size="sm">
            Practice {questionCount} {questionCount === 1 ? "question" : "questions"}
            <Icon name="ArrowRight" className="size-3.5" />
          </ButtonLink>
        ) : null}
      </div>

      <p className="mt-4 text-[11px] text-muted">
        <span className="font-mono">{lesson.sourceFile}</span>
        {" · "}Progress is saved in this browser.
      </p>
    </header>
  );
}
