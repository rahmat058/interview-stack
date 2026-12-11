export type TopicStatus = "new" | "learning" | "review" | "mastered";
export type QuestionResult = "nailed" | "partial" | "missed";

export interface TopicProgress {
  status: TopicStatus;
  confidence: number;
  notes: string;
  checkedPrompts: string[];
  answers: Record<string, string>;
  updatedAt: string;
}

export interface QuestionProgress {
  attempts: number;
  result?: QuestionResult;
  notes: string;
  updatedAt: string;
}

export interface DesignProgress {
  sections: Record<string, string>;
  checked: string[];
  updatedAt: string;
}

export interface StreakState {
  current: number;
  longest: number;
  lastStudyDate: string | null;
  history: string[];
}

export interface ProgressState {
  version: 1;
  bookmarks: string[];
  topics: Record<string, TopicProgress>;
  questions: Record<string, QuestionProgress>;
  designs: Record<string, DesignProgress>;
  streak: StreakState;
}

export function createEmptyProgress(): ProgressState {
  return {
    version: 1,
    bookmarks: [],
    topics: {},
    questions: {},
    designs: {},
    streak: {
      current: 0,
      longest: 0,
      lastStudyDate: null,
      history: [],
    },
  };
}

export const EMPTY_PROGRESS: ProgressState = createEmptyProgress();
