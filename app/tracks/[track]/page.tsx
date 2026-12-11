import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SectionCard } from "@/components/tracks/section-card";
import { TrackHeader } from "@/components/tracks/track-header";
import { LessonHub } from "@/components/topics/lesson-hub";
import { ButtonLink } from "@/components/ui/button";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { getTrack, getTracks, getTrackTopics, getTrackSections } from "@/lib/content";
import { getLessonTracksForCatalogTrack } from "@/lib/content/lessons";
import { getAuthoredQuestionCount } from "@/lib/content/questions";

export function generateStaticParams() {
  return getTracks().map((track) => ({ track: track.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ track: string }>;
}): Promise<Metadata> {
  const { track: slug } = await params;
  const track = getTrack(slug);

  if (!track) return { title: "Track not found" };

  return {
    title: track.title,
    description: track.description,
    alternates: { canonical: `/tracks/${track.slug}` },
    openGraph: {
      title: track.title,
      description: track.description,
      url: `/tracks/${track.slug}`,
    },
  };
}

export default function TrackPage({
  params,
}: {
  params: Promise<{ track: string }>;
}) {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <TrackContent params={params} />
    </Suspense>
  );
}

async function TrackContent({
  params,
}: {
  params: Promise<{ track: string }>;
}) {
  const { track: slug } = await params;
  const track = getTrack(slug);

  if (!track) notFound();

  const topicSlugs = getTrackTopics(track);
  const sections = getTrackSections(track);
  const lessonTracks = getLessonTracksForCatalogTrack(track.slug);
  const questionCounts = Object.fromEntries(
    lessonTracks.flatMap((lessonTrack) =>
      lessonTrack.subjects.flatMap((subject) =>
        subject.lessons.map((lesson) => [
          lesson.key,
          getAuthoredQuestionCount(lesson.key),
        ])
      )
    )
  );

  return (
    <div className="space-y-8">
      <TrackHeader track={track} topicSlugs={topicSlugs} />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">Content status:</span> the outline is
        imported from{" "}
        <span className="font-mono text-[11px]">content/catalog/{track.sourceFile}</span>. Topics
        with an authored lesson open the guided lesson; the rest keep a study sheet with prompts
        and local notes. Guided lessons below are filtered to this track.
      </div>

      {lessonTracks.length ? (
        <LessonHub tracks={lessonTracks} questionCounts={questionCounts} />
      ) : null}

      {sections.length ? (
        <div className="space-y-3">
          {track.sections.map((section, index) => (
            <SectionCard key={section.id} section={section} defaultOpen={index === 0} />
          ))}
        </div>
      ) : (
        <EmptyState
          title="No sections in this track"
          description="This track has no parsed sections yet."
          action={
            <ButtonLink href="/tracks" variant="secondary" size="sm">
              Back to tracks
            </ButtonLink>
          }
        />
      )}
    </div>
  );
}
