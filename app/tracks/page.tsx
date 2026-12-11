import type { Metadata } from "next";
import { TrackCard } from "@/components/tracks/track-card";
import { PageHeader } from "@/components/ui/page-header";
import { getStats, getTracks, getTrackTopics } from "@/lib/content";
import { getLessonsForCatalogTrack } from "@/lib/content/lessons";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Tracks",
  description:
    "Seven structured curriculum tracks covering software engineering core, frontend, backend, Node.js, full-stack tooling, must-know topics, and senior frontend/databases.",
  alternates: { canonical: "/tracks" },
};

export default function TracksPage() {
  const tracks = getTracks();
  const stats = getStats();
  const lessonCounts = Object.fromEntries(
    tracks.map((track) => [track.slug, getLessonsForCatalogTrack(track.slug).length])
  );

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Curriculum"
        title="Tracks"
        description={`${formatNumber(stats.tracks)} source tracks, ${formatNumber(
          stats.sections
        )} sections, and ${formatNumber(
          stats.items
        )} outline items, with guided lessons surfaced on each track page. Pick a track, work through the study prompts, and track confidence locally.`}
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {tracks.map((track) => (
          <TrackCard
            key={track.slug}
            track={track}
            topicSlugs={getTrackTopics(track)}
            lessonCount={lessonCounts[track.slug]}
          />
        ))}
      </div>
    </div>
  );
}
