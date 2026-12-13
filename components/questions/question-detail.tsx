import { ContentText } from "@/components/i18n/content-text";
import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/ui/breadcrumbs";
import { Icon } from "@/components/ui/icon";
import { LessonInteractions } from "@/components/topics/lesson-interactions";
import { getTrack } from "@/lib/content";
import type { AuthoredQuestionDoc } from "@/lib/content/lesson-types";
import { getQuestionTrackSlug } from "@/lib/content/question-catalog";
import { ModelAnswer, QuestionPrompt } from "./model-answer";
import { QuestionQuiz } from "./question-quiz";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

export function QuestionDetail({ question }: { question: AuthoredQuestionDoc }) {
  const trackSlug = getQuestionTrackSlug(question);
  const track = trackSlug ? getTrack(trackSlug) : undefined;
  const crumbs: BreadcrumbItem[] = [
    { label: "Questions", href: "/questions" },
    ...(trackSlug
      ? [
          {
            label: track?.title ?? question.trackTitle,
            href: `/questions/track/${trackSlug}`,
          },
        ]
      : []),
    { label: question.lessonTitle, href: `/topics/${question.lessonUrlSlug}` },
    { label: question.title },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="border-b border-border pb-6">
        <Breadcrumbs items={crumbs} />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Badge tone={DIFFICULTY_TONES[question.difficulty] ?? "neutral"}>
            {question.difficulty}
          </Badge>
          <Badge tone="success">MCQ</Badge>
          <Badge tone="neutral">{question.subjectTitle}</Badge>
          {question.tags.map((tag) => (
            <span
              key={tag}
              className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted"
            >
              {tag}
            </span>
          ))}
        </div>

        <h1 className="mt-3 text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          <ContentText text={question.title} />
        </h1>

        <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted">
          <Link
            href={`/topics/${question.lessonUrlSlug}`}
            className="inline-flex items-center gap-1.5 font-medium text-muted transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            <Icon name="BookOpen" className="size-3.5" />
            Read the lesson: {question.lessonTitle}
          </Link>
          <span className="font-mono text-[10px]">
            {question.source.file}:{question.source.line}
          </span>
        </div>
      </header>

      <div id="question-content" className="space-y-4">
        {question.promptHtml ? (
          <div className="rounded-xl border border-border bg-surface p-4">
            <QuestionPrompt question={question} />
          </div>
        ) : null}

        <QuestionQuiz
          id={question.id}
          options={question.options}
          correctOption={question.correctOption}
        >
          <ModelAnswer question={question} />
        </QuestionQuiz>
      </div>

      <LessonInteractions
        articleId="question-content"
        diagrams={question.diagrams}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 p-4">
        <p className="text-xs leading-5 text-muted">
          This question is part of the{" "}
          <Link
            href={`/topics/${question.lessonUrlSlug}`}
            className="font-medium text-accent hover:underline"
          >
            {question.lessonTitle}
          </Link>{" "}
          lesson. The model answer is authored; your attempts and progress stay in this
          browser.
        </p>
      </div>
    </div>
  );
}
