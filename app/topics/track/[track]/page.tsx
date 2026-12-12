import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProgressMeter } from "@/components/progress/progress-meter";
import { SectionCard } from "@/components/tracks/section-card";
import { TrackToc, type TocLesson, type TocTopic } from "@/components/topics/track-toc";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { accentStyle } from "@/lib/content/derive";
import {
  getTopicSummaries,
  getTrack,
  getTracks,
  getTrackTopics,
} from "@/lib/content";
import { getLessonByTopicSlug, getLessonTracksForCatalogTrack } from "@/lib/content/lessons";
import { getAuthoredQuestionCount } from "@/lib/content/questions";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";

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
    title: `${track.title} — table of contents`,
    description: track.description,
    alternates: { canonical: `/topics/track/${track.slug}` },
    openGraph: {
      title: track.title,
      description: track.description,
      url: `/topics/track/${track.slug}`,
    },
  };
}

export default async function TopicTrackPage({
  params,
}: {
  params: Promise<{ track: string }>;
}) {
  const { track: slug } = await params;
  const track = getTrack(slug);
  if (!track) notFound();

  const accent = accentStyle(track.accent);
  const topicSlugs = getTrackTopics(track);
  const lessonTracks = getLessonTracksForCatalogTrack(track.slug);

  const lessons: TocLesson[] = lessonTracks.flatMap((lessonTrack) =>
    lessonTrack.subjects.flatMap((subject) =>
      subject.lessons.map((lesson) => ({
        key: lesson.key,
        slug: lesson.slug,
        title: lesson.title,
        summary: lesson.summary,
        difficulty: lesson.difficulty,
        readTimeMinutes: lesson.readTimeMinutes,
        questionCount: getAuthoredQuestionCount(lesson.key),
        hasDiagrams: lesson.hasDiagrams,
        subjectId: subject.id,
        subjectTitle: subject.title,
      }))
    )
  );

  const topics: TocTopic[] = getTopicSummaries()
    .filter((topic) => topic.trackSlugs.includes(track.slug))
    .map((topic) => ({
      slug: topic.slug,
      title: topic.title,
      kinds: topic.kinds,
      contextTitles: topic.contextTitles,
      hasLesson: Boolean(getLessonByTopicSlug(topic.slug)),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

  const firstLesson = lessons[0];

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[{ label: "Topics", href: "/topics" }, { label: track.title }]}
      />

      <header
        className={cn(
          "overflow-hidden rounded-2xl border border-border bg-surface p-5",
          accent.root
        )}
      >
        <div className="flex flex-wrap items-start gap-4">
          <span
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-lg border",
              accent.bg,
              accent.border,
              accent.text
            )}
          >
            <Icon name={track.icon} className="size-5" />
          </span>

          <div className="min-w-0 flex-1">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              Track
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
              {track.title}
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
              {track.description}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge tone="neutral">{track.sections.length} sections</Badge>
              <Badge tone="neutral">{formatNumber(track.stats.items)} items</Badge>
              <Badge tone="success">{formatNumber(lessons.length)} guided lessons</Badge>
              <Badge tone="accent">{formatNumber(topics.length)} topics</Badge>
            </div>
          </div>

          <div className="flex w-full flex-col gap-3 sm:w-auto sm:items-end">
            <ProgressMeter topicSlugs={topicSlugs} label="topics studied" />
            {firstLesson ? (
              <ButtonLink href={`/topics/${firstLesson.slug}`} size="sm">
                Start learning
                <Icon name="ArrowRight" className="size-3.5" />
              </ButtonLink>
            ) : null}
          </div>
        </div>
      </header>

      <TrackToc lessons={lessons} topics={topics} />

      {track.sections.length ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                Curriculum outline
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
                Every source section and item for this track. Items open their topic study
                sheet, question, design canvas, or command sheet.
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              {track.sections.length} sections
            </span>
          </div>

          <div className="space-y-3">
            {track.sections.map((section) => (
              <SectionCard key={section.id} section={section} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
