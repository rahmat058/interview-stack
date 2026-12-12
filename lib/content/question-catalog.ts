import { getQuestions } from "@/lib/content";
import { getLessonByKey } from "@/lib/content/lessons";
import { getAuthoredQuestions } from "@/lib/content/questions";
import type { AuthoredQuestionManifestEntry } from "@/lib/content/lesson-types";
import type { ItemKind, QuestionEntry } from "@/lib/content/types";

export interface GuidedQuestionGroup {
  key: string;
  title: string;
  href: string | null;
  subtitle: string;
  questions: AuthoredQuestionManifestEntry[];
}

export interface OutlineQuestionRow {
  id: string;
  anchor: string;
  label: string;
  kind: ItemKind;
  sectionTitle: string;
}

export function getQuestionTrackSlug(
  question: Pick<AuthoredQuestionManifestEntry, "scope" | "track" | "lessonKey">
): string | undefined {
  if (question.scope === "catalog") return question.track;
  return getLessonByKey(question.lessonKey)?.catalogTracks[0];
}

export function getGuidedQuestionsForTrack(
  trackSlug: string
): AuthoredQuestionManifestEntry[] {
  return getAuthoredQuestions().filter(
    (question) => getQuestionTrackSlug(question) === trackSlug
  );
}

export function groupGuidedQuestions(
  trackSlug: string,
  questions: AuthoredQuestionManifestEntry[]
): GuidedQuestionGroup[] {
  const map = new Map<string, GuidedQuestionGroup>();

  for (const question of questions) {
    const isCatalog = question.scope === "catalog";
    const key = isCatalog
      ? `catalog:${question.sectionSlug ?? question.subject}`
      : `lesson:${question.lessonKey}`;

    const group = map.get(key) ?? {
      key,
      title: isCatalog ? question.subjectTitle : question.lessonTitle,
      href: isCatalog
        ? `/topics/track/${trackSlug}#${question.sectionSlug ?? ""}`
        : `/topics/${question.lessonUrlSlug}`,
      subtitle: isCatalog
        ? `Catalog MCQs${question.sectionSlug ? ` · ${question.sectionSlug}` : ""}`
        : question.subjectTitle,
      questions: [],
    };

    group.questions.push(question);
    map.set(key, group);
  }

  return [...map.values()];
}

export function getOutlineQuestionsForTrack(trackSlug: string): QuestionEntry[] {
  return getQuestions().filter((entry) => entry.track.slug === trackSlug);
}

export function toOutlineRows(entries: QuestionEntry[]): OutlineQuestionRow[] {
  return entries.map(({ item, section }) => ({
    id: item.id,
    anchor: item.anchor,
    label: item.label,
    kind: item.kind,
    sectionTitle: section.title,
  }));
}
