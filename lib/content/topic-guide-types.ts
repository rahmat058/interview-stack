import type { LessonDiagram, LessonHeading } from "./lesson-types";

export interface TopicGuideDoc {
  schemaVersion: 1;
  slug: string;
  title: string;
  summary: string;
  readTimeMinutes: number;
  headings: LessonHeading[];
  html: string;
  diagrams: LessonDiagram[];
  solutions: Record<string, string>;
  lesson?: string;
  lessonAnchor?: string;
  lessonLabel?: string;
  sourceFile: string;
}

export interface TopicGuideManifestEntry {
  slug: string;
  title: string;
  summary: string;
  readTimeMinutes: number;
  sourceFile: string;
  headingCount: number;
  hasDiagrams: boolean;
  solutionCount: number;
}

export interface TopicGuideManifest {
  schemaVersion: 1;
  guides: TopicGuideManifestEntry[];
}
