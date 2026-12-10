import type { Metadata } from "next";
import { AuthoredQuestionBank } from "@/components/questions/authored-question-bank";
import { QuestionBank } from "@/components/questions/question-bank";
import { QuestionTabs } from "@/components/questions/question-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { getQuestions, getStats, getTracks } from "@/lib/content";
import { getAuthoredQuestions } from "@/lib/content/questions";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Question bank",
  description:
    "Guided Node.js, Express, and NestJS questions with model answers and follow-ups, plus interview questions and senior challenges with local self-practice.",
  alternates: { canonical: "/questions" },
};

export default function QuestionsPage() {
  const questions = getQuestions();
  const authored = getAuthoredQuestions();
  const stats = getStats();
  const tracks = getTracks().map((track) => ({ slug: track.slug, title: track.title }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Practice"
        title="Question bank"
        description={`${formatNumber(authored.length)} guided questions with model answers, plus ${formatNumber(
          stats.questions
        )} outline interview questions and ${formatNumber(
          stats.challenges
        )} senior challenges for self-practice.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">
          Guided questions have worked answers; outline questions do not.
        </span>{" "}
        Answer first, then reveal the model answer. Notes and self-ratings stay in this browser.
      </div>

      <QuestionTabs
        guided={<AuthoredQuestionBank questions={authored} />}
        outline={<QuestionBank questions={questions} tracks={tracks} />}
        guidedCount={authored.length}
        outlineCount={questions.length}
      />
    </div>
  );
}
