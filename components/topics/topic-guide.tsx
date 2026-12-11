import { Icon } from "@/components/ui/icon";
import type { TopicGuideDoc } from "@/lib/content/topic-guide-types";
import { LessonInteractions } from "./lesson-interactions";

export function TopicGuide({ guide }: { guide: TopicGuideDoc }) {
  const articleId = `topic-guide-${guide.slug}`;
  const solutionCount = Object.keys(guide.solutions).length;

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Reference guide</h2>
          <p className="mt-0.5 text-xs leading-5 text-muted">
            {guide.summary} · {guide.readTimeMinutes} min read
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1">
            <Icon name="Workflow" className="size-3.5" />
            {guide.diagrams.length
              ? `${guide.diagrams.length} ${
                  guide.diagrams.length === 1 ? "diagram" : "diagrams"
                }`
              : "Text only"}
          </span>
          {solutionCount ? (
            <span className="inline-flex items-center gap-1">
              <Icon name="CheckCheck" className="size-3.5" />
              {solutionCount} exact solutions
            </span>
          ) : null}
        </div>
      </div>

      <p
        data-no-translate
        className="lang-bn-note border-b border-border bg-surface-2/40 px-4 py-2 text-xs leading-5 text-muted"
      >
        এই reference guide-টি English-এ আছে; technical terms English-এই রাখা হয়েছে। নিচের study
        sheet বাংলায়।
      </p>

      <div
        id={articleId}
        data-no-translate
        className="lesson-article px-4 py-5 sm:px-6"
        dangerouslySetInnerHTML={{ __html: guide.html }}
      />
      <LessonInteractions articleId={articleId} diagrams={guide.diagrams} />
    </section>
  );
}
