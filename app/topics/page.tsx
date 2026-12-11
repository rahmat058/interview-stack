import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { LessonHub } from "@/components/topics/lesson-hub";
import { TopicDirectory } from "@/components/topics/topic-directory";
import { TopicsTabs } from "@/components/topics/topics-tabs";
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
  const lessonCount = lessonTracks.reduce(
    (total, track) =>
      total + track.subjects.reduce((count, subject) => count + subject.lessons.length, 0),
    0
  );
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
        Guided lessons include explanations, runnable examples, and diagrams. Every canonical
        topic also has a study sheet with question-by-question answer text, plus an authored
        reference or a generated study guide.
      </div>

      <TopicsTabs
        lessonCount={lessonCount}
        topicCount={topics.length}
        lessonDescription="Authored, topic-wise lessons with runnable code, diagrams, and worked examples across every curriculum track."
        libraryDescription="Every canonical topic extracted from the source outlines. Filter by track or kind, bookmark what matters, and open a study sheet."
        lessons={
          <LessonHub
            tracks={lessonTracks}
            questionCounts={questionCounts}
            showHeader={false}
          />
        }
        library={<TopicDirectory topics={topics} tracks={tracks} />}
      />
    </div>
  );
}
