import type { Metadata } from "next";
import { TrackCard } from "@/components/tracks/track-card";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import {
  getStats,
  getTopicSummaries,
  getTracks,
  getTrackTopics,
} from "@/lib/content";
import { getLessonsForCatalogTrack, getLessonTracks } from "@/lib/content/lessons";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Topics & lessons",
  description:
    "Pick a curriculum track to open its table of contents, then read any guided lesson or canonical engineering interview topic.",
  alternates: { canonical: "/topics" },
};

export default function TopicsPage() {
  const tracks = getTracks();
  const stats = getStats();
  const topics = getTopicSummaries();
  const lessonCount = getLessonTracks().reduce(
    (total, track) =>
      total + track.subjects.reduce((count, subject) => count + subject.lessons.length, 0),
    0
  );

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Learn"
        title="Topics & lessons"
        description={`${formatNumber(lessonCount)} guided lessons and ${formatNumber(
          stats.topics
        )} canonical topics across ${formatNumber(
          tracks.length
        )} tracks. Pick a track to open its table of contents, then open any lesson or topic.`}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <p>
          <span className="font-medium text-muted-strong">One track at a time.</span> Each card
          opens a table of contents with the guided lessons and the canonical topics for that
          track.
        </p>
        <ButtonLink href="/topics/library" variant="secondary" size="sm">
          Browse all {formatNumber(stats.topics)} topics
          <Icon name="ArrowRight" className="size-3.5" />
        </ButtonLink>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {tracks.map((track) => (
          <TrackCard
            key={track.slug}
            track={track}
            topicSlugs={getTrackTopics(track)}
            lessonCount={getLessonsForCatalogTrack(track.slug).length}
            topicCount={topics.filter((topic) => topic.trackSlugs.includes(track.slug)).length}
            href={`/topics/track/${track.slug}`}
          />
        ))}
      </div>
    </div>
  );
}
