import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  AI_PROMPT_ASSETS,
  AI_PROMPT_CATEGORIES,
  getAiPromptAssets,
} from "@/lib/ai-prompts";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = {
  title: "AI prompt workspace",
  description:
    "Browse vibe-coding prompt folders: empty-project requirement guardrails, always-on and scoped agent rules, reusable skills, and codebase question kits, with Markdown preview and copy.",
  alternates: { canonical: "/vibecoding" },
};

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

const FOLDERS = AI_PROMPT_CATEGORIES.map((category) => {
  const assets = getAiPromptAssets(category.id);
  const groups = [...new Set(assets.map((asset) => asset.group).filter(Boolean))] as string[];
  return { category, count: assets.length, groups };
});

export default function VibeCodingPage() {
  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-2xl border border-border bg-surface">
        <div aria-hidden className="hero-glow absolute inset-0" />
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-center">
          <div>
            <Badge tone="accent" className="text-xs">
              <Icon name="Sparkles" className="size-3" />
              Vibe coding workspace
            </Badge>

            <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              AI prompts, organized by folder
            </h1>

            <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
              Pick a folder to see every Markdown file inside it. Open a file to get a rendered
              preview or the raw copy-ready text. The full 15-step documentation playbook lives
              alongside these folders.
            </p>

            <div className="mt-4 flex flex-wrap gap-1.5">
              <Badge tone="accent" className="text-xs">
                {AI_PROMPT_CATEGORIES.length} folders
              </Badge>
              <Badge tone="info" className="text-xs">
                {AI_PROMPT_ASSETS.length} files
              </Badge>
              <Badge tone="success" className="text-xs">
                Preview + raw
              </Badge>
              <Badge tone="warning" className="text-xs">
                Copy-ready
              </Badge>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <a href="#folders" className={buttonClasses({ size: "sm" })}>
                Explore folders
                <Icon name="ArrowRight" className="size-3.5" />
              </a>
              <Link
                href="/vibecoding/ai-prompts"
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                Open the playbook
              </Link>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background/60 p-3">
            <p className="flex items-center gap-1.5 px-1 font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
              <Icon name="FolderTree" className="size-3.5 text-accent" />
              ai-prompts/
            </p>
            <ul className="mt-2 space-y-1">
              {FOLDERS.map(({ category, count }) => (
                <li key={category.id}>
                  <Link
                    href={`/vibecoding/${category.slug}`}
                    className={cn(
                      category.accent,
                      "flex items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-[13px] transition-colors hover:border-border hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
                    )}
                  >
                    <Icon name={category.icon} className="size-3.5 shrink-0 accent-text" />
                    <span className="truncate font-mono text-[12px] text-muted-strong">
                      {category.slug}/
                    </span>
                    <span className="ml-auto font-mono text-[11px] text-muted">{count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="folders" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Prompt folders
            </h2>
            <p className="mt-1 max-w-2xl text-base leading-6 text-muted">
              Each card maps to a directory in <span className="font-mono text-[13px]">ai-prompts/</span>.
              Open one to search, preview, and copy its files.
            </p>
          </div>
          <Badge tone="neutral">{AI_PROMPT_ASSETS.length} files</Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {FOLDERS.map(({ category, count, groups }) => (
            <Link
              key={category.id}
              href={`/vibecoding/${category.slug}`}
              className={cn(
                category.accent,
                "group flex flex-col rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
              )}
            >
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border accent-border accent-bg accent-text">
                  <Icon name={category.icon} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold tracking-tight text-foreground">
                      {category.label}
                    </h3>
                    <Badge tone={category.tone} className="ml-auto">
                      {count}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-muted">
                    ai-prompts/{category.slug}/
                  </p>
                </div>
              </div>

              <p className="mt-2.5 text-[13px] leading-5 text-muted-strong">
                {category.description}
              </p>

              {groups.length ? (
                <div className="mt-3 flex flex-wrap gap-1">
                  {groups.map((group) => (
                    <span
                      key={group}
                      className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] leading-5 text-muted"
                    >
                      {formatGroup(group)}
                    </span>
                  ))}
                </div>
              ) : null}

              <span className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium accent-text">
                Open folder
                <Icon
                  name="ArrowRight"
                  className="size-3.5 transition-transform group-hover:translate-x-0.5"
                />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-accent/30 bg-accent/5 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-accent/30 bg-accent/10 text-accent">
              <Icon name="BookOpen" className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-foreground">
                  Documentation playbook
                </h2>
                <Badge tone="accent" className="text-xs">
                  15 steps
                </Badge>
              </div>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
                The full prompt sequence that turns a rough idea into PRD, design, architecture,
                backend, API, agents, auth, MCP, integrations, tests, and debugging docs.
              </p>
            </div>
          </div>
          <Link
            href="/vibecoding/ai-prompts"
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            Open playbook
            <Icon name="ArrowRight" className="size-3.5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
