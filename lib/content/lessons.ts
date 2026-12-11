import lessonManifestJson from "@/content/generated/lessons/manifest.json";
import { LESSON_LOADERS } from "@/content/generated/lessons/loaders";
import type {
  LessonDoc,
  LessonManifest,
  LessonManifestLesson,
  LessonManifestSubject,
  LessonManifestTrack,
  LessonRef,
} from "@/lib/content/lesson-types";

const manifest = lessonManifestJson as unknown as LessonManifest;

export const lessonTracks: LessonManifestTrack[] = manifest.tracks;

const lessons: LessonManifestLesson[] = manifest.tracks.flatMap((track) =>
  track.subjects.flatMap((subject) => subject.lessons)
);

const lessonByKey = new Map(lessons.map((lesson) => [lesson.key, lesson]));
const lessonBySlug = new Map(lessons.map((lesson) => [lesson.slug, lesson]));

export function getLessonManifest(): LessonManifest {
  return manifest;
}

export function getLessonTracks(): LessonManifestTrack[] {
  return lessonTracks;
}

export function getLessonTrack(id: string): LessonManifestTrack | undefined {
  return lessonTracks.find((track) => track.id === id);
}

export function getLessonSubject(
  trackId: string,
  subjectId: string
): LessonManifestSubject | undefined {
  return getLessonTrack(trackId)?.subjects.find((subject) => subject.id === subjectId);
}

export function getLessonBySlug(slug: string): LessonManifestLesson | undefined {
  return lessonBySlug.get(slug);
}

export function getLessonByKey(key: string): LessonManifestLesson | undefined {
  return lessonByKey.get(key);
}

export function getLessonByTopicSlug(topicSlug: string): LessonManifestLesson | undefined {
  return lessons.find((lesson) => lesson.topicSlug === topicSlug);
}

export function getLessonOnlySlugs(): string[] {
  return lessons.filter((lesson) => !lesson.topicSlug).map((lesson) => lesson.slug);
}

export function getLessonNeighbors(
  key: string
): { prev: LessonRef | null; next: LessonRef | null } {
  const lesson = lessonByKey.get(key);
  return { prev: lesson?.prev ?? null, next: lesson?.next ?? null };
}

export function getLessonSummaryList(): LessonManifestLesson[] {
  return lessons;
}

export function getLessonsForTrack(trackId: string): LessonManifestLesson[] {
  return getLessonTrack(trackId)?.subjects.flatMap((subject) => subject.lessons) ?? [];
}

export function getLessonsForCatalogTrack(
  catalogTrackSlug: string
): LessonManifestLesson[] {
  return lessons.filter((lesson) =>
    (lesson.catalogTracks ?? []).includes(catalogTrackSlug)
  );
}

export function getLessonTracksForCatalogTrack(
  catalogTrackSlug: string
): LessonManifestTrack[] {
  const result: LessonManifestTrack[] = [];

  for (const track of lessonTracks) {
    const subjects = track.subjects
      .map((subject) => ({
        ...subject,
        lessons: subject.lessons.filter((lesson) =>
          (lesson.catalogTracks ?? []).includes(catalogTrackSlug)
        ),
      }))
      .filter((subject) => subject.lessons.length > 0);

    if (subjects.length) {
      result.push({ ...track, subjects });
    }
  }

  return result;
}

export async function loadLessonDoc(key: string): Promise<LessonDoc | undefined> {
  const loader = LESSON_LOADERS[key];
  if (!loader) return undefined;
  return loader();
}
