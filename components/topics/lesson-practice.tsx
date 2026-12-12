import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import type { AuthoredQuestionManifestEntry } from "@/lib/content/lesson-types";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

export function LessonPractice({
  questions,
}: {
  questions: AuthoredQuestionManifestEntry[];
}) {
  if (!questions.length) return null;

  return (
    <section id="practice-questions" className="scroll-mt-24">
      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Practice this lesson</h2>
            <p className="mt-0.5 text-xs text-muted">
              {questions.length} guided {questions.length === 1 ? "question" : "questions"} with
              model answers and senior follow-ups.
            </p>
          </div>
          <Link
            href="/questions/library"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            Question bank
            <Icon name="ArrowRight" className="size-3.5" />
          </Link>
        </div>

        <ul className="divide-y divide-border">
          {questions.map((question) => (
            <li key={question.slug}>
              <Link
                href={`/questions/${question.slug}`}
                className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
              >
                <Icon
                  name="CircleHelp"
                  className="mt-0.5 size-4 shrink-0 text-muted transition-colors group-hover:text-accent"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-6 text-foreground">
                    {question.title}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5">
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
                  </span>
                </span>
                <Icon
                  name="ArrowRight"
                  className="mt-1 size-4 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
                />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
