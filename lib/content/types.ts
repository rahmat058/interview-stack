export type ItemKind =
  | "concept"
  | "question"
  | "command"
  | "design"
  | "scenario"
  | "challenge";

export type SectionKind =
  | "outline"
  | "questions"
  | "design"
  | "scenarios"
  | "commands"
  | "checklist";

export interface SourceRef {
  file: string;
  line: number;
}

export interface Item {
  id: string;
  anchor: string;
  kind: ItemKind;
  label: string;
  rawLabel: string;
  prompt?: string;
  command?: string;
  options?: string[];
  correctOption?: number;
  answer?: string;
  symptom?: string;
  fix?: string;
  designType?: "lld" | "hld";
  designSlug?: string;
  counter?: string;
  children: Item[];
  topicSlug: string;
  source: SourceRef;
}

export interface Section {
  id: string;
  slug: string;
  anchor: string;
  title: string;
  rawTitle: string;
  kind: SectionKind;
  ordinal?: number;
  tag?: string;
  items: Item[];
  children?: Section[];
}

export interface TrackStats {
  sections: number;
  items: number;
  questions: number;
  designs: number;
  commands: number;
  scenarios: number;
  challenges: number;
}

export interface Track {
  slug: string;
  title: string;
  rawTitle: string;
  description: string;
  icon: string;
  accent: string;
  order: number;
  sourceFile: string;
  stats: TrackStats;
  sections: Section[];
}

export interface TopicAppearance {
  trackSlug: string;
  sectionId: string;
  itemId: string;
  context: string;
  href: string;
}

export interface StudyPrompt {
  id: string;
  label: string;
}

export interface Topic {
  slug: string;
  title: string;
  kinds: ItemKind[];
  prompts: StudyPrompt[];
  appearsIn: TopicAppearance[];
  related: string[];
  authored: boolean;
  keywords: string;
  summary?: string;
  hasLesson?: boolean;
  lessonSlug?: string;
}

export interface CurriculumStats {
  tracks: number;
  sections: number;
  items: number;
  topics: number;
  questions: number;
  designs: number;
  commands: number;
  scenarios: number;
  challenges: number;
}

export interface SourceSummary {
  file: string;
  trackSlug: string;
  sections: number;
  items: number;
}

export interface ContentWarning {
  file: string;
  line: number;
  message: string;
}

export interface Curriculum {
  version: number;
  generatedAt: string;
  tracks: Track[];
  topics: Topic[];
  warnings: ContentWarning[];
  stats: CurriculumStats;
  sources: SourceSummary[];
}

export interface SearchEntry {
  id: string;
  type:
    | "page"
    | "track"
    | "section"
    | "topic"
    | "lesson"
    | "question"
    | "design"
    | "command";
  title: string;
  subtitle: string;
  href: string;
  keywords: string;
}

export interface ItemContext {
  track: Track;
  section: Section;
  item: Item;
}

export interface TopicSummary {
  slug: string;
  title: string;
  kinds: ItemKind[];
  authored: boolean;
  trackSlugs: string[];
  trackTitles: string[];
  contextTitles: string[];
  hasLesson?: boolean;
  lessonSlug?: string;
}

export interface QuestionEntry {
  item: Item;
  track: Track;
  section: Section;
}

export interface DesignEntry {
  item: Item;
  track: Track;
  section: Section;
  slug: string;
}

export interface CommandEntry {
  item: Item;
  track: Track;
  section: Section;
}

export interface TopicNeighbor {
  slug: string;
  title: string;
}
