"use client";

import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { KindBadge } from "@/components/ui/kind-badge";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { RESULT_LABELS } from "@/lib/content/derive";
import { normalizeSearchText } from "@/lib/content/search";
import type { QuestionEntry } from "@/lib/content/types";
import type { QuestionProgress, QuestionResult } from "@/lib/progress/types";
import { useProgress } from "@/lib/progress/hooks";
import { recordQuestionAttempt, setQuestionNotes } from "@/lib/progress/store";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";

const PAGE_SIZE = 40;

const subscribeHash = (callback: () => void) => {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
};

const getHash = () => window.location.hash;
const getServerHash = () => "";

const RESULT_BUTTON_LABELS: Record<QuestionResult, string> = {
  nailed: RESULT_LABELS.nailed,
  partial: RESULT_LABELS.partial,
  missed: RESULT_LABELS.missed,
};

const RESULT_ACTIVE_CLASSES: Record<QuestionResult, string> = {
  nailed: "border-success/30 bg-success/10 text-success",
  partial: "border-warning/30 bg-warning/10 text-warning",
  missed: "border-danger/30 bg-danger/10 text-danger",
};

function QuestionCard({
  entry,
  questionProgress,
  highlighted,
}: {
  entry: QuestionEntry;
  questionProgress?: QuestionProgress;
  highlighted: boolean;
}) {
  const { item, track, section } = entry;
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const savedAnswer = questionProgress?.notes ?? "";

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    if (document.activeElement !== element && element.value !== savedAnswer) {
      element.value = savedAnswer;
    }
  }, [savedAnswer]);

  useEffect(() => {
    if (!highlighted) return;
    const element = detailsRef.current;
    if (!element) return;
    element.setAttribute("open", "");
    window.requestAnimationFrame(() => {
      element.scrollIntoView({ block: "start" });
    });
  }, [highlighted]);

  const attempts = questionProgress?.attempts ?? 0;
  const result = questionProgress?.result;

  return (
    <details
      ref={detailsRef}
      id={item.anchor}
      className="group scroll-mt-24 overflow-hidden rounded-xl border border-border bg-surface open:border-border-strong"
    >
      <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
        <Icon
          name="MessageSquare"
          className="mt-0.5 size-4 shrink-0 text-muted group-open:text-accent"
        />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-medium leading-6 text-foreground">
            {item.label}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
            <KindBadge kind={item.kind} showIcon={false} />
            <span>
              {track.title} · {section.title}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {result ? (
            <Badge
              tone={result === "nailed" ? "success" : result === "partial" ? "warning" : "danger"}
            >
              {RESULT_LABELS[result]}
            </Badge>
          ) : null}
          <span className="font-mono text-[10px] text-muted">{attempts} attempts</span>
        </span>
        <Icon
          name="ChevronDown"
          className="mt-1 size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
        />
      </summary>

      <div className="border-t border-border p-4">
        {item.prompt ? (
          <p className="mb-3 rounded-lg border border-border bg-surface-2/40 p-3 text-sm leading-6 text-muted-strong">
            {item.prompt}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`answer-${item.id}`}
            className="text-xs font-medium text-muted-strong"
          >
            Your answer
          </label>
          <span className="text-[11px] text-muted">Saved locally on blur</span>
        </div>
        <textarea
          id={`answer-${item.id}`}
          ref={textareaRef}
          defaultValue={savedAnswer}
          onBlur={(event) => setQuestionNotes(item.id, event.target.value)}
          placeholder="Answer it the way you would in the interview: short answer, internals, trade-offs, production example…"
          className="mt-2 min-h-32 w-full rounded-lg border border-border bg-background/40 p-3 text-sm leading-6 text-foreground outline-none transition-colors placeholder:text-muted focus:border-accent/50 focus-visible:ring-2 focus-visible:ring-ring/70"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(RESULT_BUTTON_LABELS) as QuestionResult[]).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => recordQuestionAttempt(item.id, value)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  result === value
                    ? RESULT_ACTIVE_CLASSES[value]
                    : "border-border bg-surface text-muted-strong hover:bg-surface-2 hover:text-foreground"
                )}
              >
                <Icon
                  name={
                    value === "nailed"
                      ? "CheckCheck"
                      : value === "partial"
                        ? "CircleDot"
                        : "X"
                  }
                  className="size-3.5"
                />
                {RESULT_BUTTON_LABELS[value]}
              </button>
            ))}
          </div>

          <Link
            href={`/topics/${item.topicSlug}`}
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            Open study sheet
            <Icon name="ArrowRight" className="size-3" />
          </Link>
        </div>

        <p className="mt-3 text-[11px] text-muted">
          Reference answer pending ·{" "}
          <span className="font-mono">
            {item.source.file}:{item.source.line}
          </span>
        </p>
      </div>
    </details>
  );
}

export function QuestionBank({
  questions,
  tracks,
}: {
  questions: QuestionEntry[];
  tracks: { slug: string; title: string }[];
}) {
  const [query, setQuery] = useState("");
  const [trackFilter, setTrackFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [visible, setVisible] = useState(PAGE_SIZE);

  const deferredQuery = useDeferredValue(query);
  const progress = useProgress();
  const hash = useSyncExternalStore(subscribeHash, getHash, getServerHash);

  const filtered = useMemo(() => {
    const terms = normalizeSearchText(deferredQuery).split(" ").filter(Boolean);

    return questions.filter(({ item, track, section }) => {
      if (trackFilter !== "all" && track.slug !== trackFilter) return false;
      if (kindFilter !== "all" && item.kind !== kindFilter) return false;

      const questionProgress = progress.questions[item.id];
      if (statusFilter === "unseen" && (questionProgress?.attempts ?? 0) > 0) return false;
      if (statusFilter === "attempted" && (questionProgress?.attempts ?? 0) === 0) return false;
      if (statusFilter === "missed" && questionProgress?.result !== "missed") return false;

      if (terms.length) {
        const haystack = normalizeSearchText(
          `${item.label} ${item.prompt ?? ""} ${track.title} ${section.title}`
        );
        if (!terms.every((term) => haystack.includes(term))) return false;
      }

      return true;
    });
  }, [questions, deferredQuery, trackFilter, kindFilter, statusFilter, progress.questions]);

  const summary = useMemo(() => {
    const entries = Object.values(progress.questions);
    return {
      attempted: entries.filter((entry) => entry.attempts > 0).length,
      nailed: entries.filter((entry) => entry.result === "nailed").length,
      partial: entries.filter((entry) => entry.result === "partial").length,
      missed: entries.filter((entry) => entry.result === "missed").length,
    };
  }, [progress.questions]);

  const hashIndex = hash
    ? questions.findIndex(({ item }) => `#${item.anchor}` === hash)
    : -1;
  const limit = Math.max(visible, hashIndex >= 0 ? hashIndex + 1 : 0);
  const shownWithHash = filtered.slice(0, limit);
  const hasFilters =
    query.trim().length > 0 || trackFilter !== "all" || kindFilter !== "all" || statusFilter !== "all";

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

  function handleStatus(value: string) {
    setStatusFilter(value);
    resetVisible();
  }

  function clearFilters() {
    setQuery("");
    setTrackFilter("all");
    setKindFilter("all");
    setStatusFilter("all");
    resetVisible();
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-lg border border-border bg-surface px-3 py-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Total</p>
          <p className="mt-1 text-lg font-semibold text-foreground">
            {formatNumber(questions.length)}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Attempted</p>
          <p className="mt-1 text-lg font-semibold text-foreground">
            {formatNumber(summary.attempted)}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Got it</p>
          <p className="mt-1 text-lg font-semibold text-success">{formatNumber(summary.nailed)}</p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Shaky</p>
          <p className="mt-1 text-lg font-semibold text-warning">{formatNumber(summary.partial)}</p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Missed</p>
          <p className="mt-1 text-lg font-semibold text-danger">{formatNumber(summary.missed)}</p>
        </div>
      </div>

      <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
        <SearchInput
          value={query}
          onChange={handleQuery}
          placeholder={`Search ${formatNumber(questions.length)} questions…`}
          label="Search questions"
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
            label="Filter by type"
            options={[
              { value: "all", label: "All types" },
              { value: "question", label: "Interview questions" },
              { value: "challenge", label: "Senior challenges" },
            ]}
          />
          <Select
            value={statusFilter}
            onChange={handleStatus}
            label="Filter by attempt status"
            options={[
              { value: "all", label: "Any status" },
              { value: "unseen", label: "Unseen" },
              { value: "attempted", label: "Attempted" },
              { value: "missed", label: "Missed" },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {formatNumber(filtered.length)} {filtered.length === 1 ? "question" : "questions"}
          {filtered.length !== questions.length ? ` of ${formatNumber(questions.length)}` : ""}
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

      {shownWithHash.length ? (
        <>
          <div className="space-y-2">
            {shownWithHash.map((entry) => (
              <QuestionCard
                key={entry.item.id}
                entry={entry}
                questionProgress={progress.questions[entry.item.id]}
                highlighted={hash === `#${entry.item.anchor}`}
              />
            ))}
          </div>
          {filtered.length > limit ? (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setVisible((value) => value + PAGE_SIZE)}
              >
                Show {formatNumber(Math.min(PAGE_SIZE, filtered.length - limit))} more
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyState
          icon="Search"
          title="No questions match"
          description="Try a different keyword, or clear the filters to browse the full bank."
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
