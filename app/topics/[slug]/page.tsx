import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { OccurrenceList } from "@/components/topics/occurrence-list";
import { PrevNext } from "@/components/topics/prev-next";
import { RelatedTopics } from "@/components/topics/related-topics";
import { StudyPrompts } from "@/components/topics/study-prompts";
import { TopicHeader } from "@/components/topics/topic-header";
import { TopicMeta } from "@/components/topics/topic-meta";
import { TopicGuide } from "@/components/topics/topic-guide";
import { TopicStudyBrief } from "@/components/topics/topic-study-brief";
import { LessonView } from "@/components/topics/lesson-view";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import {
  getDesignEntries,
  getRelatedTopics,
  getTopic,
  getTopicNeighbors,
  getTopicOccurrences,
  getTopics,
} from "@/lib/content";
import {
  getLessonBySlug,
  getLessonOnlySlugs,
  getLessonTrack,
  loadLessonDoc,
} from "@/lib/content/lessons";
import {
  getAuthoredQuestionsForLesson,
  getQuestionForTopic,
  loadAuthoredQuestion,
} from "@/lib/content/questions";
import type { AuthoredQuestionDoc } from "@/lib/content/lesson-types";
import {
  getAuthoredAnswerSet,
  getAuthoredAnswers,
} from "@/lib/content/authored-answers";
import { getTopicSolutions } from "@/lib/content/study-framework";
import { loadTopicGuide } from "@/lib/content/topic-guides";
import type { TopicGuideDoc } from "@/lib/content/topic-guide-types";
import { truncate } from "@/lib/utils/format";

export function generateStaticParams() {
  const slugs = new Set([
    ...getTopics().map((topic) => topic.slug),
    ...getLessonOnlySlugs(),
  ]);
  return [...slugs].map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const lesson = getLessonBySlug(slug);

  if (lesson) {
    const description = truncate(lesson.summary, 155);
    const design = getDesignEntries().find(
      (entry) => entry.item.topicSlug === lesson.slug
    );
    const canonical = design
      ? `/system-design/${design.slug}`
      : `/topics/${lesson.slug}`;

    return {
      title: truncate(lesson.title, 70),
      description,
      alternates: { canonical },
      openGraph: {
        title: truncate(lesson.title, 70),
        description,
        url: canonical,
      },
    };
  }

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
  const lessonRef = getLessonBySlug(slug);

  if (lessonRef) {
    const lesson = await loadLessonDoc(lessonRef.key);
    const track = lesson ? getLessonTrack(lesson.track) : undefined;
    if (!lesson || !track) notFound();

    const questionEntries = getAuthoredQuestionsForLesson(lesson.key);
    const questions = (
      await Promise.all(
        questionEntries.map((question) => loadAuthoredQuestion(question.slug))
      )
    ).filter((question): question is AuthoredQuestionDoc => Boolean(question));

    return <LessonView lesson={lesson} track={track} questions={questions} />;
  }

  const topic = getTopic(slug);
  if (!topic) notFound();

  const guide = await loadTopicGuide(topic.slug);
  return <StudySheetView topic={topic} guide={guide} />;
}

function StudySheetView({
  topic,
  guide,
}: {
  topic: NonNullable<ReturnType<typeof getTopic>>;
  guide?: TopicGuideDoc;
}) {
  const occurrences = getTopicOccurrences(topic);
  const related = getRelatedTopics(topic);
  const neighbors = getTopicNeighbors(topic);
  const context = occurrences[0];
  const authoredAnswers = getAuthoredAnswers(topic.slug, topic.prompts);
  const answerSet = getAuthoredAnswerSet(topic.slug);
  const catalogQuestion = getQuestionForTopic(topic.slug);
  const briefAuthored = answerSet
    ? {
        description: answerSet.short,
        mechanism: answerSet.deep,
        example: answerSet.production,
      }
    : catalogQuestion
      ? {
          description: catalogQuestion.answerText,
          mechanism: catalogQuestion.detailedText,
        }
      : undefined;
  const solutionsEn = {
    ...getTopicSolutions(topic, occurrences, "en"),
    ...(guide?.solutions ?? {}),
    ...authoredAnswers,
  };
  const solutionsBn = {
    ...getTopicSolutions(topic, occurrences, "bn"),
    ...authoredAnswers,
  };
  const briefTopic = {
    slug: topic.slug,
    title: topic.title,
    summary: topic.summary,
    kinds: topic.kinds,
    promptCount: topic.prompts.length,
  };
  const briefOccurrences = occurrences.map(({ track, section, item }) => ({
    itemId: item.id,
    trackSlug: track.slug,
    trackTitle: track.title,
    sectionTitle: section.title,
    sectionAnchor: section.anchor,
    prompt: item.prompt,
    command: item.command,
    symptom: item.symptom,
    fix: item.fix,
    childLabels: item.children.map((child) => child.label),
    sourceFile: item.source.file,
    sourceLine: item.source.line,
  }));
  const briefRelated = related.map((item) => ({
    slug: item.slug,
    title: item.title,
  }));
  const promptTopic = {
    slug: topic.slug,
    title: topic.title,
    prompts: topic.prompts.map((prompt) => ({
      id: prompt.id,
      label: prompt.label,
    })),
  };
  const lessonLink = guide?.lesson
    ? {
        href: `/topics/${guide.lesson}${
          guide.lessonAnchor ? `#${guide.lessonAnchor}` : ""
        }`,
        label: guide.lessonLabel ? `Lesson: ${guide.lessonLabel}` : "Open the guided lesson",
      }
    : context
      ? {
          href: `/topics/track/${context.track.slug}#${context.section.anchor}`,
          label: `Open ${context.section.title} in ${context.track.title}`,
        }
      : undefined;

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 space-y-6">
        <TopicHeader topic={topic} context={context} lessonLink={lessonLink} />
        {guide ? (
          <TopicGuide guide={guide} />
        ) : (
          <TopicStudyBrief
            topic={briefTopic}
            occurrences={briefOccurrences}
            related={briefRelated}
            authored={briefAuthored}
          />
        )}
        <StudyPrompts topic={promptTopic} solutions={solutionsEn} solutionsBn={solutionsBn} />
        <OccurrenceList occurrences={occurrences} />
        <RelatedTopics topics={related} />
        <PrevNext prev={neighbors.prev} next={neighbors.next} />
      </div>
      <TopicMeta
        topic={topic}
        occurrences={occurrences}
        guideKind={guide ? "authored" : "brief"}
      />
    </div>
  );
}
