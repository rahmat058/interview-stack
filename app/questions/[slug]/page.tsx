import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { QuestionDetail } from "@/components/questions/question-detail";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import {
  getAuthoredQuestion,
  getAuthoredQuestions,
  loadAuthoredQuestion,
} from "@/lib/content/questions";
import { truncate } from "@/lib/utils/format";

export function generateStaticParams() {
  return getAuthoredQuestions().map((question) => ({ slug: question.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const question = getAuthoredQuestion(slug);
  if (!question) return { title: "Question not found" };

  const description = `Model answer, production considerations, and follow-ups for ${question.title}`;

  return {
    title: truncate(question.title, 70),
    description,
    alternates: { canonical: `/questions/${question.slug}` },
    openGraph: {
      title: truncate(question.title, 70),
      description,
      url: `/questions/${question.slug}`,
    },
  };
}

export default function AuthoredQuestionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <QuestionContent params={params} />
    </Suspense>
  );
}

async function QuestionContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const question = await loadAuthoredQuestion(slug);
  if (!question) notFound();
  return <QuestionDetail question={question} />;
}
