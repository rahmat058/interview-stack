export type LessonDifficulty = "beginner" | "intermediate" | "advanced";

export type QuestionScope = "lesson" | "catalog";

export interface LessonHeading {
  id: string;
  text: string;
  depth: 2 | 3;
}

export interface LessonDiagram {
  id: string;
  code: string;
  caption?: string;
}

export interface LessonRef {
  key: string;
  lessonSlug: string;
  urlSlug: string;
  title: string;
}

export interface LessonDoc {
  schemaVersion: 1;
  key: string;
  slug: string;
  lessonSlug: string;
  topicSlug: string | null;
  track: string;
  trackTitle: string;
  subject: string;
  subjectTitle: string;
  title: string;
  summary: string;
  difficulty: LessonDifficulty;
  tags: string[];
  objectives: string[];
  prerequisites: string[];
  catalogTracks: string[];
  sourceFile: string;
  sourceHash: string;
  readTimeMinutes: number;
  headings: LessonHeading[];
  html: string;
  diagrams: LessonDiagram[];
  prev: LessonRef | null;
  next: LessonRef | null;
}

export interface LessonManifestLesson {
  key: string;
  slug: string;
  lessonSlug: string;
  topicSlug: string | null;
  title: string;
  summary: string;
  difficulty: LessonDifficulty;
  tags: string[];
  catalogTracks: string[];
  readTimeMinutes: number;
  sourceFile: string;
  headingCount: number;
  hasDiagrams: boolean;
  prev: LessonRef | null;
  next: LessonRef | null;
}

export interface LessonManifestSubject {
  id: string;
  title: string;
  description: string;
  order: number;
  lessons: LessonManifestLesson[];
}

export interface LessonManifestTrack {
  id: string;
  title: string;
  description: string;
  icon: string;
  accent: string;
  order: number;
  subjects: LessonManifestSubject[];
}

export interface LessonManifest {
  schemaVersion: 1;
  tracks: LessonManifestTrack[];
}

export interface AuthoredQuestionManifestEntry {
  id: string;
  slug: string;
  scope?: QuestionScope;
  topicSlug?: string | null;
  topicTitle?: string | null;
  sectionSlug?: string | null;
  title: string;
  difficulty: LessonDifficulty;
  tags: string[];
  answerText?: string;
  detailedText?: string;
  optionCount: number;
  lessonKey: string;
  lessonSlug: string;
  lessonUrlSlug: string;
  lessonTitle: string;
  track: string;
  trackTitle: string;
  subject: string;
  subjectTitle: string;
  sourceFile: string;
  hasDiagrams: boolean;
}

export interface AuthoredQuestionDoc extends AuthoredQuestionManifestEntry {
  schemaVersion: 1;
  options: string[];
  correctOption: number;
  promptHtml: string;
  shortAnswerHtml: string;
  detailedAnswerHtml: string;
  followUpHtml: string;
  mistakesHtml: string;
  diagrams: LessonDiagram[];
  source: {
    file: string;
    line: number;
  };
}

export interface AuthoredQuestionManifest {
  schemaVersion: 1;
  entries: AuthoredQuestionManifestEntry[];
  countsByLesson: Record<string, number>;
}
