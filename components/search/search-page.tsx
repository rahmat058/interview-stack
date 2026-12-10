"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { SEARCH_TYPE_LABELS, searchEntries } from "@/lib/content/search";
import type { SearchEntry } from "@/lib/content/types";
import { formatNumber } from "@/lib/utils/format";

const TYPE_ICONS: Record<SearchEntry["type"], string> = {
  page: "Compass",
  track: "Layers",
  section: "List",
  lesson: "BookOpen",
  topic: "BookOpen",
  question: "MessageSquare",
  design: "Network",
  command: "Terminal",
};

const TYPE_TONES: Record<
  SearchEntry["type"],
  "neutral" | "accent" | "info" | "success" | "warning" | "danger" | "muted"
> = {
  page: "neutral",
  track: "accent",
  section: "neutral",
  lesson: "accent",
  topic: "info",
  question: "warning",
  design: "accent",
  command: "muted",
};

const SUGGESTIONS = [
  "event loop",
  "CORS",
  "caching",
  "index",
  "JWT",
  "kubernetes",
  "git status",
];

export function SearchPage() {
  const [entries, setEntries] = useState<SearchEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/search-index.json", { cache: "no-cache" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as SearchEntry[];
        if (!cancelled) {
          setEntries(data);
          setError(null);
        }
      } catch {
        if (!cancelled) setError("Search index could not be loaded.");
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const results = useMemo(() => {
    if (!entries || !deferredQuery.trim()) return [];
    const source =
      typeFilter === "all"
        ? entries
        : entries.filter((entry) => entry.type === typeFilter);
    return searchEntries(source, deferredQuery, 60);
  }, [entries, deferredQuery, typeFilter]);

  const hasQuery = deferredQuery.trim().length > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={
            entries
              ? `Search ${formatNumber(entries.length)} entries…`
              : "Search topics, questions, designs, commands…"
          }
          label="Search Interview Stack"
          className="xl:max-w-xl xl:flex-1"
          autoFocus
        />
        <div className="flex items-center gap-2">
          <Select
            value={typeFilter}
            onChange={setTypeFilter}
            label="Filter search results by type"
            options={[
              { value: "all", label: "All types" },
              { value: "track", label: "Tracks" },
              { value: "section", label: "Sections" },
              { value: "lesson", label: "Lessons" },
              { value: "topic", label: "Topics" },
              { value: "question", label: "Questions" },
              { value: "design", label: "Designs" },
              { value: "command", label: "Commands" },
            ]}
          />
          {hasQuery ? (
            <span className="text-xs text-muted">
              {formatNumber(results.length)} results
            </span>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </div>
      ) : !entries ? (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-8 text-sm text-muted">
          <Icon name="CircleDashed" className="size-4 animate-spin" />
          Loading search index…
        </div>
      ) : !hasQuery ? (
        <div className="rounded-xl border border-dashed border-border bg-surface/50 px-6 py-10 text-center">
          <span className="mx-auto flex size-10 items-center justify-center rounded-full border border-border bg-surface-2 text-muted">
            <Icon name="Search" className="size-5" />
          </span>
          <p className="mt-3 text-sm font-medium text-foreground">
            Search {formatNumber(entries.length)} entries
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted">
            Topics, questions, design canvases, commands, tracks, and sections. The same index
            powers the ⌘K palette.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-1.5">
            {SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => setQuery(suggestion)}
                className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-strong transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      ) : results.length ? (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <ul className="divide-y divide-border">
            {results.map((result) => (
              <li key={result.id}>
                <Link
                  href={result.href}
                  className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                >
                  <Icon
                    name={TYPE_ICONS[result.type]}
                    className="mt-0.5 size-4 shrink-0 text-muted transition-colors group-hover:text-accent"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="break-words text-sm font-medium text-foreground">
                        {result.title}
                      </span>
                      <Badge tone={TYPE_TONES[result.type]}>
                        {SEARCH_TYPE_LABELS[result.type]}
                      </Badge>
                    </span>
                    {result.subtitle ? (
                      <span className="mt-0.5 block text-xs text-muted">
                        {result.subtitle}
                      </span>
                    ) : null}
                  </span>
                  <Icon
                    name="ArrowRight"
                    className="mt-1 size-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <EmptyState
          icon="Search"
          title="No matches"
          description="Try a shorter keyword, a different type filter, or browse the topic library."
        />
      )}
    </div>
  );
}
