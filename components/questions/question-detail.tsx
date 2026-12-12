import { ContentText } from "@/components/i18n/content-text";
import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/ui/breadcrumbs";
import { Icon } from "@/components/ui/icon";
import { LessonInteractions } from "@/components/topics/lesson-interactions";
import { getTrack } from "@/lib/content";
import type { AuthoredQuestionDoc } from "@/lib/content/lesson-types";
import { getQuestionTrackSlug } from "@/lib/content/question-catalog";
import { cn } from "@/lib/utils/cn";
import { QuestionQuiz } from "./question-quiz";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

function AnswerSection({
  title,
  icon,
  tone,
  html,
}: {
  title: string;
  icon: string;
  tone: "info" | "danger";
  html: string;
}) {
  const styles =
    tone === "info"
      ? {
          box: "border-info/25 bg-info/5",
          icon: "border-info/30 bg-info/10 text-info",
          title: "text-info",
        }
      : {
          box: "border-danger/25 bg-danger/5",
          icon: "border-danger/30 bg-danger/10 text-danger",
          title: "text-danger",
        };

  return (
    <div className={cn("rounded-lg border p-4", styles.box)}>
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-md border",
            styles.icon
          )}
        >
          <Icon name={icon} className="size-3.5" />
        </span>
        <h2 className={cn("text-sm font-semibold", styles.title)}>{title}</h2>
      </div>
      <div
        data-content-translate
        className="lesson-article mt-3"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

function ModelAnswer({ question }: { question: AuthoredQuestionDoc }) {
  return (
    <div className="space-y-5">
      {question.promptHtml ? (
        <div
          data-content-translate
          className="lesson-article"
          dangerouslySetInnerHTML={{ __html: question.promptHtml }}
        />
      ) : null}

      {question.shortAnswerHtml ? (
        <div className="rounded-lg border border-accent/30 bg-accent/5 p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent">
            Short answer
          </p>
          <div
            data-content-translate
            className="lesson-article mt-2"
            dangerouslySetInnerHTML={{ __html: question.shortAnswerHtml }}
          />
        </div>
      ) : null}

      {question.detailedAnswerHtml ? (
        <div>
          <h2 className="text-sm font-semibold text-foreground">Detailed answer</h2>
          <div
            data-content-translate
            className="lesson-article mt-2"
            dangerouslySetInnerHTML={{ __html: question.detailedAnswerHtml }}
          />
        </div>
      ) : null}

      {question.followUpHtml ? (
        <AnswerSection
          title="Follow-up questions"
          icon="CircleHelp"
          tone="info"
          html={question.followUpHtml}
        />
      ) : null}

      {question.mistakesHtml ? (
        <AnswerSection
          title="Common mistakes"
          icon="TriangleAlert"
          tone="danger"
          html={question.mistakesHtml}
        />
      ) : null}
    </div>
  );
}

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

      <QuestionQuiz
        id={question.id}
        options={question.options}
        correctOption={question.correctOption}
      >
        <div id="question-model-answer">
          <ModelAnswer question={question} />
        </div>
      </QuestionQuiz>

      <LessonInteractions
        articleId="question-model-answer"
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
