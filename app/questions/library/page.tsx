import type { Metadata } from "next";
import { AuthoredQuestionBank } from "@/components/questions/authored-question-bank";
import { QuestionBank } from "@/components/questions/question-bank";
import { QuestionTabs } from "@/components/questions/question-tabs";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { PageHeader } from "@/components/ui/page-header";
import { getQuestions, getStats, getTracks } from "@/lib/content";
import { getAuthoredQuestions } from "@/lib/content/questions";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "All questions",
  description:
    "Search and filter every guided multiple-choice question, outline interview question, and senior challenge in one place.",
  alternates: { canonical: "/questions/library" },
};

export default function QuestionsLibraryPage() {
  const questions = getQuestions();
  const authored = getAuthoredQuestions();
  const stats = getStats();
  const tracks = getTracks().map((track) => ({ slug: track.slug, title: track.title }));

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[{ label: "Questions", href: "/questions" }, { label: "All questions" }]}
      />

      <PageHeader
        eyebrow="Practice"
        title="All questions"
        description={`Search ${formatNumber(authored.length)} guided multiple-choice questions with worked solutions, plus ${formatNumber(
          stats.questions
        )} outline interview questions and ${formatNumber(
          stats.challenges
        )} senior challenges.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">
          Guided and outline questions are multiple-choice.
        </span>{" "}
        Pick an option, then open the exact answer or study sheet. Your attempts stay in this
        browser.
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
