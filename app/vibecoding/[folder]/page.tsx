import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FolderPromptList } from "@/components/vibecoding/folder-prompt-list";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonClasses } from "@/components/ui/button";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import { Icon } from "@/components/ui/icon";
import {
  AI_PROMPT_CATEGORIES,
  getAiPromptAssets,
  getAiPromptCategoryBySlug,
} from "@/lib/ai-prompts";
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
    title: `${category.label} prompts`,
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

  return (
    <div className={cn(category.accent, "space-y-6")}>
      <Breadcrumbs
        items={[
          { label: "Vibe coding", href: "/vibecoding" },
          { label: category.label },
        ]}
      />

      <section className="rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border accent-border accent-bg accent-text">
              <Icon name={category.icon} className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
                ai-prompts/{category.slug}/
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {category.label}
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted">
                {category.description}
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={category.tone}>{assets.length} files</Badge>
                {groupCount ? <Badge tone="neutral">{groupCount} groups</Badge> : null}
                <Badge tone="success">Preview + raw</Badge>
              </div>
            </div>
          </div>

          <Link
            href="/vibecoding"
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            <Icon name="ArrowLeft" className="size-3.5" />
            All folders
          </Link>
        </div>
      </section>

      <FolderPromptList category={category} assets={assets} />
    </div>
  );
}
