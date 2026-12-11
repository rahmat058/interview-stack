import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { accentStyle } from "@/lib/content/derive";
import type { LessonManifestTrack } from "@/lib/content/lesson-types";
import { cn } from "@/lib/utils/cn";

const DIFFICULTY_TONES = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
} as const;

export function LessonHub({
  tracks,
  questionCounts,
  showHeader = true,
}: {
  tracks: LessonManifestTrack[];
  questionCounts: Record<string, number>;
  showHeader?: boolean;
}) {
  const lessonCount = tracks.reduce(
    (total, track) =>
      total + track.subjects.reduce((count, subject) => count + subject.lessons.length, 0),
    0
  );

  if (!lessonCount) return null;

  return (
    <section className="space-y-4">
      {showHeader ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              Guided lessons
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
              Authored, topic-wise lessons with runnable code, diagrams, and worked examples
              across every curriculum track.
            </p>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
            {lessonCount} {lessonCount === 1 ? "lesson" : "lessons"}
          </span>
        </div>
      ) : null}

      {tracks.map((track) => {
        const accent = accentStyle(track.accent);
        const firstLesson = track.subjects.flatMap((subject) => subject.lessons)[0];

        return (
          <div
            key={track.id}
            className={cn(
              "overflow-hidden rounded-2xl border border-border bg-surface",
              accent.root
            )}
          >
            <div className="flex flex-wrap items-start gap-3 border-b border-border px-5 py-4">
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-lg border",
                  accent.border,
                  accent.bg,
                  accent.text
                )}
              >
                <Icon name={track.icon} className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-foreground">{track.title}</h3>
                <p className="mt-0.5 text-xs leading-5 text-muted">{track.description}</p>
              </div>
              {firstLesson ? (
                <ButtonLink href={`/topics/${firstLesson.slug}`} size="sm">
                  Start learning
                  <Icon name="ArrowRight" className="size-3.5" />
                </ButtonLink>
              ) : null}
            </div>

            <div className="space-y-5 px-5 py-4">
              {track.subjects.map((subject) => (
                <div key={subject.id}>
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                      {subject.title}
                    </h4>
                    <span className="text-[11px] text-muted">
                      {subject.lessons.length}{" "}
                      {subject.lessons.length === 1 ? "lesson" : "lessons"}
                    </span>
                  </div>

                  <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                    {subject.lessons.map((lesson) => (
                      <li key={lesson.key}>
                        <Link
                          href={`/topics/${lesson.slug}`}
                          className="group flex h-full flex-col gap-2 rounded-xl border border-border bg-background/40 px-3.5 py-3 transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-sm font-medium leading-5 text-foreground">
                              {lesson.title}
                            </span>
                            <Icon
                              name="ArrowUpRight"
                              className="mt-0.5 size-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
                            />
                          </span>
                          <span className="line-clamp-2 text-xs leading-5 text-muted">
                            {lesson.summary}
                          </span>
                          <span className="mt-auto flex flex-wrap items-center gap-1.5">
                            <Badge tone={DIFFICULTY_TONES[lesson.difficulty] ?? "neutral"}>
                              {lesson.difficulty}
                            </Badge>
                            <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                              <Icon name="Clock" className="size-3" />
                              {lesson.readTimeMinutes} min
                            </span>
                            {questionCounts[lesson.key] ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                                <Icon name="CircleHelp" className="size-3" />
                                {questionCounts[lesson.key]} Q
                              </span>
                            ) : null}
                            {lesson.hasDiagrams ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                                <Icon name="Workflow" className="size-3" />
                                diagram
                              </span>
                            ) : null}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
