"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import type { LessonManifestTrack } from "@/lib/content/lesson-types";
import { cn } from "@/lib/utils/cn";

const SUBJECT_TONES = [
  "bg-accent/15 text-accent-strong",
  "bg-info/15 text-info",
  "bg-warning/15 text-warning",
];

export function LessonSidebar({
  track,
  currentSlug,
  currentSubjectId,
  idPrefix,
  className,
}: {
  track: LessonManifestTrack;
  currentSlug: string;
  currentSubjectId: string;
  idPrefix: string;
  className?: string;
}) {
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  return (
    <nav aria-label={`${track.title} lessons`} className={cn("text-sm", className)}>
      <p className="px-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
        {track.title}
      </p>
      <p className="mt-1 px-2 text-[11px] leading-5 text-muted">{track.description}</p>

      <div className="mt-4 space-y-1">
        {track.subjects.map((subject, index) => {
          const open = overrides[subject.id] ?? subject.id === currentSubjectId;
          const panelId = `${idPrefix}-lesson-group-${track.id}-${subject.id}`;

          return (
            <div key={subject.id} className="lesson-group" data-open={open}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() =>
                  setOverrides((current) => ({ ...current, [subject.id]: !open }))
                }
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-mono text-xs uppercase tracking-[0.14em] text-muted transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
              >
                <span className="min-w-0 flex-1 truncate">{subject.title}</span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-4 tabular-nums",
                    SUBJECT_TONES[index % SUBJECT_TONES.length]
                  )}
                >
                  {subject.lessons.length}
                </span>
                <Icon
                  name="ChevronDown"
                  className={cn(
                    "size-3 shrink-0 transition-transform duration-200",
                    open && "rotate-180"
                  )}
                />
              </button>

              <div id={panelId} className="lesson-group-body" inert={!open}>
                <div>
                  <ul className="mt-1 space-y-0.5 pb-2">
                    {subject.lessons.map((lesson) => {
                      const active = lesson.slug === currentSlug;

                      return (
                        <li key={lesson.key}>
                          <Link
                            href={`/topics/${lesson.slug}`}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex items-start gap-2 rounded-md px-2 py-1.5 text-[13px] leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                              active
                                ? "bg-accent/10 font-medium text-foreground"
                                : "text-muted hover:bg-surface-2 hover:text-foreground"
                            )}
                          >
                            <span
                              className={cn(
                                "mt-1.5 size-1.5 shrink-0 rounded-full",
                                active ? "bg-accent" : "bg-border-strong"
                              )}
                            />
                            <span className="min-w-0">{lesson.title}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Link
        href="/topics"
        className="mt-4 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
      >
        <Icon name="ArrowLeft" className="size-3" />
        All lessons and topics
      </Link>
    </nav>
  );
}
