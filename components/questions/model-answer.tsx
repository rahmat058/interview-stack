import { Icon } from "@/components/ui/icon";
import type { AuthoredQuestionDoc } from "@/lib/content/lesson-types";
import { cn } from "@/lib/utils/cn";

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

export function QuestionPrompt({ question }: { question: AuthoredQuestionDoc }) {
  if (!question.promptHtml) return null;

  return (
    <div
      data-content-translate
      className="lesson-article"
      dangerouslySetInnerHTML={{ __html: question.promptHtml }}
    />
  );
}

export function ModelAnswer({ question }: { question: AuthoredQuestionDoc }) {
  return (
    <div className="space-y-5">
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
