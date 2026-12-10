"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { SEARCH_TYPE_LABELS, searchEntries } from "@/lib/content/search";
import type { SearchEntry } from "@/lib/content/types";
import { OPEN_SEARCH_EVENT } from "@/lib/search-events";
import { NAV_ITEMS } from "@/lib/site";
import { cn } from "@/lib/utils/cn";

const QUICK_ENTRIES: SearchEntry[] = NAV_ITEMS.map((item) => ({
  id: `quick:${item.href}`,
  type:
    item.href === "/tracks"
      ? "track"
      : item.href === "/topics"
        ? "topic"
        : item.href === "/questions"
          ? "question"
          : item.href === "/system-design"
            ? "design"
            : item.href === "/commands"
              ? "command"
              : "page",
  title: item.label,
  subtitle: item.description,
  href: item.href,
  keywords: `${item.label} ${item.description}`.toLowerCase(),
}));

const TYPE_ICONS: Record<SearchEntry["type"], string> = {
  page: "Compass",
  track: "Layers",
  section: "List",
  lesson: "BookOpen",
  topic: "BookOpen",
  question: "MessageSquare",
  design: "Network",
  command: "Terminal",
};

const TYPE_TONES: Record<
  SearchEntry["type"],
  "neutral" | "accent" | "info" | "success" | "warning" | "danger" | "muted"
> = {
  page: "neutral",
  track: "accent",
  section: "neutral",
  lesson: "accent",
  topic: "info",
  question: "warning",
  design: "accent",
  command: "muted",
};

export function CommandPalette() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadingRef = useRef(false);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [entries, setEntries] = useState<SearchEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deferredQuery = useDeferredValue(query);

  const loadIndex = useCallback(async () => {
    if (entries || loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);

    try {
      const response = await fetch("/search-index.json", { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as SearchEntry[];
      setEntries(data);
      setError(null);
    } catch {
      setError("Search index could not be loaded.");
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }, [entries]);

  useEffect(() => {
    if (entries) return;
    const timer = window.setTimeout(() => {
      void loadIndex();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [entries, loadIndex]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
        void loadIndex();
      }
    };

    const handleOpen = () => {
      setOpen(true);
      void loadIndex();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener(OPEN_SEARCH_EVENT, handleOpen);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(OPEN_SEARCH_EVENT, handleOpen);
    };
  }, [loadIndex]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
      window.requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const results = useMemo(() => {
    if (!deferredQuery.trim()) return QUICK_ENTRIES;
    return searchEntries(entries ?? [], deferredQuery, 30);
  }, [deferredQuery, entries]);

  const safeIndex = results.length ? Math.min(activeIndex, results.length - 1) : 0;
  const showLoading = deferredQuery.trim().length > 0 && !entries && loading;
  const showError = deferredQuery.trim().length > 0 && !entries && !loading && error;

  function handleQueryChange(value: string) {
    setQuery(value);
    setActiveIndex(0);
  }

  function navigate(href: string) {
    dialogRef.current?.close();
    router.push(href);
  }

  function handleClose() {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
  }

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.length) {
        setActiveIndex((index) => (index + 1) % results.length);
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length) {
        setActiveIndex((index) => (index - 1 + results.length) % results.length);
      }
      return;
    }

    if (event.key === "Enter") {
      const result = results[safeIndex];
      if (result) {
        event.preventDefault();
        navigate(result.href);
      }
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={handleClose}
      onMouseDown={(event) => {
        if (event.target === dialogRef.current) dialogRef.current?.close();
      }}
      aria-label="Search Interview Stack"
      className="m-auto w-[min(92vw,44rem)] max-w-none rounded-xl border border-border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm"
    >
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Icon name="Search" className="size-4 shrink-0 text-muted" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => handleQueryChange(event.target.value)}
          onKeyDown={handleInputKeyDown}
          placeholder="Search topics, questions, designs, commands…"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={true}
          aria-controls="command-palette-results"
          aria-activedescendant={
            results.length ? `command-palette-option-${safeIndex}` : undefined
          }
          aria-label="Search Interview Stack"
          className="h-8 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted"
        />
        <span className="hidden sm:inline-flex">
          <span className="kbd">Esc</span>
        </span>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close search"
          className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <Icon name="X" className="size-4" />
        </button>
      </div>

      <div
        id="command-palette-results"
        role="listbox"
        aria-label="Search results"
        className="max-h-[55vh] overflow-y-auto p-2"
      >
        {showLoading ? (
          <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted">
            <Icon name="CircleDashed" className="size-4 animate-spin" />
            Loading search index…
          </div>
        ) : showError ? (
          <div className="px-3 py-6 text-sm text-danger">{error}</div>
        ) : results.length === 0 ? (
          <div className="px-3 py-10 text-center">
            <p className="text-sm font-medium text-foreground">
              No matches for “{deferredQuery}”
            </p>
            <p className="mt-1 text-xs text-muted">
              Try a shorter keyword, or browse the topic library.
            </p>
          </div>
        ) : (
          <>
            {!deferredQuery.trim() ? (
              <p className="px-3 pb-1 pt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                Jump to
              </p>
            ) : null}
            <ul className="space-y-1">
              {results.map((result, index) => (
                <li key={result.id}>
                  <div
                    id={`command-palette-option-${index}`}
                    role="option"
                    aria-selected={index === safeIndex}
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => navigate(result.href)}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors",
                      index === safeIndex ? "bg-accent/10" : "hover:bg-surface-2"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border",
                        index === safeIndex
                          ? "border-accent/30 bg-accent/10 text-accent"
                          : "border-border bg-surface-2 text-muted"
                      )}
                    >
                      <Icon name={TYPE_ICONS[result.type]} className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {result.title}
                        </span>
                        <Badge
                          tone={TYPE_TONES[result.type]}
                          className="hidden sm:inline-flex"
                        >
                          {SEARCH_TYPE_LABELS[result.type]}
                        </Badge>
                      </span>
                      {result.subtitle ? (
                        <span className="mt-0.5 block truncate text-xs text-muted">
                          {result.subtitle}
                        </span>
                      ) : null}
                    </span>
                    {index === safeIndex ? (
                      <Icon name="ArrowRight" className="mt-2 size-3.5 shrink-0 text-muted" />
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="kbd">↑</span>
          <span className="kbd">↓</span>
          <span>navigate</span>
          <span className="kbd">↵</span>
          <span>open</span>
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
          {entries
            ? `${entries.length} entries`
            : loading
              ? "Loading index"
              : "Index unavailable"}
        </span>
      </div>
    </dialog>
  );
}
