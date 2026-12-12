"use client";

import { useMemo } from "react";
import Link from "next/link";
import { DataControls } from "@/components/progress/data-controls";
import { ProgressMeter } from "@/components/progress/progress-meter";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { ProgressRing } from "@/components/ui/progress";
import { Stat } from "@/components/ui/stat";
import { accentStyle } from "@/lib/content/derive";
import {
  useHydrated,
  useProgress,
  useProgressSummary,
  useRecentActivity,
  useStorageAvailable,
  type ProgressLookup,
} from "@/lib/progress/hooks";
import { cn } from "@/lib/utils/cn";
import { formatNumber, formatRelativeTime } from "@/lib/utils/format";

export interface ProgressTrack {
  slug: string;
  title: string;
  icon: string;
  accent: string;
  topicSlugs: string[];
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="h-40 animate-pulse rounded-xl border border-border bg-surface-2" />
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="h-24 animate-pulse rounded-xl border border-border bg-surface-2"
          />
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="h-28 animate-pulse rounded-xl border border-border bg-surface-2"
          />
        ))}
      </div>
    </div>
  );
}

export function ProgressDashboard({
  tracks,
  lookup,
}: {
  tracks: ProgressTrack[];
  lookup: ProgressLookup;
}) {
  const hydrated = useHydrated();
  const storageAvailable = useStorageAvailable();
  const progress = useProgress();
  const knownTopicSlugs = useMemo(() => Object.keys(lookup.topics), [lookup]);
  const summary = useProgressSummary(knownTopicSlugs);
  const recent = useRecentActivity(lookup, 8);

  const bookmarks = progress.bookmarks
    .map((slug) => lookup.topics[slug])
    .filter(
      (bookmark): bookmark is { title: string; href: string } => Boolean(bookmark)
    );

  if (!hydrated) return <DashboardSkeleton />;

  return (
    <div className="space-y-6">
      {storageAvailable === false ? (
        <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-xs leading-5 text-warning">
          <span className="font-medium">Local storage is unavailable.</span> Progress updates will
          not survive a reload. Try a normal browser window instead of private mode.
        </div>
      ) : null}

      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <ProgressRing
            value={summary.percent}
            size={78}
            stroke={6}
            label={`${Math.round(summary.percent)}% of topics studied`}
          />
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              Studied topics
            </p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
              {formatNumber(summary.studiedTopics)}{" "}
              <span className="text-sm font-normal text-muted">
                / {formatNumber(summary.totalTopics)}
              </span>
            </p>
            <p className="mt-1 max-w-md text-xs leading-5 text-muted">
              A topic counts as studied when you check a prompt, set a status, rate confidence, or
              write notes. Mastered means you marked it mastered.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:ml-auto sm:grid-cols-3">
            <Stat label="Mastered" value={formatNumber(summary.masteredTopics)} />
            <Stat
              label="Avg confidence"
              value={
                summary.averageConfidence ? summary.averageConfidence.toFixed(1) : "—"
              }
            />
            <Stat
              label="Streak"
              value={`${summary.streak.current}d`}
              hint={`longest ${summary.streak.longest}d`}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Notes"
          value={formatNumber(summary.notesTopics)}
          hint="topics with notes"
        />
        <Stat
          label="Bookmarks"
          value={formatNumber(summary.bookmarks)}
          hint="saved topics"
        />
        <Stat
          label="Question attempts"
          value={formatNumber(summary.questionAttempts)}
          hint="self-rated attempts"
        />
        <Stat
          label="Design canvases"
          value={formatNumber(summary.designsStarted)}
          hint="started canvases"
        />
      </div>

      <section>
        <h2 className="text-sm font-semibold text-foreground">Progress by track</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {tracks.map((track) => {
            const accent = accentStyle(track.accent);
            return (
              <div
                key={track.slug}
                className={cn("rounded-xl border border-border bg-surface p-4", accent.root)}
              >
                <div className="flex items-center gap-2">
                  <Icon name={track.icon} className={cn("size-4", accent.text)} />
                  <Link
                    href={`/topics/track/${track.slug}`}
                    className="text-sm font-medium text-foreground transition-colors hover:text-accent"
                  >
                    {track.title}
                  </Link>
                </div>
                <ProgressMeter
                  topicSlugs={track.topicSlugs}
                  className="mt-3"
                  barClassName="accent-bar"
                />
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">Recent activity</h2>
            <span className="text-[11px] text-muted">last {recent.length}</span>
          </div>
          {recent.length ? (
            <ul className="divide-y divide-border">
              {recent.map((item) => (
                <li key={`${item.kind}:${item.id}`}>
                  <Link
                    href={item.href}
                    className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2"
                  >
                    <Icon
                      name={
                        item.kind === "topic"
                          ? "BookOpen"
                          : item.kind === "question"
                            ? "MessageSquare"
                            : "Network"
                      }
                      className="mt-0.5 size-3.5 shrink-0 text-muted"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-muted">
                        {item.kind} · {formatRelativeTime(item.updatedAt)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="p-4">
              <EmptyState
                icon="Clock"
                title="No activity yet"
                description="Check a study prompt, rate a question, or start a design canvas."
              />
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">Bookmarks</h2>
            <span className="text-[11px] text-muted">{bookmarks.length}</span>
          </div>
          {bookmarks.length ? (
            <ul className="divide-y divide-border">
              {bookmarks.map((bookmark) => (
                <li key={bookmark.href}>
                  <Link
                    href={bookmark.href}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2"
                  >
                    <Icon name="Bookmark" className="size-3.5 shrink-0 fill-current text-accent" />
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                      {bookmark.title}
                    </span>
                    <Icon name="ArrowRight" className="size-3.5 shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="p-4">
              <EmptyState
                icon="Bookmark"
                title="No bookmarks yet"
                description="Open a topic and bookmark it to build a revision list."
              />
            </div>
          )}
        </section>
      </div>

      <DataControls />
    </div>
  );
}
