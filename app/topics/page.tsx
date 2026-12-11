import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { LessonHub } from "@/components/topics/lesson-hub";
import { TopicDirectory } from "@/components/topics/topic-directory";
import { getStats, getTopicSummaries, getTracks } from "@/lib/content";
import { getLessonByTopicSlug, getLessonTracks } from "@/lib/content/lessons";
import { getAuthoredQuestionCount } from "@/lib/content/questions";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Topics & lessons",
  description:
    "Guided lessons across all seven curriculum tracks — backend, frontend, system design, databases, software engineering core, full-stack, and must-know topics — plus the full canonical engineering interview topic library.",
  alternates: { canonical: "/topics" },
};

export default function TopicsPage() {
  const lessonTracks = getLessonTracks();
  const questionCounts = Object.fromEntries(
    lessonTracks.flatMap((track) =>
      track.subjects.flatMap((subject) =>
        subject.lessons.map((lesson) => [
          lesson.key,
          getAuthoredQuestionCount(lesson.key),
        ])
      )
    )
  );

  const topics = getTopicSummaries().map((topic) => {
    const lesson = getLessonByTopicSlug(topic.slug);
    return lesson
      ? { ...topic, hasLesson: true, lessonSlug: lesson.slug }
      : topic;
  });

  const tracks = getTracks().map((track) => ({
    slug: track.slug,
    title: track.title,
    accent: track.accent,
  }));
  const stats = getStats();

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Learn"
        title="Topics & lessons"
        description={`${formatNumber(stats.topics)} canonical topics and ${formatNumber(
          stats.items
        )} outline items, with authored lessons that turn the highest-value topics into working code and diagrams.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">
          Lessons are authored; outlines are prompts.
        </span>{" "}
        Guided lessons include explanations, runnable examples, and diagrams, with a worked
        question set where one is authored. Canonical outline topics keep the structured study
        sheet and local notes.
      </div>

      <LessonHub tracks={lessonTracks} questionCounts={questionCounts} />

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Topic library
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
            Every canonical topic extracted from the source outlines. Filter by track or kind,
            bookmark what matters, and open a study sheet.
          </p>
        </div>
        <TopicDirectory topics={topics} tracks={tracks} />
      </section>
    </div>
  );
}
