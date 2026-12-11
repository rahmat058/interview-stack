"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { KindBadge } from "@/components/ui/kind-badge";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { KIND_ICONS, KIND_LABELS } from "@/lib/content/derive";
import { normalizeSearchText } from "@/lib/content/search";
import type { ItemKind, TopicSummary } from "@/lib/content/types";
import { useHydrated, useProgress } from "@/lib/progress/hooks";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";

const PAGE_SIZE = 120;
const KIND_OPTIONS: ItemKind[] = [
  "concept",
  "question",
  "challenge",
  "design",
  "scenario",
  "command",
];

interface TrackOption {
  slug: string;
  title: string;
  accent: string;
}

export function TopicDirectory({
  topics,
  tracks,
}: {
  topics: TopicSummary[];
  tracks: TrackOption[];
}) {
  const [query, setQuery] = useState("");
  const [trackFilter, setTrackFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [sort, setSort] = useState<"az" | "track">("az");
  const [visible, setVisible] = useState(PAGE_SIZE);

  const { i18n } = useTranslation();
  const hydrated = useHydrated();
  const isBn = hydrated && i18n.resolvedLanguage === "bn";

  const deferredQuery = useDeferredValue(query);
  const progress = useProgress();

  const trackOrder = useMemo(
    () => new Map(tracks.map((track, index) => [track.slug, index])),
    [tracks]
  );

  const filtered = useMemo(() => {
    const terms = normalizeSearchText(deferredQuery).split(" ").filter(Boolean);

    const result = topics.filter((topic) => {
      if (trackFilter !== "all" && !topic.trackSlugs.includes(trackFilter)) return false;
      if (kindFilter !== "all" && !topic.kinds.includes(kindFilter as ItemKind)) return false;
      if (bookmarkedOnly && !progress.bookmarks.includes(topic.slug)) return false;

      if (terms.length) {
        const haystack = normalizeSearchText(
          `${topic.title} ${topic.trackTitles.join(" ")} ${topic.contextTitles.join(" ")}`
        );
        if (!terms.every((term) => haystack.includes(term))) return false;
      }

      return true;
    });

    result.sort((a, b) => {
      if (sort === "az") return a.title.localeCompare(b.title);
      const aOrder = Math.min(
        ...a.trackSlugs.map((slug) => trackOrder.get(slug) ?? 99)
      );
      const bOrder = Math.min(
        ...b.trackSlugs.map((slug) => trackOrder.get(slug) ?? 99)
      );
      return aOrder - bOrder || a.title.localeCompare(b.title);
    });

    return result;
  }, [
    topics,
    deferredQuery,
    trackFilter,
    kindFilter,
    bookmarkedOnly,
    sort,
    progress.bookmarks,
    trackOrder,
  ]);

  const shown = filtered.slice(0, visible);
  const hasFilters =
    query.trim().length > 0 || trackFilter !== "all" || kindFilter !== "all" || bookmarkedOnly;

  function resetVisible() {
    setVisible(PAGE_SIZE);
  }

  function handleQuery(value: string) {
    setQuery(value);
    resetVisible();
  }

  function handleTrack(value: string) {
    setTrackFilter(value);
    resetVisible();
  }

  function handleKind(value: string) {
    setKindFilter(value);
    resetVisible();
  }

  function handleSort(value: "az" | "track") {
    setSort(value);
    resetVisible();
  }

  function toggleBookmarked() {
    setBookmarkedOnly((value) => !value);
    resetVisible();
  }

  function clearFilters() {
    setQuery("");
    setTrackFilter("all");
    setKindFilter("all");
    setBookmarkedOnly(false);
    setSort("az");
    resetVisible();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
        <SearchInput
          value={query}
          onChange={handleQuery}
          placeholder={
            isBn
              ? `${formatNumber(topics.length)}টি topic search করুন…`
              : `Search ${formatNumber(topics.length)} topics…`
          }
          label="Search topics"
          className="xl:max-w-md xl:flex-1"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={trackFilter}
            onChange={handleTrack}
            label="Filter by track"
            options={[
              { value: "all", label: "All tracks" },
              ...tracks.map((track) => ({ value: track.slug, label: track.title })),
            ]}
          />
          <Select
            value={kindFilter}
            onChange={handleKind}
            label="Filter by kind"
            options={[
              { value: "all", label: "All kinds" },
              ...KIND_OPTIONS.map((kind) => ({
                value: kind,
                label: KIND_LABELS[kind],
              })),
            ]}
          />
          <button
            type="button"
            onClick={toggleBookmarked}
            aria-pressed={bookmarkedOnly}
            className={cn(
              "inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
              bookmarkedOnly
                ? "border-accent/30 bg-accent/10 text-accent"
                : "border-border bg-surface text-muted-strong hover:border-border-strong hover:bg-surface-2 hover:text-foreground"
            )}
          >
            <Icon name="Bookmark" className={cn("size-3.5", bookmarkedOnly && "fill-current")} />
            Bookmarked
          </button>

          <div className="flex items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5">
            <button
              type="button"
              onClick={() => handleSort("az")}
              aria-pressed={sort === "az"}
              className={cn(
                "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                sort === "az" ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground"
              )}
            >
              A–Z
            </button>
            <button
              type="button"
              onClick={() => handleSort("track")}
              aria-pressed={sort === "track"}
              className={cn(
                "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                sort === "track"
                  ? "bg-surface-2 text-foreground"
                  : "text-muted hover:text-foreground"
              )}
            >
              By track
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {isBn
            ? `${formatNumber(filtered.length)}টি topic${
                filtered.length !== topics.length
                  ? ` (${formatNumber(topics.length)}টির মধ্যে)`
                  : ""
              }`
            : `${formatNumber(filtered.length)} ${
                filtered.length === 1 ? "topic" : "topics"
              }${
                filtered.length !== topics.length
                  ? ` of ${formatNumber(topics.length)}`
                  : ""
              }`}
        </span>
        {hasFilters ? (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1 text-accent transition-colors hover:underline"
          >
            <Icon name="RotateCcw" className="size-3" />
            Clear filters
          </button>
        ) : null}
      </div>

      {shown.length ? (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <ul className="divide-y divide-border">
              {shown.map((topic) => {
                const bookmarked = progress.bookmarks.includes(topic.slug);
                return (
                  <li key={topic.slug}>
                    <Link
                      href={`/topics/${topic.slug}`}
                      className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                    >
                      <Icon
                        name={KIND_ICONS[topic.kinds[0] ?? "concept"]}
                        className="mt-0.5 size-4 shrink-0 text-muted transition-colors group-hover:text-accent"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="break-words text-sm font-medium text-foreground">
                            {topic.title}
                          </span>
                          {topic.kinds.map((kind) => (
                            <KindBadge key={kind} kind={kind} showIcon={false} />
                          ))}
                          {topic.hasLesson ? <Badge tone="accent">Lesson</Badge> : null}
                          {topic.authored ? <Badge tone="success">Answer</Badge> : null}
                        </span>
                        <span className="mt-1 line-clamp-1 block text-xs text-muted">
                          {topic.trackTitles.join(" · ")}
                          {topic.contextTitles.length
                            ? ` · ${topic.contextTitles.slice(0, 2).join(" · ")}`
                            : ""}
                          {topic.contextTitles.length > 2
                            ? ` +${topic.contextTitles.length - 2}`
                            : ""}
                        </span>
                      </span>
                      {bookmarked ? (
                        <Icon
                          name="Bookmark"
                          className="mt-1 size-3.5 shrink-0 fill-current text-accent"
                        />
                      ) : null}
                      <Icon
                        name="ArrowRight"
                        className="mt-1 size-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          {filtered.length > visible ? (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setVisible((value) => value + PAGE_SIZE)}
              >
                {isBn
                  ? `আরও ${formatNumber(
                      Math.min(PAGE_SIZE, filtered.length - visible)
                    )}টি দেখান`
                  : `Show ${formatNumber(
                      Math.min(PAGE_SIZE, filtered.length - visible)
                    )} more`}
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyState
          icon="Search"
          title="No topics match"
          description="Try a different keyword, or clear the filters to browse the full library."
          action={
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      )}
    </div>
  );
}
