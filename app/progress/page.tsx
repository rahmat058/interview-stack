import type { Metadata } from "next";
import { ProgressDashboard } from "@/components/progress/progress-dashboard";
import { PageHeader } from "@/components/ui/page-header";
import {
  getDesignEntries,
  getQuestions,
  getStats,
  getTopics,
  getTracks,
  getTrackTopics,
} from "@/lib/content";
import { getLessonSummaryList } from "@/lib/content/lessons";
import { getAuthoredQuestions } from "@/lib/content/questions";
import type { ProgressLookup } from "@/lib/progress/hooks";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Progress",
  description:
    "Local-first progress dashboard: studied topics, mastered topics, confidence, notes, bookmarks, question attempts, design canvases, and streaks.",
  alternates: { canonical: "/progress" },
};

export default function ProgressPage() {
  const stats = getStats();

  const tracks = getTracks().map((track) => ({
    slug: track.slug,
    title: track.title,
    icon: track.icon,
    accent: track.accent,
    topicSlugs: getTrackTopics(track),
  }));

  const topicLookup = Object.fromEntries(
    getTopics().map((topic) => [
      topic.slug,
      { title: topic.title, href: `/topics/${topic.slug}` },
    ])
  );
  for (const lesson of getLessonSummaryList()) {
    topicLookup[lesson.slug] = {
      title: lesson.title,
      href: `/topics/${lesson.slug}`,
    };
  }

  const questionLookup = Object.fromEntries(
    getQuestions().map(({ item }) => [
      item.id,
      { title: item.label, href: `/questions/library#${item.anchor}` },
    ])
  );
  for (const question of getAuthoredQuestions()) {
    questionLookup[question.id] = {
      title: question.title,
      href: `/questions/${question.slug}`,
    };
  }

  const lookup: ProgressLookup = {
    topics: topicLookup,
    questions: questionLookup,
    designs: Object.fromEntries(
      getDesignEntries().map((entry) => [
        entry.slug,
        { title: entry.item.label, href: `/system-design/${entry.slug}` },
      ])
    ),
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Personal"
        title="Progress"
        description={`Track your way through ${formatNumber(
          stats.topics
        )} canonical topics and the guided lessons. Everything on this page is stored in this browser and can be exported as JSON.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">Local-first by design.</span> No account,
        no server, no sync. Export your data before clearing site data or moving to another
        machine.
      </div>

      <ProgressDashboard tracks={tracks} lookup={lookup} />
    </div>
  );
}
