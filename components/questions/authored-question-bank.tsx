"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { normalizeSearchText } from "@/lib/content/search";
import type { AuthoredQuestionManifestEntry } from "@/lib/content/lesson-types";
import { useProgress } from "@/lib/progress/hooks";
import { cn } from "@/lib/utils/cn";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

export function AuthoredQuestionBank({
  questions,
}: {
  questions: AuthoredQuestionManifestEntry[];
}) {
  const progress = useProgress();
  const [query, setQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const deferredQuery = useDeferredValue(query);

  const subjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const question of questions) map.set(question.subject, question.subjectTitle);
    return [...map.entries()].map(([value, label]) => ({ value, label }));
  }, [questions]);

  const filtered = useMemo(() => {
    const terms = normalizeSearchText(deferredQuery).split(" ").filter(Boolean);

    return questions.filter((question) => {
      if (subjectFilter !== "all" && question.subject !== subjectFilter) return false;
      if (difficultyFilter !== "all" && question.difficulty !== difficultyFilter) {
        return false;
      }

      const attempts = progress.questions[question.id]?.attempts ?? 0;
      if (statusFilter === "unseen" && attempts > 0) return false;
      if (statusFilter === "attempted" && attempts === 0) return false;

      if (terms.length) {
        const haystack = normalizeSearchText(
          `${question.title} ${question.tags.join(" ")} ${question.lessonTitle} ${question.subjectTitle}`
        );
        if (!terms.every((term) => haystack.includes(term))) return false;
      }
      return true;
    });
  }, [
    questions,
    deferredQuery,
    subjectFilter,
    difficultyFilter,
    statusFilter,
    progress.questions,
  ]);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        lessonTitle: string;
        lessonUrlSlug: string;
        subjectTitle: string;
        trackTitle: string;
        questions: AuthoredQuestionManifestEntry[];
      }
    >();

    for (const question of filtered) {
      const group = map.get(question.lessonKey) ?? {
        key: question.lessonKey,
        lessonTitle: question.lessonTitle,
        lessonUrlSlug: question.lessonUrlSlug,
        subjectTitle: question.subjectTitle,
        trackTitle: question.trackTitle,
        questions: [],
      };
      group.questions.push(question);
      map.set(question.lessonKey, group);
    }

    return [...map.values()];
  }, [filtered]);

  const hasFilters =
    query.trim().length > 0 ||
    subjectFilter !== "all" ||
    difficultyFilter !== "all" ||
    statusFilter !== "all";

  function clearFilters() {
    setQuery("");
    setSubjectFilter("all");
    setDifficultyFilter("all");
    setStatusFilter("all");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search guided questions, tags, or lessons…"
          label="Search guided questions"
          className="xl:max-w-md xl:flex-1"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={subjectFilter}
            onChange={setSubjectFilter}
            label="Filter by subject"
            options={[{ value: "all", label: "All subjects" }, ...subjects]}
          />
          <Select
            value={difficultyFilter}
            onChange={setDifficultyFilter}
            label="Filter by difficulty"
            options={[
              { value: "all", label: "Any difficulty" },
              { value: "beginner", label: "Beginner" },
              { value: "intermediate", label: "Intermediate" },
              { value: "advanced", label: "Advanced" },
            ]}
          />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            label="Filter by attempt status"
            options={[
              { value: "all", label: "Any status" },
              { value: "unseen", label: "Unseen" },
              { value: "attempted", label: "Attempted" },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {filtered.length} authored {filtered.length === 1 ? "question" : "questions"}
          {filtered.length !== questions.length ? ` of ${questions.length}` : ""}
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

      {groups.length ? (
        <div className="space-y-4">
          {groups.map((group) => (
            <section
              key={group.key}
              className="overflow-hidden rounded-xl border border-border bg-surface"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <div className="min-w-0">
                  <Link
                    href={`/topics/${group.lessonUrlSlug}`}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
                  >
                    {group.lessonTitle}
                    <Icon name="ArrowUpRight" className="size-3.5 text-muted" />
                  </Link>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {group.trackTitle} · {group.subjectTitle}
                  </p>
                </div>
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                  {group.questions.length}{" "}
                  {group.questions.length === 1 ? "question" : "questions"}
                </span>
              </div>

              <ul className="divide-y divide-border">
                {group.questions.map((question) => {
                  const attempts = progress.questions[question.id]?.attempts ?? 0;

                  return (
                    <li key={question.slug}>
                      <Link
                        href={`/questions/${question.slug}`}
                        className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                      >
                        <Icon
                          name="CircleHelp"
                          className="mt-0.5 size-4 shrink-0 text-muted transition-colors group-hover:text-accent"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium leading-6 text-foreground">
                            {question.title}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge
                              tone={DIFFICULTY_TONES[question.difficulty] ?? "neutral"}
                            >
                              {question.difficulty}
                            </Badge>
                            <Badge tone="success">MCQ</Badge>
                            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                              {question.optionCount} choices
                            </span>
                            {question.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted"
                              >
                                {tag}
                              </span>
                            ))}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "mt-0.5 shrink-0 font-mono text-[10px]",
                            attempts > 0 ? "text-accent" : "text-muted"
                          )}
                        >
                          {attempts > 0 ? `${attempts} tried` : "new"}
                        </span>
                        <Icon
                          name="ArrowRight"
                          className="mt-0.5 size-4 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="Search"
          title="No guided questions match"
          description="Try a shorter keyword or clear the filters."
          action={
            <Button type="button" variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      )}
    </div>
  );
}
