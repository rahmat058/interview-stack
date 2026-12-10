import type { Metadata } from "next";
import { QuestionBank } from "@/components/questions/question-bank";
import { PageHeader } from "@/components/ui/page-header";
import { getQuestions, getStats, getTracks } from "@/lib/content";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Question bank",
  description:
    "Interview questions and senior engineering challenges with self-answer space, attempt tracking, and local self-ratings.",
  alternates: { canonical: "/questions" },
};

export default function QuestionsPage() {
  const questions = getQuestions();
  const stats = getStats();
  const tracks = getTracks().map((track) => ({ slug: track.slug, title: track.title }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Practice"
        title="Question bank"
        description={`${formatNumber(stats.questions)} interview questions and ${formatNumber(
          stats.challenges
        )} senior challenges. Answer in your own words, self-rate the attempt, and keep notes locally.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">Reference answers are pending.</span>{" "}
        This is a self-testing surface: write the answer you would give, rate how it went, and
        revisit the ones marked shaky or missed. Nothing is generated or scored automatically.
      </div>

      <QuestionBank questions={questions} tracks={tracks} />
    </div>
  );
}
