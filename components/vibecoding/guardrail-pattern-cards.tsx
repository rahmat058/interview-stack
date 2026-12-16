import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  AI_PROMPT_CATEGORIES,
  getAiPromptAssets,
  type AiPromptCategory,
} from "@/lib/ai-prompts";
import { cn } from "@/lib/utils/cn";

const GUARDRAIL_CATEGORY_IDS = [
  "frontend-project-guardrails",
  "backend-guardrails",
] as const;

interface GuardrailPatternData {
  category: AiPromptCategory;
  count: number;
  docCount: number;
  previews: { fileName: string; title: string }[];
}

const GUARDRAIL_PATTERNS: GuardrailPatternData[] = GUARDRAIL_CATEGORY_IDS.flatMap((id) => {
  const category = AI_PROMPT_CATEGORIES.find((item) => item.id === id);
  if (!category) return [];

  const assets = getAiPromptAssets(category.id);
  const topLevel = assets.filter((asset) => !asset.group);
  const previewAssets = topLevel.length ? topLevel : assets;

  return [
    {
      category,
      count: assets.length,
      docCount: topLevel.length,
      previews: previewAssets.slice(0, 5).map((asset) => ({
        fileName: asset.fileName,
        title: asset.title,
      })),
    },
  ];
});

export function GuardrailPatternCards({
  headerAction,
}: {
  headerAction?: { href: string; label: string };
}) {
  if (!GUARDRAIL_PATTERNS.length) return null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Project startup guardrails
            </h2>
            <Badge tone="accent">{GUARDRAIL_PATTERNS.length} patterns</Badge>
          </div>
          <p className="mt-1 max-w-2xl text-base leading-6 text-muted">
            Frontend and backend rulebooks that keep agents, MCPs, and docs aligned before the
            first feature is written. Open a card to preview every rule file, or switch to raw
            to copy it.
          </p>
        </div>
        {headerAction ? (
          <Link
            href={headerAction.href}
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            {headerAction.label}
            <Icon name="ArrowRight" className="size-3.5" />
          </Link>
        ) : null}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {GUARDRAIL_PATTERNS.map(({ category, count, docCount, previews }) => (
          <Link
            key={category.id}
            href={`/vibecoding/${category.slug}`}
            className={cn(
              category.accent,
              "group flex flex-col rounded-2xl border border-border bg-surface p-5 transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            )}
          >
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border accent-border accent-bg accent-text">
                <Icon name={category.icon} className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-semibold tracking-tight text-foreground">
                    {category.label}
                  </h3>
                  {category.version ? (
                    <Badge tone="neutral" className="uppercase">
                      {category.version}
                    </Badge>
                  ) : null}
                  <Badge tone={category.tone} className="ml-auto">
                    {count} files
                  </Badge>
                </div>
                <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                  {category.sourcePath}
                </p>
              </div>
            </div>

            <p className="mt-3 text-sm leading-6 text-muted-strong">{category.description}</p>

            <div className="mt-4 flex-1 rounded-xl border border-border bg-background/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className=" flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                  <Icon name="FileText" className="size-3.5 accent-text" />
                  Preview files
                </p>
                <span className="font-mono text-[11px] text-muted">{docCount} rule docs</span>
              </div>
              <ul className="mt-2 space-y-1.5">
                {previews.map((item) => (
                  <li key={item.fileName} className="flex items-center gap-2">
                    <Icon name="Check" className="size-3 shrink-0 accent-text" />
                    <span className="truncate text-[13px] text-muted-strong">
                      {item.title}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] text-muted">
                      {item.fileName}
                    </span>
                  </li>
                ))}
              </ul>
              {count > previews.length ? (
                <p className="mt-2 font-mono text-[11px] text-muted">
                  + {count - previews.length} more files in this folder
                </p>
              ) : null}
            </div>

            <span className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium accent-text">
              Preview guardrails
              <Icon
                name="ArrowRight"
                className="size-3.5 transition-transform group-hover:translate-x-0.5"
              />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
