"use client";

import { Fragment, useMemo, useState } from "react";
import type { MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { KindBadge } from "@/components/ui/kind-badge";
import type { ItemKind } from "@/lib/content/types";
import { useProgress } from "@/lib/progress/hooks";
import type { TopicStatus } from "@/lib/progress/types";
import { cn } from "@/lib/utils/cn";

export interface TocLesson {
  key: string;
  slug: string;
  title: string;
  summary: string;
  difficulty: string;
  readTimeMinutes: number;
  questionCount: number;
  hasDiagrams: boolean;
  subjectId: string;
  subjectTitle: string;
}

export interface TocTopic {
  slug: string;
  title: string;
  kinds: ItemKind[];
  contextTitles: string[];
  hasLesson: boolean;
}

type Tab = "lessons" | "topics";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

const STATUS: Record<TopicStatus, { label: string; tone: BadgeTone }> = {
  new: { label: "Not started", tone: "muted" },
  learning: { label: "Learning", tone: "info" },
  review: { label: "Review", tone: "warning" },
  mastered: { label: "Mastered", tone: "success" },
};

export function TrackToc({
  lessons,
  topics,
}: {
  lessons: TocLesson[];
  topics: TocTopic[];
}) {
  const [tab, setTab] = useState<Tab>("lessons");
  const router = useRouter();
  const progress = useProgress();

  const groups = useMemo(() => {
    const map = new Map<string, { id: string; title: string; lessons: TocLesson[] }>();
    for (const lesson of lessons) {
      let group = map.get(lesson.subjectId);
      if (!group) {
        group = { id: lesson.subjectId, title: lesson.subjectTitle, lessons: [] };
        map.set(lesson.subjectId, group);
      }
      group.lessons.push(lesson);
    }
    return [...map.values()];
  }, [lessons]);

  function statusFor(slug: string) {
    return STATUS[progress.topics[slug]?.status ?? "new"];
  }

  function openRow(event: MouseEvent<HTMLTableRowElement>, href: string) {
    if ((event.target as HTMLElement).closest("a, button")) return;
    router.push(href);
  }

  const tabs: { id: Tab; label: string; icon: string; count: number }[] = [
    { id: "lessons", label: "Guided lessons", icon: "BookOpen", count: lessons.length },
    { id: "topics", label: "Topic library", icon: "FolderTree", count: topics.length },
  ];

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Table of contents</h2>
            <p className="mt-0.5 text-xs leading-5 text-muted">
              Open a row to read the guided lesson or the canonical study sheet.
            </p>
          </div>
          <Badge tone="neutral">
            {tab === "lessons" ? `${lessons.length} lessons` : `${topics.length} topics`}
          </Badge>
        </div>

        <div
          role="tablist"
          aria-label="Track contents"
          className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface-2/40 p-1"
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={cn(
                  "inline-flex h-9 items-center justify-center gap-2 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  active
                    ? "bg-accent/10 text-foreground"
                    : "text-muted hover:bg-surface-2 hover:text-foreground"
                )}
              >
                <Icon name={item.icon} className="size-3.5" />
                {item.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-4",
                    active ? "bg-accent/15 text-accent-strong" : "bg-surface-2 text-muted"
                  )}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="overflow-x-auto">
        {tab === "lessons" ? (
          lessons.length ? (
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead className="bg-surface-2/50 text-[10px] uppercase tracking-[0.14em] text-muted">
                <tr>
                  <th className="w-12 px-4 py-2.5 font-medium">#</th>
                  <th className="px-4 py-2.5 font-medium">Lesson</th>
                  <th className="px-4 py-2.5 font-medium">Level</th>
                  <th className="hidden px-4 py-2.5 font-medium md:table-cell">Time</th>
                  <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Questions</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="w-10 px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {groups.map((group) => (
                  <Fragment key={group.id}>
                    <tr className="bg-surface-2/40">
                      <td
                        colSpan={7}
                        className="px-4 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted"
                      >
                        {group.title}
                        <span className="pl-2 normal-case tracking-normal text-muted">
                          {group.lessons.length}{" "}
                          {group.lessons.length === 1 ? "lesson" : "lessons"}
                        </span>
                      </td>
                    </tr>
                    {group.lessons.map((lesson, index) => {
                      const status = statusFor(lesson.slug);
                      return (
                        <tr
                          key={lesson.key}
                          onClick={(event) => openRow(event, `/topics/${lesson.slug}`)}
                          className="group cursor-pointer transition-colors hover:bg-surface-2"
                        >
                          <td className="px-4 py-3 font-mono text-[11px] text-muted">
                            {String(index + 1).padStart(2, "0")}
                          </td>
                          <td className="px-4 py-3">
                            <Link
                              href={`/topics/${lesson.slug}`}
                              className="font-medium text-foreground transition-colors hover:text-accent"
                            >
                              {lesson.title}
                            </Link>
                            <p className="mt-0.5 line-clamp-1 text-xs leading-5 text-muted">
                              {lesson.summary}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={DIFFICULTY_TONES[lesson.difficulty] ?? "neutral"}>
                              {lesson.difficulty}
                            </Badge>
                          </td>
                          <td className="hidden px-4 py-3 text-xs text-muted md:table-cell">
                            {lesson.readTimeMinutes} min
                          </td>
                          <td className="hidden px-4 py-3 text-xs text-muted lg:table-cell">
                            {lesson.questionCount ? `${lesson.questionCount} Q` : "—"}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={status.tone}>{status.label}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            <Icon
                              name="ArrowUpRight"
                              className="size-3.5 text-muted transition-colors group-hover:text-foreground"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="px-4 py-10 text-center text-sm text-muted">
              No guided lessons for this track yet.{" "}
              <button
                type="button"
                onClick={() => setTab("topics")}
                className="font-medium text-accent hover:underline"
              >
                Open the topic library
              </button>
              .
            </div>
          )
        ) : topics.length ? (
          <table className="w-full min-w-[620px] border-collapse text-left text-sm">
            <thead className="bg-surface-2/50 text-[10px] uppercase tracking-[0.14em] text-muted">
              <tr>
                <th className="w-12 px-4 py-2.5 font-medium">#</th>
                <th className="px-4 py-2.5 font-medium">Topic</th>
                <th className="px-4 py-2.5 font-medium">Kind</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Context</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="w-10 px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {topics.map((topic, index) => {
                const status = statusFor(topic.slug);
                return (
                  <tr
                    key={topic.slug}
                    onClick={(event) => openRow(event, `/topics/${topic.slug}`)}
                    className="group cursor-pointer transition-colors hover:bg-surface-2"
                  >
                    <td className="px-4 py-3 font-mono text-[11px] text-muted">
                      {String(index + 1).padStart(2, "0")}
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/topics/${topic.slug}`}
                          className="font-medium text-foreground transition-colors hover:text-accent"
                        >
                          {topic.title}
                        </Link>
                        <Badge tone={topic.hasLesson ? "success" : "neutral"}>
                          {topic.hasLesson ? "Lesson" : "Study sheet"}
                        </Badge>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <KindBadge kind={topic.kinds[0] ?? "concept"} showIcon={false} />
                    </td>
                    <td className="hidden px-4 py-3 text-xs text-muted md:table-cell">
                      {topic.contextTitles.slice(0, 2).join(" · ") || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Icon
                        name="ArrowUpRight"
                        className="size-3.5 text-muted transition-colors group-hover:text-foreground"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="px-4 py-10 text-center text-sm text-muted">
            No canonical topics for this track.
          </div>
        )}
      </div>
    </section>
  );
}
