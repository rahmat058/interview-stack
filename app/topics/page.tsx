import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { TopicDirectory } from "@/components/topics/topic-directory";
import { getStats, getTopicSummaries, getTracks } from "@/lib/content";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Topic library",
  description:
    "Browse every canonical engineering interview topic, filter by track or kind, and open a structured study sheet with prompts and local notes.",
  alternates: { canonical: "/topics" },
};

export default function TopicsPage() {
  const topics = getTopicSummaries();
  const tracks = getTracks().map((track) => ({
    slug: track.slug,
    title: track.title,
    accent: track.accent,
  }));
  const stats = getStats();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Library"
        title="Topic library"
        description={`${formatNumber(stats.topics)} canonical topics from ${formatNumber(
          stats.items
        )} outline items. Search, filter by track or kind, and open a study sheet.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">Reference answers are pending.</span>{" "}
        Each topic page gives you a structured set of prompts, related source contexts, and a
        local notes editor. Nothing is fabricated.
      </div>

      <TopicDirectory topics={topics} tracks={tracks} />
    </div>
  );
}
