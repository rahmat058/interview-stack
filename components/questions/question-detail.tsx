import { ContentText } from "@/components/i18n/content-text";
import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/ui/breadcrumbs";
import { Icon } from "@/components/ui/icon";
import { LessonInteractions } from "@/components/topics/lesson-interactions";
import type { AuthoredQuestionDoc } from "@/lib/content/lesson-types";
import { QuestionPractice } from "./question-practice";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

export function QuestionDetail({ question }: { question: AuthoredQuestionDoc }) {
  const crumbs: BreadcrumbItem[] = [
    { label: "Questions", href: "/questions" },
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
          <Badge tone="success">Model answer</Badge>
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

      <QuestionPractice id={question.id} />

      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70">
            <Icon name="Eye" className="size-4 text-muted" />
            Reveal model answer
            <Icon
              name="ChevronDown"
              className="ml-auto size-4 text-muted transition-transform group-open:rotate-180"
            />
          </summary>

          <div
            id="question-model-answer"
            className="space-y-5 border-t border-border p-4 sm:p-5"
          >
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
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Follow-up questions
                </h2>
                <div
                  data-content-translate
                  className="lesson-article mt-2"
                  dangerouslySetInnerHTML={{ __html: question.followUpHtml }}
                />
              </div>
            ) : null}

            {question.mistakesHtml ? (
              <div>
                <h2 className="text-sm font-semibold text-foreground">Common mistakes</h2>
                <div
                  data-content-translate
                  className="lesson-article mt-2"
                  dangerouslySetInnerHTML={{ __html: question.mistakesHtml }}
                />
              </div>
            ) : null}
          </div>
        </details>
      </section>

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
          lesson. The model answer is authored; your notes and self-rating stay in this
          browser.
        </p>
      </div>
    </div>
  );
}
