"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SearchInput } from "@/components/ui/search-input";
import { getCommandHint, getCommandRisk } from "@/lib/commands";
import { normalizeSearchText } from "@/lib/content/search";
import type { CommandEntry } from "@/lib/content/types";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";

type GroupKey = "all" | "git" | "linux";

function groupFor(entry: CommandEntry): "git" | "linux" {
  return entry.section.title.toLowerCase().includes("git") ? "git" : "linux";
}

function CommandRow({ entry }: { entry: CommandEntry }) {
  const command = entry.item.command ?? entry.item.label;
  const hint = getCommandHint(command);
  const risk = getCommandRisk(command);

  return (
    <div
      id={entry.item.anchor}
      className="scroll-mt-24 rounded-xl border border-border bg-surface p-3 transition-colors hover:border-border-strong sm:p-4"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-mono text-sm text-accent">$</span>
          <code className="min-w-0 overflow-x-auto whitespace-nowrap font-mono text-sm text-foreground">
            {command}
          </code>
          {risk ? (
            <Badge tone={risk === "danger" ? "danger" : "warning"}>
              {risk === "danger" ? "Destructive" : "Caution"}
            </Badge>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={`/topics/${entry.item.topicSlug}`}
            className="text-[11px] font-medium text-accent hover:underline"
          >
            Study sheet
          </Link>
          <CopyButton value={command} label="Copy" compact />
        </div>
      </div>
      <p className="mt-1.5 text-xs leading-5 text-muted">
        {hint ??
          "What does this command do? Open the study sheet and write your own explanation."}
      </p>
    </div>
  );
}

function CommandGroup({
  title,
  icon,
  entries,
}: {
  title: string;
  icon: string;
  entries: CommandEntry[];
}) {
  return (
    <section>
      <div className="flex items-center gap-2">
        <Icon name={icon} className="size-4 text-muted" />
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <span className="text-xs text-muted">{formatNumber(entries.length)}</span>
      </div>
      <div className="mt-2 space-y-1.5">
        {entries.map((entry) => (
          <CommandRow key={entry.item.id} entry={entry} />
        ))}
      </div>
    </section>
  );
}

export function CommandList({ commands }: { commands: CommandEntry[] }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<GroupKey>("all");
  const deferredQuery = useDeferredValue(query);

  const counts = useMemo(
    () => ({
      all: commands.length,
      git: commands.filter((entry) => groupFor(entry) === "git").length,
      linux: commands.filter((entry) => groupFor(entry) === "linux").length,
    }),
    [commands]
  );

  const filtered = useMemo(() => {
    const terms = normalizeSearchText(deferredQuery).split(" ").filter(Boolean);

    return commands.filter((entry) => {
      if (group !== "all" && groupFor(entry) !== group) return false;
      if (!terms.length) return true;

      const haystack = normalizeSearchText(
        `${entry.item.command ?? ""} ${entry.item.label} ${
          getCommandHint(entry.item.command) ?? ""
        } ${entry.section.title} ${entry.track.title}`
      );
      return terms.every((term) => haystack.includes(term));
    });
  }, [commands, deferredQuery, group]);

  const gitEntries = filtered.filter((entry) => groupFor(entry) === "git");
  const linuxEntries = filtered.filter((entry) => groupFor(entry) === "linux");

  function clearFilters() {
    setQuery("");
    setGroup("all");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={`Search ${formatNumber(commands.length)} commands…`}
          label="Search commands"
          className="xl:max-w-md xl:flex-1"
        />

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1">
          {(
            [
              ["all", "All", counts.all, "List"],
              ["git", "Git", counts.git, "GitBranch"],
              ["linux", "Linux", counts.linux, "Terminal"],
            ] as const
          ).map(([key, label, count, icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setGroup(key)}
              aria-pressed={group === key}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                group === key
                  ? "bg-surface-2 text-foreground"
                  : "text-muted hover:text-foreground"
              )}
            >
              <Icon name={icon} className="size-3.5" />
              {label}
              <span className="font-mono text-[10px] text-muted">{count}</span>
            </button>
          ))}
        </div>

        <span className="text-xs text-muted">{formatNumber(filtered.length)} commands</span>
      </div>

      {filtered.length ? (
        <div className="space-y-6">
          {gitEntries.length ? (
            <CommandGroup title="Git commands" icon="GitBranch" entries={gitEntries} />
          ) : null}
          {linuxEntries.length ? (
            <CommandGroup title="Linux commands" icon="Terminal" entries={linuxEntries} />
          ) : null}
        </div>
      ) : (
        <EmptyState
          icon="Search"
          title="No commands match"
          description="Try a different keyword, or clear the filters to browse all Git and Linux commands."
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
