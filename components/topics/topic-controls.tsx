"use client";

import { Select } from "@/components/ui/select";
import { Icon } from "@/components/ui/icon";
import { StatusKey, STATUS_LABELS, CONFIDENCE_LABELS } from "@/lib/content/derive";
import type { Topic } from "@/lib/content/types";
import { useHydrated, useProgress, useTopicProgress } from "@/lib/progress/hooks";
import { setConfidence, setTopicStatus, toggleBookmark } from "@/lib/progress/store";
import { cn } from "@/lib/utils/cn";

const STATUS_OPTIONS = (Object.keys(STATUS_LABELS) as StatusKey[]).map((value) => ({
  value,
  label: STATUS_LABELS[value],
}));

const CONFIDENCE_OPTIONS = CONFIDENCE_LABELS.map((label, value) => ({
  value: String(value),
  label,
}));

export function TopicControls({ topic }: { topic: Topic }) {
  const hydrated = useHydrated();
  const progress = useProgress();
  const topicProgress = useTopicProgress(topic.slug);
  const bookmarked = hydrated && progress.bookmarks.includes(topic.slug);
  const status = hydrated ? (topicProgress?.status ?? "new") : "new";
  const confidence = hydrated ? (topicProgress?.confidence ?? 0) : 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => toggleBookmark(topic.slug)}
        aria-pressed={bookmarked}
        className={cn(
          "inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
          bookmarked
            ? "border-accent/30 bg-accent/10 text-accent"
            : "border-border bg-surface text-muted-strong hover:border-border-strong hover:bg-surface-2 hover:text-foreground"
        )}
      >
        <Icon name="Bookmark" className={cn("size-4", bookmarked && "fill-current")} />
        {bookmarked ? "Bookmarked" : "Bookmark"}
      </button>

      <Select
        value={status}
        onChange={(value) => setTopicStatus(topic.slug, value as StatusKey)}
        options={STATUS_OPTIONS}
        label="Topic status"
        className="w-36"
      />

      <Select
        value={String(confidence)}
        onChange={(value) => setConfidence(topic.slug, Number(value))}
        options={CONFIDENCE_OPTIONS}
        label="Confidence"
        className="w-40"
      />
    </div>
  );
}
