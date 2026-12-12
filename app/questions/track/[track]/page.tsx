import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { QuestionToc } from "@/components/questions/question-toc";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { getTrack, getTracks } from "@/lib/content";
import { accentStyle } from "@/lib/content/derive";
import {
  getGuidedQuestionsForTrack,
  getOutlineQuestionsForTrack,
  groupGuidedQuestions,
  toOutlineRows,
} from "@/lib/content/question-catalog";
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
    title: `${track.title} — questions`,
    description: `Guided MCQs, outline questions, and senior challenges for ${track.title}.`,
    alternates: { canonical: `/questions/track/${track.slug}` },
    openGraph: {
      title: `${track.title} — questions`,
      description: track.description,
      url: `/questions/track/${track.slug}`,
    },
  };
}

export default async function QuestionTrackPage({
  params,
}: {
  params: Promise<{ track: string }>;
}) {
  const { track: slug } = await params;
  const track = getTrack(slug);
  if (!track) notFound();

  const accent = accentStyle(track.accent);
  const guided = getGuidedQuestionsForTrack(track.slug);
  const guidedGroups = groupGuidedQuestions(track.slug, guided).map((group) => ({
    key: group.key,
    title: group.title,
    href: group.href,
    subtitle: group.subtitle,
    questions: group.questions.map((question) => ({
      id: question.id,
      slug: question.slug,
      title: question.title,
      difficulty: question.difficulty,
      optionCount: question.optionCount,
      tags: question.tags,
    })),
  }));

  const outlineEntries = getOutlineQuestionsForTrack(track.slug);
  const outline = toOutlineRows(outlineEntries);
  const challengeCount = outlineEntries.filter(
    (entry) => entry.item.kind === "challenge"
  ).length;
  const outlineQuestionCount = outline.length - challengeCount;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[{ label: "Questions", href: "/questions" }, { label: track.title }]}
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
              Track questions
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
              {track.title}
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
              {track.description}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge tone="success">{formatNumber(guided.length)} guided MCQs</Badge>
              {outlineQuestionCount ? (
                <Badge tone="info">
                  {formatNumber(outlineQuestionCount)} outline questions
                </Badge>
              ) : null}
              {challengeCount ? (
                <Badge tone="warning">{formatNumber(challengeCount)} challenges</Badge>
              ) : null}
            </div>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
            {guided[0] ? (
              <ButtonLink href={`/questions/${guided[0].slug}`} size="sm">
                Start practising
                <Icon name="ArrowRight" className="size-3.5" />
              </ButtonLink>
            ) : null}
            <ButtonLink href={`/topics/track/${track.slug}`} variant="secondary" size="sm">
              Study this track
            </ButtonLink>
            <ButtonLink href="/questions/library" variant="ghost" size="sm">
              All questions
            </ButtonLink>
          </div>
        </div>
      </header>

      {guidedGroups.length || outline.length ? (
        <QuestionToc guided={guidedGroups} outline={outline} />
      ) : (
        <div className="rounded-xl border border-border bg-surface px-4 py-10 text-center">
          <p className="text-sm font-medium text-foreground">
            No questions authored for this track yet.
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted">
            The topic track already has guided lessons and canonical study sheets to work
            through.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <ButtonLink href={`/topics/track/${track.slug}`} size="sm">
              Open the topic table of contents
            </ButtonLink>
            <ButtonLink href="/questions/library" variant="secondary" size="sm">
              Browse all questions
            </ButtonLink>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs text-muted">
        <span>Missed a question? Re-read the matching lesson or study sheet, then retry.</span>
        <Link
          href={`/topics/track/${track.slug}`}
          className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
        >
          Topic table of contents
          <Icon name="ArrowRight" className="size-3" />
        </Link>
      </div>
    </div>
  );
}
