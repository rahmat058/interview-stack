"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  getServerSnapshot,
  getSnapshot,
  isStorageAvailable,
  subscribe,
} from "./store";
import type { ProgressState } from "./types";

const noopSubscribe = () => () => {};

let cachedStorageAvailability: boolean | null = null;

function readStorageAvailability(): boolean {
  if (cachedStorageAvailability === null) {
    cachedStorageAvailability = isStorageAvailable();
  }
  return cachedStorageAvailability;
}

export function useProgress(): ProgressState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

export function useStorageAvailable(): boolean | null {
  return useSyncExternalStore(noopSubscribe, readStorageAvailability, () => null);
}

export function useTopicProgress(slug: string) {
  const progress = useProgress();
  return progress.topics[slug];
}

export function useQuestionProgress(id: string) {
  const progress = useProgress();
  return progress.questions[id];
}

export function useDesignProgress(slug: string) {
  const progress = useProgress();
  return progress.designs[slug];
}

export interface TrackProgressSummary {
  total: number;
  studied: number;
  mastered: number;
  percent: number;
}

export function useTrackProgress(topicSlugs: string[]): TrackProgressSummary {
  const progress = useProgress();

  return useMemo(() => {
    const unique = [...new Set(topicSlugs)];
    let studied = 0;
    let mastered = 0;

    for (const slug of unique) {
      const entry = progress.topics[slug];
      if (!entry) continue;
      if (
        entry.checkedPrompts.length > 0 ||
        entry.status !== "new" ||
        entry.notes.trim().length > 0 ||
        Object.values(entry.answers).some((answer) => answer.trim().length > 0) ||
        entry.confidence > 0
      ) {
        studied += 1;
      }
      if (entry.status === "mastered") mastered += 1;
    }

    return {
      total: unique.length,
      studied,
      mastered,
      percent: unique.length ? (studied / unique.length) * 100 : 0,
    };
  }, [progress, topicSlugs]);
}

export interface ProgressSummary {
  totalTopics: number;
  studiedTopics: number;
  masteredTopics: number;
  notesTopics: number;
  bookmarks: number;
  questionAttempts: number;
  designsStarted: number;
  averageConfidence: number;
  percent: number;
  streak: ProgressState["streak"];
}

export function useProgressSummary(knownTopicSlugs: string[]): ProgressSummary {
  const progress = useProgress();

  return useMemo(() => {
    const knownSet = new Set(knownTopicSlugs);
    let studiedTopics = 0;
    let masteredTopics = 0;
    let notesTopics = 0;
    let confidenceSum = 0;
    let confidenceCount = 0;

    for (const slug of knownTopicSlugs) {
      const entry = progress.topics[slug];
      if (!entry) continue;
      if (
        entry.checkedPrompts.length > 0 ||
        entry.status !== "new" ||
        entry.notes.trim().length > 0 ||
        Object.values(entry.answers).some((answer) => answer.trim().length > 0) ||
        entry.confidence > 0
      ) {
        studiedTopics += 1;
      }
      if (entry.status === "mastered") masteredTopics += 1;
      if (entry.notes.trim().length > 0) notesTopics += 1;
      if (entry.confidence > 0) {
        confidenceSum += entry.confidence;
        confidenceCount += 1;
      }
    }

    const questionAttempts = Object.values(progress.questions).reduce(
      (total, question) => total + question.attempts,
      0
    );

    const designsStarted = Object.values(progress.designs).filter(
      (design) =>
        design.checked.length > 0 ||
        Object.values(design.sections).some((value) => value.trim().length > 0)
    ).length;

    return {
      totalTopics: knownTopicSlugs.length,
      studiedTopics,
      masteredTopics,
      notesTopics,
      bookmarks: progress.bookmarks.filter((slug) => knownSet.has(slug)).length,
      questionAttempts,
      designsStarted,
      averageConfidence: confidenceCount ? confidenceSum / confidenceCount : 0,
      percent: knownTopicSlugs.length
        ? (studiedTopics / knownTopicSlugs.length) * 100
        : 0,
      streak: progress.streak,
    };
  }, [progress, knownTopicSlugs]);
}

export interface ProgressLookup {
  topics: Record<string, { title: string; href: string }>;
  questions: Record<string, { title: string; href: string }>;
  designs: Record<string, { title: string; href: string }>;
}

export interface RecentActivity {
  kind: "topic" | "question" | "design";
  id: string;
  title: string;
  href: string;
  updatedAt: string;
}

export function useRecentActivity(
  lookup: ProgressLookup,
  limit = 8
): RecentActivity[] {
  const progress = useProgress();

  return useMemo(() => {
    const items: RecentActivity[] = [];

    for (const [slug, entry] of Object.entries(progress.topics)) {
      const meta = lookup.topics[slug];
      if (!meta || !entry.updatedAt) continue;
      items.push({
        kind: "topic",
        id: slug,
        title: meta.title,
        href: meta.href,
        updatedAt: entry.updatedAt,
      });
    }

    for (const [id, entry] of Object.entries(progress.questions)) {
      const meta = lookup.questions[id];
      if (!meta || !entry.updatedAt) continue;
      items.push({
        kind: "question",
        id,
        title: meta.title,
        href: meta.href,
        updatedAt: entry.updatedAt,
      });
    }

    for (const [slug, entry] of Object.entries(progress.designs)) {
      const meta = lookup.designs[slug];
      if (!meta || !entry.updatedAt) continue;
      items.push({
        kind: "design",
        id: slug,
        title: meta.title,
        href: meta.href,
        updatedAt: entry.updatedAt,
      });
    }

    return items
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }, [progress, lookup, limit]);
}
