"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { normalizeSearchText } from "@/lib/content/search";
import type { DesignEntry } from "@/lib/content/types";
import { getDesignSections } from "@/lib/design";
import { useProgress } from "@/lib/progress/hooks";
import { formatNumber } from "@/lib/utils/format";

function isStarted(
  entry: DesignEntry,
  designs: ReturnType<typeof useProgress>["designs"]
): boolean {
  const design = designs[entry.slug];
  if (!design) return false;
  return (
    design.checked.length > 0 ||
    Object.values(design.sections).some((value) => value.trim().length > 0)
  );
}

function DesignCard({
  entry,
  started,
  hasLesson,
}: {
  entry: DesignEntry;
  started: boolean;
  hasLesson: boolean;
}) {
  const sections = getDesignSections(entry.item);
  const isScenario = entry.item.kind === "scenario";

  return (
    <Link
      href={`/system-design/${entry.slug}`}
      className="group flex flex-col rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={isScenario ? "danger" : "accent"}>
            {isScenario ? "Scenario" : entry.item.designType?.toUpperCase()}
          </Badge>
          {hasLesson ? <Badge tone="success">Complete solution</Badge> : null}
        </div>
        {started ? <Badge tone="success">Started</Badge> : null}
      </div>

      <h3 className="mt-3 text-sm font-semibold text-foreground transition-colors group-hover:text-accent">
        {entry.item.label}
      </h3>

      {isScenario && entry.item.fix ? (
        <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">{entry.item.fix}</p>
      ) : (
        <p className="mt-1 text-xs text-muted">
          {entry.track.title} · {entry.section.title}
        </p>
      )}

      <div className="mt-auto flex items-center gap-1 pt-3 text-[11px] text-muted">
        <Icon name={hasLesson ? "BookOpen" : "NotebookPen"} className="size-3" />
        {hasLesson ? "Complete reference solution" : `${sections.length} canvas sections`}
        <Icon
          name="ArrowRight"
          className="ml-auto size-3 opacity-0 transition-opacity group-hover:opacity-100"
        />
      </div>
    </Link>
  );
}

export function DesignCatalog({
  designs,
  scenarios,
  lessonSlugs,
}: {
  designs: DesignEntry[];
  scenarios: DesignEntry[];
  lessonSlugs: Record<string, string>;
}) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const deferredQuery = useDeferredValue(query);
  const progress = useProgress();

  const groups = useMemo(
    () => [
      {
        key: "lld",
        label: "Low-level design",
        description: "Complete low-level solutions: classes, concurrency, framework code, and data models.",
        entries: designs.filter((entry) => entry.item.designType === "lld"),
      },
      {
        key: "hld",
        label: "High-level design",
        description:
          "Complete high-level solutions: requirements, architecture, scaling, bottlenecks, and trade-offs.",
        entries: designs.filter((entry) => entry.item.designType === "hld"),
      },
      {
        key: "scenario",
        label: "Production scenarios",
        description: "Complete production-scenario solutions: symptom, diagnosis, root cause, fix, and prevention.",
        entries: scenarios,
      },
    ],
    [designs, scenarios]
  );

  const filteredGroups = useMemo(() => {
    const terms = normalizeSearchText(deferredQuery).split(" ").filter(Boolean);

    return groups
      .filter((group) => typeFilter === "all" || typeFilter === group.key)
      .map((group) => ({
        ...group,
        entries: group.entries.filter((entry) => {
          if (!terms.length) return true;
          const haystack = normalizeSearchText(
            `${entry.item.label} ${entry.item.fix ?? ""} ${entry.track.title} ${entry.section.title}`
          );
          return terms.every((term) => haystack.includes(term));
        }),
      }))
      .filter((group) => group.entries.length > 0);
  }, [groups, deferredQuery, typeFilter]);

  const total = filteredGroups.reduce((sum, group) => sum + group.entries.length, 0);
  const hasFilters = query.trim().length > 0 || typeFilter !== "all";

  function clearFilters() {
    setQuery("");
    setTypeFilter("all");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={`Search ${formatNumber(designs.length + scenarios.length)} canvases…`}
          label="Search system design canvases"
          className="xl:max-w-md xl:flex-1"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={typeFilter}
            onChange={setTypeFilter}
            label="Filter by design type"
            options={[
              { value: "all", label: "All types" },
              { value: "lld", label: "Low-level design" },
              { value: "hld", label: "High-level design" },
              { value: "scenario", label: "Production scenarios" },
            ]}
          />
          <span className="text-xs text-muted">{formatNumber(total)} canvases</span>
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-xs text-accent transition-colors hover:underline"
            >
              <Icon name="RotateCcw" className="size-3" />
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {filteredGroups.length ? (
        filteredGroups.map((group) => (
          <section key={group.key}>
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-foreground">
                  {group.label}
                </h2>
                <p className="mt-0.5 text-sm text-muted">{group.description}</p>
              </div>
              <span className="shrink-0 text-xs text-muted">
                {formatNumber(group.entries.length)} canvases
              </span>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {group.entries.map((entry) => (
                <DesignCard
                  key={entry.slug}
                  entry={entry}
                  started={isStarted(entry, progress.designs)}
                  hasLesson={Boolean(lessonSlugs[entry.slug])}
                />
              ))}
            </div>
          </section>
        ))
      ) : (
        <EmptyState
          icon="Search"
          title="No canvases match"
          description="Try a different keyword, or clear the filters to browse all system design problems."
          action={
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-8 items-center rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-2"
            >
              Clear filters
            </button>
          }
        />
      )}
    </div>
  );
}
