"use client";

import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { Progress } from "@/components/ui/progress";
import { useHydrated, useProgressSummary } from "@/lib/progress/hooks";
import { formatNumber } from "@/lib/utils/format";

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="bg-surface p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
      <p className="mt-1 text-xs leading-5 text-muted">{hint}</p>
    </div>
  );
}

export function ProgressSnapshot({ topicSlugs }: { topicSlugs: string[] }) {
  const hydrated = useHydrated();
  const summary = useProgressSummary(topicSlugs);
  const started = hydrated && (summary.studiedTopics > 0 || summary.questionAttempts > 0);

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Your progress</h2>
          <p className="mt-0.5 text-xs leading-5 text-muted">
            Stored in this browser — bookmarks, notes, confidence, and attempts.
          </p>
        </div>
        <Link
          href="/progress"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          Open progress
          <Icon name="ArrowRight" className="size-3" />
        </Link>
      </div>

      <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="Topics studied"
          value={hydrated ? `${formatNumber(summary.studiedTopics)}/${formatNumber(summary.totalTopics)}` : "—"}
          hint={hydrated ? `${Math.round(summary.percent)}% of the topic library` : "Loading local progress"}
        />
        <Metric
          label="Mastered"
          value={hydrated ? formatNumber(summary.masteredTopics) : "—"}
          hint="Marked mastered"
        />
        <Metric
          label="Question attempts"
          value={hydrated ? formatNumber(summary.questionAttempts) : "—"}
          hint="Across every MCQ"
        />
        <Metric
          label="Study streak"
          value={hydrated ? `${formatNumber(summary.streak.current)} d` : "—"}
          hint={hydrated ? `Longest ${formatNumber(summary.streak.longest)} days` : "Starts with one topic"}
        />
      </div>

      <div className="space-y-2 border-t border-border px-4 py-3">
        <Progress
          value={hydrated ? summary.percent : 0}
          label={`${summary.studiedTopics} of ${summary.totalTopics} topics studied`}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs leading-5 text-muted">
          <span>
            {started ? (
              <>
                <span className="font-medium text-muted-strong">
                  {formatNumber(summary.bookmarks)} bookmarks
                </span>{" "}
                and {formatNumber(summary.notesTopics)} topics with notes.
              </>
            ) : (
              <>
                <span className="font-medium text-muted-strong">Nothing started yet.</span> Pick a
                track, open its table of contents, and read one lesson.
              </>
            )}
          </span>
          <Link
            href={started ? "/progress" : "/topics"}
            className="font-medium text-accent hover:underline"
          >
            {started ? "Review weak topics" : "Pick a track"}
          </Link>
        </div>
      </div>
    </section>
  );
}
