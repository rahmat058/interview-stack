import { ContentText } from "@/components/i18n/content-text";
import { Icon } from "@/components/ui/icon";
import type { TopicGuideDoc } from "@/lib/content/topic-guide-types";
import { CodeTabs } from "./code-tabs";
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
            <ContentText text={guide.summary} /> · {guide.readTimeMinutes} min read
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

      <div id={articleId} className="lesson-article px-4 py-5 sm:px-6">
        <div data-content-translate dangerouslySetInnerHTML={{ __html: guide.html }} />
        {guide.codeTabs?.tabs?.length ? <CodeTabs codeTabs={guide.codeTabs} /> : null}
      </div>
      <LessonInteractions articleId={articleId} diagrams={guide.diagrams} />
    </section>
  );
}
