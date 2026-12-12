import type { Metadata } from "next";
import Link from "next/link";
import { QuestionTrackCard } from "@/components/questions/question-track-card";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { getStats, getTracks } from "@/lib/content";
import {
  getGuidedQuestionsForTrack,
  getOutlineQuestionsForTrack,
} from "@/lib/content/question-catalog";
import { getAuthoredQuestions } from "@/lib/content/questions";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Question bank",
  description:
    "Guided multiple-choice questions with worked answers, plus outline questions and senior challenges, organised by track.",
  alternates: { canonical: "/questions" },
};

export default function QuestionsPage() {
  const authored = getAuthoredQuestions();
  const stats = getStats();

  const cards = getTracks().map((track) => {
    const guided = getGuidedQuestionsForTrack(track.slug);
    const outline = getOutlineQuestionsForTrack(track.slug);
    return {
      track,
      guidedCount: guided.length,
      outlineCount: outline.filter((entry) => entry.item.kind !== "challenge").length,
      challengeCount: outline.filter((entry) => entry.item.kind === "challenge").length,
    };
  });

  const outlineCount = cards.reduce((total, card) => total + card.outlineCount, 0);
  const challengeCount = cards.reduce((total, card) => total + card.challengeCount, 0);
  const lessonBanks = new Set(authored.map((question) => question.lessonKey)).size;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Practice"
        title="Question bank"
        description={`${formatNumber(authored.length)} guided multiple-choice questions with worked solutions, plus ${formatNumber(
          stats.questions
        )} outline questions and ${formatNumber(
          stats.challenges
        )} senior challenges. Pick a track to open its table of contents.`}
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat
          label="Guided MCQs"
          value={formatNumber(authored.length)}
          hint="Worked answers"
          className="border-border/70 bg-background/40"
        />
        <Stat
          label="Outline questions"
          value={formatNumber(outlineCount)}
          hint="Inline practice"
          className="border-border/70 bg-background/40"
        />
        <Stat
          label="Senior challenges"
          value={formatNumber(challengeCount)}
          hint="Advanced prompts"
          className="border-border/70 bg-background/40"
        />
        <Stat
          label="Lessons with banks"
          value={formatNumber(lessonBanks)}
          hint="Question sets"
          className="border-border/70 bg-background/40"
        />
      </div>

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">
          Pick a track to open its question table of contents.
        </span>{" "}
        Each row links to the worked answer, and your attempts stay in this browser.{" "}
        <Link href="/questions/library" className="font-medium text-accent hover:underline">
          Search all questions
        </Link>
        .
      </div>

      <section>
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Pick a track
            </h2>
            <p className="mt-1 text-sm text-muted">
              Seven tracks, each with its guided MCQs and outline bank in one table.
            </p>
          </div>
          <Link
            href="/questions/library"
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            All questions
            <Icon name="ArrowRight" className="size-3" />
          </Link>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cards.map(({ track, guidedCount, outlineCount, challengeCount }) => (
            <QuestionTrackCard
              key={track.slug}
              track={track}
              guidedCount={guidedCount}
              outlineCount={outlineCount}
              challengeCount={challengeCount}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
