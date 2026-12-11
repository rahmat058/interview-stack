"use client";

import { clamp, toDateKey } from "@/lib/utils/format";
import {
  createEmptyProgress,
  EMPTY_PROGRESS,
  type DesignProgress,
  type ProgressState,
  type QuestionProgress,
  type QuestionResult,
  type StreakState,
  type TopicProgress,
  type TopicStatus,
} from "./types";

const STORAGE_KEY = "interview-stack.progress.v1";
const MAX_NOTES = 20_000;
const MAX_HISTORY = 120;

let state: ProgressState = createEmptyProgress();
let initialized = false;
let storageListenerAttached = false;
const listeners = new Set<() => void>();

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function now(): string {
  return new Date().toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string"))];
}

function sanitizeTopic(value: unknown): TopicProgress | null {
  if (!isRecord(value)) return null;
  const status = value.status;
  if (status !== "new" && status !== "learning" && status !== "review" && status !== "mastered") {
    return null;
  }
  const answers: Record<string, string> = {};
  if (isRecord(value.answers)) {
    for (const [key, answer] of Object.entries(value.answers)) {
      if (typeof answer === "string") answers[key] = answer.slice(0, MAX_NOTES);
    }
  }
  return {
    status,
    confidence:
      typeof value.confidence === "number" ? Math.round(clamp(value.confidence, 0, 5)) : 0,
    notes: typeof value.notes === "string" ? value.notes.slice(0, MAX_NOTES) : "",
    checkedPrompts: sanitizeStrings(value.checkedPrompts),
    answers,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
  };
}

function sanitizeQuestion(value: unknown): QuestionProgress | null {
  if (!isRecord(value)) return null;
  const result =
    value.result === "nailed" || value.result === "partial" || value.result === "missed"
      ? value.result
      : undefined;
  return {
    attempts:
      typeof value.attempts === "number" && Number.isFinite(value.attempts)
        ? Math.max(0, Math.floor(value.attempts))
        : 0,
    ...(result ? { result } : {}),
    notes: typeof value.notes === "string" ? value.notes.slice(0, MAX_NOTES) : "",
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
  };
}

function sanitizeDesign(value: unknown): DesignProgress | null {
  if (!isRecord(value)) return null;
  const sections: Record<string, string> = {};
  if (isRecord(value.sections)) {
    for (const [key, sectionValue] of Object.entries(value.sections)) {
      if (typeof sectionValue === "string") {
        sections[key] = sectionValue.slice(0, MAX_NOTES);
      }
    }
  }
  return {
    sections,
    checked: sanitizeStrings(value.checked),
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
  };
}

function sanitizeStreak(value: unknown): StreakState {
  if (!isRecord(value)) {
    return { current: 0, longest: 0, lastStudyDate: null, history: [] };
  }
  const current =
    typeof value.current === "number" && Number.isFinite(value.current)
      ? Math.max(0, Math.floor(value.current))
      : 0;
  const longest =
    typeof value.longest === "number" && Number.isFinite(value.longest)
      ? Math.max(current, Math.floor(value.longest))
      : current;
  return {
    current,
    longest,
    lastStudyDate: typeof value.lastStudyDate === "string" ? value.lastStudyDate : null,
    history: sanitizeStrings(value.history).slice(-MAX_HISTORY),
  };
}

function sanitizeState(value: unknown): ProgressState {
  if (!isRecord(value) || value.version !== 1) {
    return createEmptyProgress();
  }

  const topics: Record<string, TopicProgress> = {};
  if (isRecord(value.topics)) {
    for (const [key, topic] of Object.entries(value.topics)) {
      const sanitized = sanitizeTopic(topic);
      if (sanitized) topics[key] = sanitized;
    }
  }

  const questions: Record<string, QuestionProgress> = {};
  if (isRecord(value.questions)) {
    for (const [key, question] of Object.entries(value.questions)) {
      const sanitized = sanitizeQuestion(question);
      if (sanitized) questions[key] = sanitized;
    }
  }

  const designs: Record<string, DesignProgress> = {};
  if (isRecord(value.designs)) {
    for (const [key, design] of Object.entries(value.designs)) {
      const sanitized = sanitizeDesign(design);
      if (sanitized) designs[key] = sanitized;
    }
  }

  return {
    version: 1,
    bookmarks: sanitizeStrings(value.bookmarks),
    topics,
    questions,
    designs,
    streak: sanitizeStreak(value.streak),
  };
}

function loadState(): ProgressState {
  if (!isBrowser()) return createEmptyProgress();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyProgress();
    return sanitizeState(JSON.parse(raw));
  } catch {
    return createEmptyProgress();
  }
}

function initialize(): void {
  if (initialized) return;
  initialized = true;
  state = loadState();
}

function emit(): void {
  for (const listener of listeners) listener();
}

function attachStorageListener(): void {
  if (!isBrowser() || storageListenerAttached) return;
  storageListenerAttached = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    state = loadState();
    emit();
  });
}

function persist(next: ProgressState): void {
  state = next;
  if (isBrowser()) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      console.warn("Interview Stack: progress could not be saved to localStorage.", error);
    }
  }
  emit();
}

function touchStreak(streak: StreakState): void {
  const today = toDateKey();
  if (streak.lastStudyDate === today) return;

  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = toDateKey(yesterdayDate);

  const current = streak.lastStudyDate === yesterday ? streak.current + 1 : 1;
  streak.current = current;
  streak.longest = Math.max(streak.longest, current);
  streak.lastStudyDate = today;
  streak.history = [...streak.history.filter((day) => day !== today), today].slice(-MAX_HISTORY);
}

function update(mutator: (draft: ProgressState) => void): void {
  initialize();
  const draft: ProgressState = {
    version: 1,
    bookmarks: [...state.bookmarks],
    topics: { ...state.topics },
    questions: { ...state.questions },
    designs: { ...state.designs },
    streak: { ...state.streak, history: [...state.streak.history] },
  };
  mutator(draft);
  touchStreak(draft.streak);
  persist(draft);
}

function createTopicProgress(): TopicProgress {
  return {
    status: "new",
    confidence: 0,
    notes: "",
    checkedPrompts: [],
    answers: {},
    updatedAt: now(),
  };
}

function createQuestionProgress(): QuestionProgress {
  return { attempts: 0, notes: "", updatedAt: now() };
}

function createDesignProgress(): DesignProgress {
  return { sections: {}, checked: [], updatedAt: now() };
}

export function subscribe(listener: () => void): () => void {
  initialize();
  attachStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): ProgressState {
  initialize();
  return state;
}

export function getServerSnapshot(): ProgressState {
  return EMPTY_PROGRESS;
}

export function isStorageAvailable(): boolean {
  if (!isBrowser()) return false;
  try {
    const key = `${STORAGE_KEY}.test`;
    window.localStorage.setItem(key, "1");
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function setTopicStatus(slug: string, status: TopicStatus): void {
  update((draft) => {
    const current = draft.topics[slug] ?? createTopicProgress();
    draft.topics[slug] = { ...current, status, updatedAt: now() };
  });
}

export function setConfidence(slug: string, confidence: number): void {
  update((draft) => {
    const current = draft.topics[slug] ?? createTopicProgress();
    draft.topics[slug] = {
      ...current,
      confidence: Math.round(clamp(confidence, 0, 5)),
      updatedAt: now(),
    };
  });
}

export function setTopicNotes(slug: string, notes: string): void {
  update((draft) => {
    const current = draft.topics[slug] ?? createTopicProgress();
    draft.topics[slug] = {
      ...current,
      notes: notes.slice(0, MAX_NOTES),
      updatedAt: now(),
    };
  });
}

export function togglePrompt(slug: string, promptId: string): void {
  update((draft) => {
    const current = draft.topics[slug] ?? createTopicProgress();
    const checked = current.checkedPrompts.includes(promptId)
      ? current.checkedPrompts.filter((id) => id !== promptId)
      : [...current.checkedPrompts, promptId];
    draft.topics[slug] = { ...current, checkedPrompts: checked, updatedAt: now() };
  });
}

export function setPromptAnswer(slug: string, promptId: string, answer: string): void {
  update((draft) => {
    const current = draft.topics[slug] ?? createTopicProgress();
    const nextAnswer = answer.slice(0, MAX_NOTES);
    const hasAnswer = nextAnswer.trim().length > 0;
    const checkedPrompts =
      hasAnswer && !current.checkedPrompts.includes(promptId)
        ? [...current.checkedPrompts, promptId]
        : current.checkedPrompts;
    draft.topics[slug] = {
      ...current,
      answers: { ...current.answers, [promptId]: nextAnswer },
      checkedPrompts,
      updatedAt: now(),
    };
  });
}

export function toggleBookmark(slug: string): void {
  update((draft) => {
    draft.bookmarks = draft.bookmarks.includes(slug)
      ? draft.bookmarks.filter((bookmark) => bookmark !== slug)
      : [...draft.bookmarks, slug];
  });
}

export function recordQuestionAttempt(id: string, result: QuestionResult): void {
  update((draft) => {
    const current = draft.questions[id] ?? createQuestionProgress();
    draft.questions[id] = {
      ...current,
      attempts: current.attempts + 1,
      result,
      updatedAt: now(),
    };
  });
}

export function setQuestionNotes(id: string, notes: string): void {
  update((draft) => {
    const current = draft.questions[id] ?? createQuestionProgress();
    draft.questions[id] = {
      ...current,
      notes: notes.slice(0, MAX_NOTES),
      updatedAt: now(),
    };
  });
}

export function updateDesignSection(slug: string, sectionId: string, value: string): void {
  update((draft) => {
    const current = draft.designs[slug] ?? createDesignProgress();
    draft.designs[slug] = {
      ...current,
      sections: { ...current.sections, [sectionId]: value.slice(0, MAX_NOTES) },
      updatedAt: now(),
    };
  });
}

export function toggleDesignSection(slug: string, sectionId: string): void {
  update((draft) => {
    const current = draft.designs[slug] ?? createDesignProgress();
    const checked = current.checked.includes(sectionId)
      ? current.checked.filter((id) => id !== sectionId)
      : [...current.checked, sectionId];
    draft.designs[slug] = { ...current, checked, updatedAt: now() };
  });
}

export function resetDesign(slug: string): void {
  update((draft) => {
    draft.designs[slug] = createDesignProgress();
  });
}

export function exportProgress(): string {
  initialize();
  return JSON.stringify(state, null, 2);
}

export function importProgress(raw: string): { ok: boolean; error?: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1) {
      return { ok: false, error: "This file is not an Interview Stack progress export (version 1)." };
    }
    const next = sanitizeState(parsed);
    persist(next);
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not parse that file as JSON." };
  }
}

export function resetProgress(): void {
  persist(createEmptyProgress());
}
