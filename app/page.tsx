import type { Metadata } from "next";
import { ContentStatus } from "@/components/home/content-status";
import { FeaturedPractice } from "@/components/home/featured-practice";
import { HomeHero } from "@/components/home/home-hero";
import { ProgressSnapshot } from "@/components/home/progress-snapshot";
import { StartHere } from "@/components/home/start-here";
import { TrackGrid } from "@/components/home/track-grid";
import {
  getCommands,
  getDesigns,
  getQuestions,
  getSources,
  getStats,
  getTopics,
  getTracks,
} from "@/lib/content";
import { getLessonTracks } from "@/lib/content/lessons";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default function Home() {
  const stats = getStats();
  const lessonCount = getLessonTracks().reduce(
    (total, track) =>
      total + track.subjects.reduce((count, subject) => count + subject.lessons.length, 0),
    0
  );

  return (
    <div className="space-y-10">
      <HomeHero stats={stats} lessonCount={lessonCount} />
      <ProgressSnapshot topicSlugs={getTopics().map((topic) => topic.slug)} />
      <StartHere />
      <TrackGrid tracks={getTracks()} />
      <FeaturedPractice
        stats={stats}
        designs={getDesigns()}
        questions={getQuestions()}
        commands={getCommands()}
      />
      <ContentStatus stats={stats} sources={getSources()} />
    </div>
  );
}
