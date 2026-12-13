import Link from "next/link";
import { ModelAnswer, QuestionPrompt } from "@/components/questions/model-answer";
import { QuestionQuiz } from "@/components/questions/question-quiz";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import type { AuthoredQuestionDoc } from "@/lib/content/lesson-types";
import { LessonInteractions } from "./lesson-interactions";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

export function LessonPractice({
  questions,
}: {
  questions: AuthoredQuestionDoc[];
}) {
  if (!questions.length) return null;

  return (
    <section id="practice-questions" className="scroll-mt-24 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Practice this lesson
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            {questions.length} guided {questions.length === 1 ? "question" : "questions"} with
            model answers and senior follow-ups. Pick an answer, then reveal the full solution.
          </p>
        </div>
        <Link
          href="/questions/library"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          Question bank
          <Icon name="ArrowRight" className="size-3.5" />
        </Link>
      </div>

      <div className="space-y-5">
        {questions.map((question) => (
          <div key={question.id} className="space-y-3">
            <div id={`question-${question.slug}`}>
              {question.promptHtml ? (
                <div className="mb-3 rounded-xl border border-border bg-surface p-4">
                  <QuestionPrompt question={question} />
                </div>
              ) : null}

              <QuestionQuiz
                id={question.id}
                options={question.options}
                correctOption={question.correctOption}
                header={
                  <div>
                    <h3 className="text-base font-semibold leading-6 text-foreground">
                      {question.title}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge tone={DIFFICULTY_TONES[question.difficulty] ?? "neutral"}>
                        {question.difficulty}
                      </Badge>
                      {question.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                }
              >
                <ModelAnswer question={question} />
              </QuestionQuiz>
            </div>

            <LessonInteractions
              articleId={`question-${question.slug}`}
              diagrams={question.diagrams}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
