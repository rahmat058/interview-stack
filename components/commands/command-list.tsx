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

type GroupKey = "git" | "linux" | "docker" | "kubernetes" | "testing";
type FilterKey = "all" | GroupKey;

interface GroupMeta {
  key: GroupKey;
  label: string;
  title: string;
  icon: string;
  accent: string;
}

const GROUPS: GroupMeta[] = [
  {
    key: "git",
    label: "Git",
    title: "Git commands",
    icon: "GitBranch",
    accent: "accent-orange",
  },
  {
    key: "linux",
    label: "Linux",
    title: "Linux commands",
    icon: "Terminal",
    accent: "accent-emerald",
  },
  {
    key: "docker",
    label: "Docker",
    title: "Docker commands",
    icon: "Box",
    accent: "accent-sky",
  },
  {
    key: "kubernetes",
    label: "Kubernetes",
    title: "Kubernetes commands",
    icon: "Hexagon",
    accent: "accent-violet",
  },
  {
    key: "testing",
    label: "Testing",
    title: "Testing & ops commands",
    icon: "Gauge",
    accent: "accent-amber",
  },
];

const FILTERS: { key: FilterKey; label: string; icon: string }[] = [
  { key: "all", label: "All", icon: "List" },
  ...GROUPS.map(({ key, label, icon }) => ({ key, label, icon })),
];

const ROW_GRID =
  "md:grid-cols-[minmax(0,1.35fr)_minmax(0,2fr)_8rem_10.5rem] md:items-center md:gap-4";

function groupFor(entry: CommandEntry): GroupKey {
  const title = entry.section.title.toLowerCase();
  if (title.includes("git")) return "git";
  if (title.includes("docker")) return "docker";
  if (title.includes("kube")) return "kubernetes";
  if (/(k6|pm2|grafana)/.test(title)) return "testing";
  return "linux";
}

function RiskBadge({ risk }: { risk: ReturnType<typeof getCommandRisk> }) {
  if (!risk) {
    return <span className="hidden text-[13px] text-muted/50 md:inline">—</span>;
  }

  return (
    <Badge tone={risk === "danger" ? "danger" : "warning"}>
      <Icon name="TriangleAlert" className="size-3" />
      {risk === "danger" ? "Destructive" : "Caution"}
    </Badge>
  );
}

function CommandRow({ entry }: { entry: CommandEntry }) {
  const command = entry.item.command ?? entry.item.label;
  const hint = getCommandHint(command);
  const risk = getCommandRisk(command);

  return (
    <li
      id={entry.item.anchor}
      className="scroll-mt-24 px-3 py-3 transition-colors hover:bg-surface-2/50 sm:px-4"
    >
      <div className={cn("flex flex-col gap-2 md:grid", ROW_GRID)}>
        <div className="flex min-w-0 items-center gap-2">
          <span className="select-none font-mono text-[15px] text-muted">$</span>
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs font-bold leading-6 text-accent">
            {command}
          </code>
        </div>

        <p className="text-[13px] leading-6 text-muted">
          {hint ??
            "What does this command do? Open the study sheet and write your own explanation."}
        </p>

        <div className={cn("flex items-center gap-2", !risk && "hidden md:flex")}>
          <RiskBadge risk={risk} />
        </div>

        <div className="flex items-center gap-2 md:justify-end">
          <Link
            href={`/topics/${entry.item.topicSlug}`}
            className="text-xs font-medium text-accent hover:underline"
          >
            Study sheet
          </Link>
          <CopyButton value={command} label="Copy" compact />
        </div>
      </div>
    </li>
  );
}

function CommandTable({
  group,
  entries,
}: {
  group: GroupMeta;
  entries: CommandEntry[];
}) {
  return (
    <section
      className={cn(
        group.accent,
        "overflow-hidden rounded-xl border border-border bg-surface"
      )}
    >
      <div className="flex items-center gap-2.5 border-b border-border bg-surface-2/30 px-4 py-3">
        <span className="flex size-7 items-center justify-center rounded-md border accent-border accent-bg accent-text">
          <Icon name={group.icon} className="size-3.5" />
        </span>
        <h2 className="text-[15px] font-semibold text-foreground">{group.title}</h2>
        <span className="font-mono text-xs text-muted">
          {formatNumber(entries.length)}
        </span>
      </div>

      <div
        className={cn(
          "hidden border-b border-border bg-surface-2/50 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted md:grid",
          ROW_GRID
        )}
      >
        <span>Command</span>
        <span>What it does</span>
        <span>Risk</span>
        <span className="text-right">Actions</span>
      </div>

      <ul className="divide-y divide-border">
        {entries.map((entry) => (
          <CommandRow key={entry.item.id} entry={entry} />
        ))}
      </ul>
    </section>
  );
}

export function CommandList({ commands }: { commands: CommandEntry[] }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<FilterKey>("all");
  const deferredQuery = useDeferredValue(query);

  const counts = useMemo(() => {
    const result: Record<FilterKey, number> = {
      all: commands.length,
      git: 0,
      linux: 0,
      docker: 0,
      kubernetes: 0,
      testing: 0,
    };
    for (const entry of commands) result[groupFor(entry)] += 1;
    return result;
  }, [commands]);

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

  const grouped = GROUPS.map((meta) => ({
    meta,
    entries: filtered.filter((entry) => groupFor(entry) === meta.key),
  })).filter(({ entries }) => entries.length > 0);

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
          {FILTERS.map(({ key, label, icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setGroup(key)}
              aria-pressed={group === key}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                group === key
                  ? "bg-accent/10 text-foreground"
                  : "text-muted hover:bg-surface-2 hover:text-foreground"
              )}
            >
              <Icon
                name={icon}
                className={cn("size-3.5", group === key && "text-accent")}
              />
              {label}
              <span className="font-mono text-[10px] text-muted">{counts[key]}</span>
            </button>
          ))}
        </div>

        <span className="text-xs text-muted">{formatNumber(filtered.length)} commands</span>
      </div>

      {filtered.length ? (
        <div className="space-y-5">
          {grouped.map(({ meta, entries }) => (
            <CommandTable key={meta.key} group={meta} entries={entries} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon="Search"
          title="No commands match"
          description="Try a different keyword, or clear the filters to browse Git, Linux, Docker, Kubernetes, and testing commands."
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
