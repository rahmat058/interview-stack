import type { Metadata } from "next";
import Link from "next/link";
import {
  CopySequenceButton,
  VibePlaybook,
} from "@/components/vibecoding/vibecoding-playbook";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonClasses } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import { AI_PROMPT_ASSETS } from "@/lib/ai-prompts";
import { DOCS_TREE, PLAYBOOK_PHASES, PLAYBOOK_STEPS } from "@/lib/vibecoding";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = {
  title: "Vibe coding documentation playbook",
  description:
    "A 15-step, copy-ready prompt sequence that turns a rough product idea into a production-ready build with PRD, design, architecture, backend, API, agents, auth, MCP, integrations, tests, and debugging docs.",
  alternates: { canonical: "/vibecoding/ai-prompts" },
};

const WORKFLOW = [
  {
    label: "Define first",
    description:
      "Start with the PRD prompt and replace [PROJECT IDEA]. Do not let the agent write code before the product contract exists.",
  },
  {
    label: "Feed the output forward",
    description:
      "Save each answer as the named Markdown file in docs/. Every later prompt already references those files as its source of truth.",
  },
  {
    label: "Build against documents",
    description:
      "Use the plan, setup, and feature prompts as the execution layer. The agent implements against explicit requirements, not vibes alone.",
  },
  {
    label: "Harden before shipping",
    description:
      "Run the auth, MCP, integrations, testing, and debugging prompts before launch so security and failure paths are designed, not discovered.",
  },
];

const RULES = [
  "One prompt produces one document. Do not merge phases.",
  "No implementation code until the PRD, design, and architecture are approved.",
  "Keep every generated document in docs/ and commit it with the code.",
  "Review at each phase boundary before feeding the next prompt.",
];

const PLAYBOOK_PREVIEWS: Record<string, string> = Object.fromEntries(
  AI_PROMPT_ASSETS.filter((asset) => asset.category === "guardrails").map((asset) => [
    asset.fileName,
    asset.html.replace(/^\s*<h1[^>]*>[\s\S]*?<\/h1>\s*/, ""),
  ])
);

export default function VibeCodingPage() {
  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Vibe coding", href: "/vibecoding" },
          { label: "Documentation playbook" },
        ]}
      />

      <section className="relative overflow-hidden rounded-2xl border border-border bg-surface">
        <div aria-hidden className="hero-glow absolute inset-0" />
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-center">
          <div>
            <Badge tone="accent" className="text-xs">
              <Icon name="Sparkles" className="size-3" />
              Vibe coding rulebook
            </Badge>

            <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Vibe Coding Documentation Playbook
            </h1>

            <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
              {PLAYBOOK_STEPS.length} copy-ready prompts that turn a rough idea into a
              spec-driven build. Fill the first prompt, then feed each generated document into
              the next one until the agent has a complete path from product to production.
            </p>

            <div className="mt-4 flex flex-wrap gap-1.5">
              <Badge tone="accent" className="text-xs">
                {PLAYBOOK_STEPS.length} prompts
              </Badge>
              <Badge tone="info" className="text-xs">
                {PLAYBOOK_PHASES.length} stages
              </Badge>
              <Badge tone="success" className="text-xs">
                Copy-ready
              </Badge>
              <Badge tone="warning" className="text-xs">
                Agent-first
              </Badge>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <a href="#playbook" className={buttonClasses({ size: "sm" })}>
                Open the sequence
                <Icon name="ArrowRight" className="size-3.5" />
              </a>
              <a
                href="#rules"
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                Read the rules
              </a>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                <Icon name="FolderTree" className="size-3.5 text-accent" />
                Output structure
              </p>
              <CopyButton value={DOCS_TREE} label="Copy tree" compact />
            </div>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-surface-2/60 p-3 font-mono text-[11.5px] leading-5 text-muted-strong">
              {DOCS_TREE}
            </pre>
          </div>
        </div>
      </section>

      <section className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {PLAYBOOK_PHASES.map((phase) => {
          const phaseSteps = PLAYBOOK_STEPS.filter((step) => step.phase === phase.key);
          const count = phaseSteps.length;
          const firstStep = phaseSteps[0]?.step ?? 1;
          const lastStep = phaseSteps[phaseSteps.length - 1]?.step ?? firstStep;
          return (
            <div
              key={phase.key}
              className={cn(
                phase.accent,
                "rounded-xl border border-border bg-surface p-3.5"
              )}
            >
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-md border accent-border accent-bg accent-text">
                  <Icon name={phase.icon} className="size-3.5" />
                </span>
                <p className="text-base font-semibold text-foreground">{phase.label}</p>
                <Badge tone={phase.tone} className="ml-auto text-xs">
                  {count}
                </Badge>
              </div>
              <p className="mt-2 text-sm font-medium text-muted-strong">{phase.title}</p>
              <p className="mt-1 text-[13px] leading-5 text-muted">{phase.description}</p>
              <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
                Step {String(firstStep).padStart(2, "0")} –{" "}
                {String(lastStep).padStart(2, "0")}
              </p>
            </div>
          );
        })}
      </section>

      <section className="rounded-xl border border-accent/30 bg-accent/5 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-accent/30 bg-accent/10 text-accent">
              <Icon name="Sparkles" className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-foreground">
                  Browse the prompt folders
                </h2>
                <Badge tone="accent" className="text-xs">
                  Library
                </Badge>
              </div>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
                Open the folder library for always-on rules, scoped rules, reusable skills, and
                codebase question kits. Every file has a rendered preview and a raw copy.
              </p>
            </div>
          </div>
          <Link
            href="/vibecoding"
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            All folders
            <Icon name="ArrowRight" className="size-3.5" />
          </Link>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="rounded-xl border border-info/30 border-l-[3px] border-l-info bg-info/10 p-4">
          <div className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-md bg-info/15 text-info">
              <Icon name="Info" className="size-3.5" />
            </span>
            <h2 className="text-base font-semibold text-foreground">How to run the playbook</h2>
          </div>
          <ol className="mt-3 space-y-3">
            {WORKFLOW.map((item, index) => (
              <li key={item.label} className="flex gap-2.5">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-info/40 bg-info/10 font-mono text-[11px] text-info">
                  {index + 1}
                </span>
                <span className="text-sm leading-6 text-muted-strong">
                  <span className="font-medium text-foreground">{item.label}.</span>{" "}
                  {item.description}
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div id="rules" className="scroll-mt-24 rounded-xl border border-warning/30 bg-warning/10 p-4">
          <div className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-md bg-warning/15 text-warning">
              <Icon name="TriangleAlert" className="size-3.5" />
            </span>
            <h2 className="text-base font-semibold text-foreground">Rules of the vibe</h2>
          </div>
          <ul className="mt-3 space-y-2.5">
            {RULES.map((rule) => (
              <li key={rule} className="flex items-start gap-2">
                <Icon name="CircleDot" className="mt-1 size-3 shrink-0 text-warning" />
                <span className="text-sm leading-6 text-muted-strong">{rule}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-warning/20 pt-3 text-xs leading-5 text-muted">
            Vibe coding works when the documentation is the guardrail. Skip the documents and
            the agent starts guessing.
          </p>
        </div>
      </section>

      <section id="playbook" className="scroll-mt-20 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              The 15-step sequence
            </h2>
            <p className="mt-1 max-w-2xl text-base leading-6 text-muted">
              Search, filter by stage, then open a prompt to read the full instructions. Copy a
              single prompt or the entire ordered sequence.
            </p>
          </div>
          <CopySequenceButton count={PLAYBOOK_STEPS.length} />
        </div>

        <VibePlaybook previews={PLAYBOOK_PREVIEWS} />
      </section>
    </div>
  );
}
