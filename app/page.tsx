import type { Metadata } from "next";
import { ContentStatus } from "@/components/home/content-status";
import { FeaturedPractice } from "@/components/home/featured-practice";
import { HomeHero } from "@/components/home/home-hero";
import { StartHere } from "@/components/home/start-here";
import { TrackGrid } from "@/components/home/track-grid";
import {
  getCommands,
  getDesigns,
  getQuestions,
  getSources,
  getStats,
  getTracks,
} from "@/lib/content";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default function Home() {
  const stats = getStats();

  return (
    <div className="space-y-10">
      <HomeHero stats={stats} />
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
