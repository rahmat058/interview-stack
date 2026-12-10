import type { ItemKind, SectionKind } from "./types";

export const KIND_LABELS: Record<ItemKind, string> = {
  concept: "Concept",
  question: "Question",
  command: "Command",
  design: "Design",
  scenario: "Scenario",
  challenge: "Challenge",
};

export const KIND_ICONS: Record<ItemKind, string> = {
  concept: "Lightbulb",
  question: "CircleHelp",
  command: "Terminal",
  design: "Network",
  scenario: "TriangleAlert",
  challenge: "Target",
};

export const SECTION_KIND_LABELS: Record<SectionKind, string> = {
  outline: "Outline",
  questions: "Questions",
  design: "Design",
  scenarios: "Scenarios",
  commands: "Commands",
  checklist: "Checklist",
};

export const SECTION_KIND_ICONS: Record<SectionKind, string> = {
  outline: "List",
  questions: "CircleHelp",
  design: "Network",
  scenarios: "TriangleAlert",
  commands: "Terminal",
  checklist: "ListChecks",
};

export const ACCENT_STYLES: Record<
  string,
  {
    root: string;
    text: string;
    bg: string;
    border: string;
    dot: string;
    bar: string;
  }
> = {
  emerald: {
    root: "accent-emerald",
    text: "accent-text",
    bg: "accent-bg",
    border: "accent-border",
    dot: "accent-dot",
    bar: "accent-bar",
  },
  sky: {
    root: "accent-sky",
    text: "accent-text",
    bg: "accent-bg",
    border: "accent-border",
    dot: "accent-dot",
    bar: "accent-bar",
  },
  violet: {
    root: "accent-violet",
    text: "accent-text",
    bg: "accent-bg",
    border: "accent-border",
    dot: "accent-dot",
    bar: "accent-bar",
  },
  amber: {
    root: "accent-amber",
    text: "accent-text",
    bg: "accent-bg",
    border: "accent-border",
    dot: "accent-dot",
    bar: "accent-bar",
  },
  rose: {
    root: "accent-rose",
    text: "accent-text",
    bg: "accent-bg",
    border: "accent-border",
    dot: "accent-dot",
    bar: "accent-bar",
  },
  blue: {
    root: "accent-blue",
    text: "accent-text",
    bg: "accent-bg",
    border: "accent-border",
    dot: "accent-dot",
    bar: "accent-bar",
  },
  orange: {
    root: "accent-orange",
    text: "accent-text",
    bg: "accent-bg",
    border: "accent-border",
    dot: "accent-dot",
    bar: "accent-bar",
  },
};

export function accentStyle(accent: string) {
  return ACCENT_STYLES[accent] ?? ACCENT_STYLES.emerald;
}

export type StatusKey = "new" | "learning" | "review" | "mastered";

export const STATUS_LABELS: Record<StatusKey, string> = {
  new: "Not started",
  learning: "Learning",
  review: "Review",
  mastered: "Mastered",
};

export const STATUS_TONES: Record<StatusKey, string> = {
  new: "neutral",
  learning: "info",
  review: "warning",
  mastered: "success",
};

export type ResultKey = "nailed" | "partial" | "missed";

export const RESULT_LABELS: Record<ResultKey, string> = {
  nailed: "Got it",
  partial: "Shaky",
  missed: "Missed",
};

export const RESULT_TONES: Record<ResultKey, string> = {
  nailed: "success",
  partial: "warning",
  missed: "danger",
};

export const CONFIDENCE_LABELS = [
  "Not rated",
  "1 · Shaky",
  "2 · Developing",
  "3 · Comfortable",
  "4 · Strong",
  "5 · Mastered",
];
