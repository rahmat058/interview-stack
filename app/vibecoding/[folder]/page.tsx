import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { GuardrailVersionPage } from "@/components/vibecoding/guardrail-version-page";
import { VibePlaybook } from "@/components/vibecoding/vibecoding-playbook";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonClasses } from "@/components/ui/button";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import {
  AI_PROMPT_CATEGORIES,
  getAiPromptAssets,
  getAiPromptCategoryBySlug,
} from "@/lib/ai-prompts";
import {
  BACKEND_GUARDRAIL_PHASES,
  getGuardrailVersionConfig,
} from "@/lib/guardrail-versions";
import {
  buildAssetCopyAll,
  buildAssetPreviews,
  buildGroupedPhases,
  buildGroupedSteps,
  buildNumberedSteps,
} from "@/lib/playbook-workspace";
import { cn } from "@/lib/utils/cn";

export function generateStaticParams() {
  return AI_PROMPT_CATEGORIES.map((category) => ({ folder: category.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ folder: string }>;
}): Promise<Metadata> {
  const { folder } = await params;
  const category = getAiPromptCategoryBySlug(folder);
  if (!category) return { title: "Prompt folder not found" };

  return {
    title: category.version ? category.label : `${category.label} prompts`,
    description: category.description,
    alternates: { canonical: `/vibecoding/${category.slug}` },
  };
}

export default function PromptFolderPage({
  params,
}: {
  params: Promise<{ folder: string }>;
}) {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <PromptFolderContent params={params} />
    </Suspense>
  );
}

async function PromptFolderContent({
  params,
}: {
  params: Promise<{ folder: string }>;
}) {
  const { folder } = await params;
  const category = getAiPromptCategoryBySlug(folder);
  if (!category) notFound();

  const assets = getAiPromptAssets(category.id);
  const groupCount = new Set(assets.map((asset) => asset.group).filter(Boolean)).size;

  if (getGuardrailVersionConfig(category.id)) {
    return <GuardrailVersionPage category={category} assets={assets} />;
  }

  const isBackend = category.id === "backend-guardrails";
  const phases = isBackend ? BACKEND_GUARDRAIL_PHASES : buildGroupedPhases(assets);
  const steps = isBackend
    ? buildNumberedSteps(assets, phases)
    : buildGroupedSteps(assets, phases);
  const previews = buildAssetPreviews(assets);
  const copyAllValue = buildAssetCopyAll(assets);
  const copyAllFilesLabel = `Copy all ${assets.length} files`;

  return (
    <div className={cn(category.accent, "space-y-8")}>
      <Breadcrumbs
        items={[
          { label: "Vibe coding", href: "/vibecoding" },
          { label: category.label },
        ]}
      />

      <section className="relative overflow-hidden rounded-2xl border border-border bg-surface">
        <div aria-hidden className="hero-glow absolute inset-0" />
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-center">
          <div>
            <Badge tone={category.tone} className="text-xs">
              <Icon name={category.icon} className="size-3" />
              {category.sourcePath}
            </Badge>

            <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {category.label}
            </h1>

            <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
              {category.description}
            </p>

            <div className="mt-4 flex flex-wrap gap-1.5">
              <Badge tone={category.tone} className="text-xs">
                {assets.length} files
              </Badge>
              {groupCount ? (
                <Badge tone="info" className="text-xs">
                  {groupCount} groups
                </Badge>
              ) : null}
              <Badge tone="success" className="text-xs">
                Preview + raw
              </Badge>
              <Badge tone="warning" className="text-xs">
                Copy-ready
              </Badge>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <a href="#files" className={buttonClasses({ size: "sm" })}>
                Open files
                <Icon name="ArrowRight" className="size-3.5" />
              </a>
              <Link
                href="/vibecoding"
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                <Icon name="ArrowLeft" className="size-3.5" />
                All folders
              </Link>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                <Icon name="FolderTree" className="size-3.5 accent-text" />
                Folder structure
              </p>
              <CopyButton value={category.tree} label="Copy tree" compact />
            </div>
            <pre className="mt-2 max-h-80 overflow-auto rounded-lg border border-border bg-surface-2/60 p-3 font-mono text-[11.5px] leading-5 text-muted-strong">
              {category.tree}
            </pre>
          </div>
        </div>
      </section>

      <section id="files" className="scroll-mt-20 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                {category.label}
              </h2>
              <Badge tone={category.tone}>{steps.length} files</Badge>
            </div>
            <p className="mt-1 max-w-2xl text-base leading-6 text-muted">
              Search, filter by group, then open a file to preview or copy the raw text.
            </p>
          </div>
          <CopyButton
            value={copyAllValue}
            label={copyAllFilesLabel}
            copiedLabel="Copied all files"
          />
        </div>

        <VibePlaybook
          previews={previews}
          steps={steps}
          phases={phases}
          searchPlaceholder={`Search ${assets.length} files…`}
          searchLabel={`Search ${category.label}`}
          indexTitle="Index"
          copyAllValue={copyAllValue}
          copyAllLabel={copyAllFilesLabel}
          copyAllNote="Paste these files into your agent as project context before starting the matching work."
          copyLabel="Copy file"
          producesLabel="Includes"
          emptyTitle="No files match"
          emptyDescription="Try a different keyword, or clear the filters to browse every file in this folder."
        />
      </section>
    </div>
  );
}
