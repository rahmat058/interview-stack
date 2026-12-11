import { Icon } from "@/components/ui/icon";
import type {
  AuthoredQuestionManifestEntry,
  LessonDoc,
  LessonManifestTrack,
} from "@/lib/content/lesson-types";
import { LessonFooterNav } from "./lesson-footer-nav";
import { LessonHeader } from "./lesson-header";
import { LessonInteractions } from "./lesson-interactions";
import { LessonNotes } from "./lesson-notes";
import { LessonPractice } from "./lesson-practice";
import { LessonSidebar } from "./lesson-sidebar";
import { LessonToc } from "./lesson-toc";

export function LessonView({
  lesson,
  track,
  questions,
}: {
  lesson: LessonDoc;
  track: LessonManifestTrack;
  questions: AuthoredQuestionManifestEntry[];
}) {
  return (
    <div className="min-w-0">
      <LessonHeader lesson={lesson} questionCount={questions.length} />

      <details className="group mt-6 rounded-xl border border-border bg-surface lg:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
          <Icon name="List" className="size-4 text-muted" />
          Lessons in {track.title}
          <Icon
            name="ChevronDown"
            className="ml-auto size-4 text-muted transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="border-t border-border p-3">
          <LessonSidebar
            track={track}
            currentSlug={lesson.slug}
            currentSubjectId={lesson.subject}
            idPrefix="mobile"
          />
        </div>
      </details>

      <details className="group mt-3 rounded-xl border border-border bg-surface xl:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
          <Icon name="ListFilter" className="size-4 text-muted" />
          On this page
          <Icon
            name="ChevronDown"
            className="ml-auto size-4 text-muted transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="border-t border-border p-4">
          <LessonToc headings={lesson.headings} />
        </div>
      </details>

      <div className="mt-8 grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)_15rem]">
        <aside className="hidden lg:block">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto pr-1">
            <LessonSidebar
              track={track}
              currentSlug={lesson.slug}
              currentSubjectId={lesson.subject}
              idPrefix="desktop"
            />
          </div>
        </aside>

        <div className="min-w-0">
          <p
            data-no-translate
            className="lang-bn-note mb-3 rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-xs leading-5 text-muted"
          >
            এই lesson-এর মূল content English-এ আছে; technical terms English-এই রাখা হয়েছে।
          </p>
          <article
            id="lesson-article"
            data-no-translate
            className="lesson-article"
            dangerouslySetInnerHTML={{ __html: lesson.html }}
          />
          <LessonInteractions articleId="lesson-article" diagrams={lesson.diagrams} />

          <div className="mt-10 space-y-6">
            <LessonNotes slug={lesson.slug} />
            <LessonPractice questions={questions} />
            <LessonFooterNav prev={lesson.prev} next={lesson.next} />
          </div>
        </div>

        <aside className="hidden xl:block">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto">
            <LessonToc headings={lesson.headings} />
          </div>
        </aside>
      </div>
    </div>
  );
}
