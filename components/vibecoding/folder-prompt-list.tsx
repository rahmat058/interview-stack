"use client";

import { Fragment, useDeferredValue, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SearchInput } from "@/components/ui/search-input";
import { LessonInteractions } from "@/components/topics/lesson-interactions";
import { normalizeSearchText } from "@/lib/content/search";
import type { AiPromptAsset, AiPromptCategory } from "@/lib/ai-prompts";
import { cn } from "@/lib/utils/cn";

type RenderMode = "preview" | "raw";

interface AssetGroup {
  key: string | null;
  assets: AiPromptAsset[];
}

function matchesAsset(asset: AiPromptAsset, terms: string[]): boolean {
  if (!terms.length) return true;

  const haystack = normalizeSearchText(
    [asset.title, asset.description, asset.fileName, asset.group ?? "", asset.body].join(
      " "
    )
  );

  return terms.every((term) => haystack.includes(term));
}

function formatGroup(group: string): string {
  if (group === "always") return "Always on";
  if (group === "scoped") return "Scoped";

  return group
    .split("/")
    .map((part) =>
      part
        .split("-")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ")
    )
    .join(" / ");
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function CopyButton({
  value,
  label,
  copiedLabel = "Copied",
  ariaLabel,
  compact = true,
  className,
}: {
  value: string;
  label: string;
  copiedLabel?: string;
  ariaLabel?: string;
  compact?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={ariaLabel ?? label}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-surface-2 text-[13px] font-medium text-muted-strong transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
        compact ? "h-8 px-2.5" : "h-9 px-3.5",
        className
      )}
    >
      <Icon name={copied ? "Check" : "Copy"} className={cn("size-3.5", copied && "text-accent")} />
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}

function AssetCard({
  asset,
  category,
  open,
  mode,
  onToggle,
  onModeChange,
}: {
  asset: AiPromptAsset;
  category: AiPromptCategory;
  open: boolean;
  mode: RenderMode;
  onToggle: () => void;
  onModeChange: (mode: RenderMode) => void;
}) {
  const previewId = `${asset.id}-preview`;

  return (
    <article
      id={asset.id}
      data-ai-prompt={asset.id}
      className={cn(
        category.accent,
        "scroll-mt-24 overflow-hidden rounded-xl border bg-surface transition-colors",
        open ? "border-border-strong" : "border-border"
      )}
    >
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border accent-border accent-bg accent-text">
          <Icon name={category.icon} className="size-4" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold tracking-tight text-foreground">
              {asset.title}
            </h3>
            {asset.group ? <Badge tone="neutral">{formatGroup(asset.group)}</Badge> : null}
            <span className="font-mono text-[11px] text-muted">{asset.fileName}</span>
          </div>

          {asset.description ? (
            <p className="mt-1.5 text-[13px] leading-5 text-muted-strong">
              {asset.description}
            </p>
          ) : null}

          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted">
            <span>{asset.sourcePath}</span>
            <span aria-hidden>·</span>
            <span>{formatSize(asset.size)}</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <CopyButton
            value={asset.content}
            label="Copy"
            ariaLabel={`Copy ${asset.title}`}
          />
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={`${asset.id}-content`}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
              open
                ? "border-accent/30 bg-accent/10 text-foreground"
                : "border-border bg-surface-2 text-muted-strong hover:border-border-strong hover:text-foreground"
            )}
          >
            <Icon
              name="ChevronDown"
              className={cn("size-3.5 transition-transform", open && "rotate-180")}
            />
            {open ? "Hide" : "Open"}
          </button>
        </div>
      </div>

      {open ? (
        <div
          id={`${asset.id}-content`}
          className="border-t border-border bg-surface-2/30 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-1">
              <button
                type="button"
                onClick={() => onModeChange("preview")}
                aria-pressed={mode === "preview"}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  mode === "preview"
                    ? "bg-accent/10 text-foreground"
                    : "text-muted hover:bg-surface-2 hover:text-foreground"
                )}
              >
                <Icon
                  name="Eye"
                  className={cn("size-3.5", mode === "preview" && "text-accent")}
                />
                Preview
              </button>
              <button
                type="button"
                onClick={() => onModeChange("raw")}
                aria-pressed={mode === "raw"}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  mode === "raw"
                    ? "bg-accent/10 text-foreground"
                    : "text-muted hover:bg-surface-2 hover:text-foreground"
                )}
              >
                <Icon name="Code2" className={cn("size-3.5", mode === "raw" && "text-accent")} />
                Raw
              </button>
            </div>

            <CopyButton
              value={asset.content}
              label="Copy full file"
              ariaLabel={`Copy full file for ${asset.title}`}
            />
          </div>

          {mode === "preview" ? (
            <>
              <article
                id={previewId}
                className="lesson-article max-h-[40rem] overflow-auto rounded-lg border border-border bg-background/60 p-4"
                dangerouslySetInnerHTML={{ __html: asset.html }}
              />
              <LessonInteractions articleId={previewId} diagrams={asset.diagrams} />
            </>
          ) : (
            <pre className="max-h-[40rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-background/60 p-4 font-mono text-[13px] leading-6 text-muted-strong">
              {asset.body}
            </pre>
          )}
        </div>
      ) : null}
    </article>
  );
}

export function FolderPromptList({
  category,
  assets,
}: {
  category: AiPromptCategory;
  assets: AiPromptAsset[];
}) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [modes, setModes] = useState<Record<string, RenderMode>>({});

  const deferredQuery = useDeferredValue(query);

  const filtered = useMemo(() => {
    const terms = normalizeSearchText(deferredQuery).split(" ").filter(Boolean);
    return assets.filter((asset) => matchesAsset(asset, terms));
  }, [assets, deferredQuery]);

  const groups = useMemo<AssetGroup[]>(() => {
    const order: (string | null)[] = [];
    const map = new Map<string | null, AiPromptAsset[]>();

    for (const asset of filtered) {
      if (!map.has(asset.group)) {
        map.set(asset.group, []);
        order.push(asset.group);
      }
      map.get(asset.group)!.push(asset);
    }

    return order.map((key) => ({ key, assets: map.get(key)! }));
  }, [filtered]);

  const allOpen =
    filtered.length > 0 && filtered.every((asset) => expanded.has(asset.id));

  function toggleAsset(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setExpanded((current) => {
      if (filtered.length && filtered.every((asset) => current.has(asset.id))) {
        const next = new Set(current);
        filtered.forEach((asset) => next.delete(asset.id));
        return next;
      }
      return new Set([...current, ...filtered.map((asset) => asset.id)]);
    });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={`Search ${assets.length} file${assets.length === 1 ? "" : "s"}…`}
            label={`Search ${category.label}`}
            className="sm:max-w-sm sm:flex-1"
          />
          <div className="flex items-center gap-2 sm:ml-auto">
            <span className="whitespace-nowrap text-[13px] text-muted">
              {filtered.length} of {assets.length}
            </span>
            <button
              type="button"
              onClick={toggleAll}
              disabled={!filtered.length}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 text-[13px] font-medium text-muted-strong transition-colors hover:border-border-strong hover:text-foreground disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            >
              <Icon name={allOpen ? "Minus" : "Plus"} className="size-3.5" />
              {allOpen ? "Collapse all" : "Expand all"}
            </button>
          </div>
        </div>
      </div>

      {groups.length ? (
        <div className="space-y-3">
          {groups.map((group) => (
            <Fragment key={group.key ?? "default"}>
              {group.key ? (
                <p className="flex items-center gap-2 pt-2 font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                  <span className="size-1.5 rounded-full accent-dot" />
                  {formatGroup(group.key)}
                  <span className="text-muted/60">({group.assets.length})</span>
                </p>
              ) : null}
              {group.assets.map((asset) => (
                <AssetCard
                  key={asset.id}
                  asset={asset}
                  category={category}
                  open={expanded.has(asset.id)}
                  mode={modes[asset.id] ?? "preview"}
                  onToggle={() => toggleAsset(asset.id)}
                  onModeChange={(mode) =>
                    setModes((current) => ({ ...current, [asset.id]: mode }))
                  }
                />
              ))}
            </Fragment>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="Search"
          title="No files match"
          description="Try a different keyword, or clear the search to browse every file in this folder."
          action={
            <button
              type="button"
              onClick={() => setQuery("")}
              className="inline-flex h-8 items-center rounded-lg border border-border bg-surface px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-surface-2"
            >
              Clear search
            </button>
          }
        />
      )}
    </div>
  );
}
