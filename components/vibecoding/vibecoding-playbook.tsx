"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SearchInput } from "@/components/ui/search-input";
import { LessonInteractions } from "@/components/topics/lesson-interactions";
import { normalizeSearchText } from "@/lib/content/search";
import {
  PLAYBOOK_PHASES,
  PLAYBOOK_STEPS,
  getPhase,
  getPlaybookPromptSequence,
  type PlaybookPhaseKey,
  type PlaybookStep,
} from "@/lib/vibecoding";
import { cn } from "@/lib/utils/cn";

type PhaseFilter = "all" | PlaybookPhaseKey;
type PromptView = "preview" | "raw";

const NO_DIAGRAMS: never[] = [];

const PHASE_COUNTS = PLAYBOOK_PHASES.map((phase) => ({
  phase,
  count: PLAYBOOK_STEPS.filter((step) => step.phase === phase.key).length,
}));

const ALL_PROMPTS = getPlaybookPromptSequence();

function matchesStep(step: PlaybookStep, terms: string[]): boolean {
  if (!terms.length) return true;

  const haystack = normalizeSearchText(
    [
      step.title,
      step.shortTitle,
      step.fileName,
      step.persona,
      step.summary,
      step.useWhen,
      ...step.inputs,
      ...step.deliverables,
      step.prompt,
    ].join(" ")
  );

  return terms.every((term) => haystack.includes(term));
}

function PlaybookCopyButton({
  value,
  label,
  copiedLabel = "Copied",
  ariaLabel,
  compact = false,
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

export function CopySequenceButton({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  return (
    <PlaybookCopyButton
      value={ALL_PROMPTS}
      label={`Copy all ${count} prompts`}
      copiedLabel="Copied sequence"
      ariaLabel={`Copy all ${count} prompts in sequence`}
      className={className}
    />
  );
}

function StepCard({
  step,
  open,
  onToggle,
  previewHtml,
  mode,
  onModeChange,
}: {
  step: PlaybookStep;
  open: boolean;
  onToggle: () => void;
  previewHtml?: string;
  mode: PromptView;
  onModeChange: (mode: PromptView) => void;
}) {
  const phase = getPhase(step.phase);
  const previewId = `${step.id}-preview`;
  const activeMode: PromptView = previewHtml ? mode : "raw";

  return (
    <article
      id={step.id}
      data-playbook-step={step.id}
      className={cn(
        phase.accent,
        "scroll-mt-24 overflow-hidden rounded-xl border bg-surface transition-colors",
        open ? "border-border-strong" : "border-border"
      )}
    >
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border accent-border accent-bg font-mono text-base font-semibold accent-text">
          {String(step.step).padStart(2, "0")}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold tracking-tight text-foreground">
              {step.title}
            </h3>
            <Badge tone={phase.tone}>{phase.label}</Badge>
            <span className="font-mono text-[11px] text-muted">{step.fileName}</span>
          </div>

          <p className="mt-1 flex items-start gap-1.5 text-[13px] leading-5 text-muted">
            <Icon name={step.icon} className="mt-0.5 size-3.5 shrink-0 accent-text" />
            <span>{step.persona}</span>
          </p>

          <p className="mt-2 text-[15px] leading-7 text-muted-strong">{step.summary}</p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {step.deliverables.slice(0, 3).map((item) => (
              <span
                key={item}
                className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] leading-5 text-muted"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <PlaybookCopyButton
            value={step.prompt}
            label="Copy prompt"
            compact
            ariaLabel={`Copy prompt for step ${step.step}: ${step.title}`}
          />
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={`${step.id}-prompt`}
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
          id={`${step.id}-prompt`}
          className="border-t border-border bg-surface-2/30 p-4"
        >
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_15rem]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-1">
                  <button
                    type="button"
                    onClick={() => onModeChange("preview")}
                    aria-pressed={activeMode === "preview"}
                    disabled={!previewHtml}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                      activeMode === "preview"
                        ? "bg-accent/10 text-foreground"
                        : "text-muted hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    <Icon
                      name="Eye"
                      className={cn("size-3.5", activeMode === "preview" && "text-accent")}
                    />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => onModeChange("raw")}
                    aria-pressed={activeMode === "raw"}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                      activeMode === "raw"
                        ? "bg-accent/10 text-foreground"
                        : "text-muted hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    <Icon
                      name="Code2"
                      className={cn("size-3.5", activeMode === "raw" && "text-accent")}
                    />
                    Raw
                  </button>
                </div>
                <PlaybookCopyButton
                  value={step.prompt}
                  label="Copy"
                  compact
                  ariaLabel={`Copy prompt for step ${step.step}: ${step.title}`}
                />
              </div>

              {activeMode === "preview" && previewHtml ? (
                <>
                  <article
                    id={previewId}
                    className="lesson-article max-h-[28rem] overflow-auto rounded-lg border border-border bg-background/60 p-4"
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                  <LessonInteractions articleId={previewId} diagrams={NO_DIAGRAMS} />
                </>
              ) : (
                <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-background/60 p-4 font-mono text-[13px] leading-6 text-muted-strong">
                  {step.prompt}
                </pre>
              )}
            </div>

            <aside className="space-y-2.5">
              <div className="rounded-lg border border-border bg-surface p-3">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                  Use when
                </p>
                <p className="mt-1 text-[13px] leading-5 text-muted-strong">{step.useWhen}</p>
              </div>

              <div className="rounded-lg border border-border bg-surface p-3">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                  Builds on
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {step.inputs.map((input) => (
                    <Badge key={input} tone="neutral">
                      {input}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-surface p-3">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                  Produces
                </p>
                <ul className="mt-1.5 space-y-1.5">
                  {step.deliverables.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <Icon name="Check" className="mt-1 size-3 shrink-0 accent-text" />
                      <span className="text-[13px] leading-5 text-muted">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function VibePlaybook({ previews }: { previews?: Record<string, string> }) {
  const [query, setQuery] = useState("");
  const [phase, setPhase] = useState<PhaseFilter>("all");
  const [activeStep, setActiveStep] = useState(PLAYBOOK_STEPS[0]?.id ?? "");
  const [modes, setModes] = useState<Record<string, PromptView>>({});
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(PLAYBOOK_STEPS[0] ? [PLAYBOOK_STEPS[0].id] : [])
  );

  const deferredQuery = useDeferredValue(query);

  const filtered = useMemo(() => {
    const terms = normalizeSearchText(deferredQuery).split(" ").filter(Boolean);
    return PLAYBOOK_STEPS.filter(
      (step) => (phase === "all" || step.phase === phase) && matchesStep(step, terms)
    );
  }, [deferredQuery, phase]);

  const filteredKey = filtered.map((step) => step.id).join("|");
  const allOpen = filtered.length > 0 && filtered.every((step) => expanded.has(step.id));
  const visibleActiveStep = filtered.some((step) => step.id === activeStep)
    ? activeStep
    : (filtered[0]?.id ?? "");

  useEffect(() => {
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>("[data-playbook-step]")
    );
    if (!sections.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        const id = visible?.target.getAttribute("data-playbook-step");
        if (id) setActiveStep(id);
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: [0, 0.2, 0.5, 1] }
    );

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [filteredKey]);

  function toggleStep(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setExpanded((current) => {
      if (filtered.length && filtered.every((step) => current.has(step.id))) {
        const next = new Set(current);
        filtered.forEach((step) => next.delete(step.id));
        return next;
      }
      return new Set([...current, ...filtered.map((step) => step.id)]);
    });
  }

  function clearFilters() {
    setQuery("");
    setPhase("all");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[14.5rem_minmax(0,1fr)]">
      <aside className="hidden lg:block">
        <div className="sticky top-24 max-h-[calc(100dvh-7rem)] space-y-3 overflow-y-auto pr-1">
          <div className="rounded-xl border border-border bg-surface p-3">
            <p className="px-1 font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
              Sequence
            </p>
            <nav aria-label="Playbook sequence" className="mt-2 space-y-3">
              {PLAYBOOK_PHASES.map((item) => {
                const steps = filtered.filter((step) => step.phase === item.key);
                if (!steps.length) return null;
                return (
                  <div key={item.key} className={item.accent}>
                    <p className="flex items-center gap-1.5 px-1 font-mono text-[11px] uppercase tracking-[0.14em] accent-text">
                      <span className="size-1.5 rounded-full accent-dot" />
                      {item.label}
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {steps.map((step) => {
                        const active = visibleActiveStep === step.id;
                        return (
                          <li key={step.id}>
                            <a
                              href={`#${step.id}`}
                              aria-current={active ? "location" : undefined}
                              className={cn(
                                "flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                                active
                                  ? "bg-accent/10 text-foreground"
                                  : "text-muted hover:bg-surface-2 hover:text-foreground"
                              )}
                            >
                              <span
                                className={cn(
                                  "font-mono text-[11px]",
                                  active ? "text-accent" : "text-muted"
                                )}
                              >
                                {String(step.step).padStart(2, "0")}
                              </span>
                              <span className="truncate">{step.shortTitle}</span>
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </nav>
          </div>

          <div className="rounded-xl border border-border bg-surface p-3">
            <CopySequenceButton count={PLAYBOOK_STEPS.length} className="w-full" />
            <p className="mt-2 text-xs leading-5 text-muted">
              Paste the sequence into your agent in order. Each document becomes context for the
              next prompt.
            </p>
          </div>
        </div>
      </aside>

      <div className="min-w-0 space-y-4">
        <div className="rounded-xl border border-border bg-surface p-3">
          <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={`Search ${PLAYBOOK_STEPS.length} prompts…`}
              label="Search prompts"
              className="xl:max-w-sm xl:flex-1"
            />

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1">
              <button
                type="button"
                onClick={() => setPhase("all")}
                aria-pressed={phase === "all"}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  phase === "all"
                    ? "bg-accent/10 text-foreground"
                    : "text-muted hover:bg-surface-2 hover:text-foreground"
                )}
              >
                <Icon
                  name="List"
                  className={cn("size-3.5", phase === "all" && "text-accent")}
                />
                All
                <Badge tone="neutral" className="px-1.5 py-0 text-[11px]">
                  {PLAYBOOK_STEPS.length}
                </Badge>
              </button>

              {PHASE_COUNTS.map(({ phase: item, count }) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setPhase(item.key)}
                  aria-pressed={phase === item.key}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                    phase === item.key
                      ? "bg-accent/10 text-foreground"
                      : "text-muted hover:bg-surface-2 hover:text-foreground"
                  )}
                >
                  <Icon
                    name={item.icon}
                    className={cn("size-3.5", phase === item.key && "text-accent")}
                  />
                  {item.label}
                  <Badge tone={item.tone} className="px-1.5 py-0 text-[11px]">
                    {count}
                  </Badge>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 xl:ml-auto">
              <span className="whitespace-nowrap text-[13px] text-muted">
                {filtered.length} of {PLAYBOOK_STEPS.length}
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

        <div className="lg:hidden">
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {filtered.map((step) => (
              <a
                key={step.id}
                href={`#${step.id}`}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  visibleActiveStep === step.id
                    ? "border-accent/30 bg-accent/10 text-foreground"
                    : "border-border bg-surface text-muted"
                )}
              >
                <span
                  className={cn(
                    "font-mono text-[11px]",
                    visibleActiveStep === step.id ? "text-accent" : "text-muted"
                  )}
                >
                  {String(step.step).padStart(2, "0")}
                </span>
                {step.shortTitle}
              </a>
            ))}
          </div>
        </div>

        {filtered.length ? (
          <div className="space-y-3">
            {filtered.map((step) => (
              <StepCard
                key={step.id}
                step={step}
                open={expanded.has(step.id)}
                onToggle={() => toggleStep(step.id)}
                previewHtml={previews?.[step.fileName]}
                mode={modes[step.id] ?? "preview"}
                onModeChange={(mode) =>
                  setModes((current) => ({ ...current, [step.id]: mode }))
                }
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon="Search"
            title="No prompts match"
            description="Try a different keyword, or clear the filters to browse the full documentation sequence."
            action={
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-8 items-center rounded-lg border border-border bg-surface px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-surface-2"
              >
                Clear filters
              </button>
            }
          />
        )}
      </div>
    </div>
  );
}
