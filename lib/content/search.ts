import type { SearchEntry } from "./types";

export interface SearchResult extends SearchEntry {
  score: number;
}

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value: string): string[] {
  return normalizeSearchText(value).split(" ").filter(Boolean);
}

function isSubsequence(needle: string, haystack: string): boolean {
  if (!needle) return true;
  let index = 0;
  for (let i = 0; i < haystack.length && index < needle.length; i += 1) {
    if (haystack[i] === needle[index]) index += 1;
  }
  return index === needle.length;
}

const TYPE_WEIGHT: Record<SearchEntry["type"], number> = {
  page: 18,
  track: 20,
  section: 12,
  lesson: 14,
  topic: 8,
  question: 5,
  design: 5,
  command: 3,
};

export const SEARCH_TYPE_LABELS: Record<SearchEntry["type"], string> = {
  page: "Page",
  track: "Track",
  section: "Section",
  lesson: "Lesson",
  topic: "Topic",
  question: "Question",
  design: "Design",
  command: "Command",
};

export function searchEntries(
  entries: SearchEntry[],
  query: string,
  limit = 40
): SearchResult[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];

  const terms = normalizedQuery.split(" ").filter(Boolean);
  const requiredMatches = Math.max(1, Math.ceil(terms.length * 0.6));
  const results: SearchResult[] = [];

  for (const entry of entries) {
    const title = normalizeSearchText(entry.title);
    const subtitle = normalizeSearchText(entry.subtitle);
    const keywords = normalizeSearchText(entry.keywords);
    const haystack = `${title} ${subtitle} ${keywords}`;
    const titleTokens = new Set(tokenize(entry.title));
    const keywordTokens = new Set(tokenize(`${entry.subtitle} ${entry.keywords}`));

    let score = 0;
    let matchedTerms = 0;

    if (title === normalizedQuery) score += 1000;
    else if (title.startsWith(normalizedQuery)) score += 400;
    else if (title.includes(normalizedQuery)) score += 220;

    if (keywords.includes(normalizedQuery)) score += 80;
    if (subtitle.includes(normalizedQuery)) score += 40;

    for (const term of terms) {
      let matched = false;

      if (titleTokens.has(term)) {
        score += 90;
        matched = true;
      } else if ([...titleTokens].some((token) => token.startsWith(term))) {
        score += 60;
        matched = true;
      }

      if (keywordTokens.has(term)) {
        score += 25;
        matched = true;
      } else if ([...keywordTokens].some((token) => token.startsWith(term))) {
        score += 15;
        matched = true;
      }

      if (haystack.includes(term)) {
        score += 8;
        matched = true;
      } else if (term.length >= 3 && isSubsequence(term, title)) {
        score += 10;
        matched = true;
      } else if (term.length >= 3 && isSubsequence(term, haystack)) {
        score += 4;
        matched = true;
      }

      if (matched) matchedTerms += 1;
    }

    if (matchedTerms < requiredMatches) continue;

    score += TYPE_WEIGHT[entry.type];
    score -= Math.min(title.length / 20, 10);

    if (score > 0) {
      results.push({ ...entry, score });
    }
  }

  return results
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.title.length - b.title.length ||
        a.title.localeCompare(b.title)
    )
    .slice(0, limit);
}
