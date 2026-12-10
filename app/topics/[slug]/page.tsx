import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { OccurrenceList } from "@/components/topics/occurrence-list";
import { PrevNext } from "@/components/topics/prev-next";
import { RelatedTopics } from "@/components/topics/related-topics";
import { StudyPrompts } from "@/components/topics/study-prompts";
import { TopicHeader } from "@/components/topics/topic-header";
import { TopicMeta } from "@/components/topics/topic-meta";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import {
  getRelatedTopics,
  getTopic,
  getTopicNeighbors,
  getTopicOccurrences,
  getTopics,
} from "@/lib/content";
import { truncate } from "@/lib/utils/format";

export function generateStaticParams() {
  return getTopics().map((topic) => ({ slug: topic.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const topic = getTopic(slug);

  if (!topic) return { title: "Topic not found" };

  const description = topic.summary
    ? truncate(topic.summary, 155)
    : `Study prompts, source contexts, and local notes for ${topic.title}.`;

  return {
    title: truncate(topic.title, 70),
    description,
    alternates: { canonical: `/topics/${topic.slug}` },
    openGraph: {
      title: truncate(topic.title, 70),
      description,
      url: `/topics/${topic.slug}`,
    },
  };
}

export default function TopicPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<ContentSkeleton variant="split" />}>
      <TopicContent params={params} />
    </Suspense>
  );
}

async function TopicContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const topic = getTopic(slug);

  if (!topic) notFound();

  const occurrences = getTopicOccurrences(topic);
  const related = getRelatedTopics(topic);
  const neighbors = getTopicNeighbors(topic);
  const context = occurrences[0];

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 space-y-6">
        <TopicHeader topic={topic} context={context} />
        <StudyPrompts topic={topic} />
        <OccurrenceList occurrences={occurrences} />
        <RelatedTopics topics={related} />
        <PrevNext prev={neighbors.prev} next={neighbors.next} />
      </div>
      <TopicMeta topic={topic} occurrences={occurrences} />
    </div>
  );
}
