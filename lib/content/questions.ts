import questionManifestJson from "@/content/generated/questions/manifest.json";
import { QUESTION_LOADERS } from "@/content/generated/questions/loaders";
import type {
  AuthoredQuestionDoc,
  AuthoredQuestionManifest,
  AuthoredQuestionManifestEntry,
} from "@/lib/content/lesson-types";

const manifest = questionManifestJson as unknown as AuthoredQuestionManifest;

export const authoredQuestions: AuthoredQuestionManifestEntry[] = manifest.entries;

const questionBySlug = new Map(
  manifest.entries.map((question) => [question.slug, question])
);

export function getAuthoredQuestions(): AuthoredQuestionManifestEntry[] {
  return manifest.entries;
}

export function getAuthoredQuestion(
  slug: string
): AuthoredQuestionManifestEntry | undefined {
  return questionBySlug.get(slug);
}

export function getAuthoredQuestionsForLesson(
  lessonKey: string
): AuthoredQuestionManifestEntry[] {
  return manifest.entries.filter((question) => question.lessonKey === lessonKey);
}

export function getAuthoredQuestionCount(lessonKey: string): number {
  return manifest.countsByLesson[lessonKey] ?? 0;
}

export async function loadAuthoredQuestion(
  slug: string
): Promise<AuthoredQuestionDoc | undefined> {
  const loader = QUESTION_LOADERS[slug];
  if (!loader) return undefined;
  return loader();
}
