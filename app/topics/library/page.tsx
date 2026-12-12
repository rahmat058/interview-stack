import type { Metadata } from "next";
import { TopicDirectory } from "@/components/topics/topic-directory";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { PageHeader } from "@/components/ui/page-header";
import { getStats, getTopicSummaries, getTracks } from "@/lib/content";
import { getLessonByTopicSlug } from "@/lib/content/lessons";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Topic library",
  description:
    "Every canonical topic extracted from the source outlines. Filter by track or kind, bookmark what matters, and open a study sheet.",
  alternates: { canonical: "/topics/library" },
};

export default function TopicLibraryPage() {
  const stats = getStats();
  const topics = getTopicSummaries().map((topic) => {
    const lesson = getLessonByTopicSlug(topic.slug);
    return lesson ? { ...topic, hasLesson: true, lessonSlug: lesson.slug } : topic;
  });
  const tracks = getTracks().map((track) => ({
    slug: track.slug,
    title: track.title,
    accent: track.accent,
  }));

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: "Topics", href: "/topics" }, { label: "Topic library" }]} />

      <PageHeader
        eyebrow="Library"
        title="Topic library"
        description={`${formatNumber(
          stats.topics
        )} canonical topics from the source outlines. Filter by track or kind, then open a lesson or study sheet.`}
      />

      <TopicDirectory topics={topics} tracks={tracks} />
    </div>
  );
}
