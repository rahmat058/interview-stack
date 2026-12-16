import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonClasses } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import { GuardrailPatternCards } from "@/components/vibecoding/guardrail-pattern-cards";
import { PlaybookGuidance } from "@/components/vibecoding/playbook-guidance";
import {
  CopySequenceButton,
  VibePlaybook,
} from "@/components/vibecoding/vibecoding-playbook";
import type { AiPromptAsset, AiPromptCategory } from "@/lib/ai-prompts";
import { getGuardrailVersionConfig } from "@/lib/guardrail-versions";
import {
  buildAssetCopyAll,
  buildAssetPreviews,
  buildNumberedSteps,
} from "@/lib/playbook-workspace";
import { PLAYBOOK_STEPS } from "@/lib/vibecoding";
import { cn } from "@/lib/utils/cn";

export function GuardrailVersionPage({
  category,
  assets,
}: {
  category: AiPromptCategory;
  assets: AiPromptAsset[];
}) {
  const config = getGuardrailVersionConfig(category.id);
  if (!config) return null;

  const isPlaybook = category.id === "frontend-backend-project-guardrails";
  const previews = buildAssetPreviews(assets);
  const copyAllValue = buildAssetCopyAll(assets);
  const numberedSteps = buildNumberedSteps(assets, config.phases);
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
              {config.eyebrow}
            </Badge>

            <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {config.title}
            </h1>

            <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
              {config.description}
            </p>

            <div className="mt-4 flex flex-wrap gap-1.5">
              <Badge tone={category.tone} className="text-xs uppercase">
                {config.versionLabel}
              </Badge>
              <Badge tone="accent" className="text-xs">
                {isPlaybook
                  ? `${PLAYBOOK_STEPS.length} copy-ready prompts`
                  : `${assets.length} guardrail files`}
              </Badge>
              <Badge tone="info" className="text-xs">
                {config.phases.length} phases
              </Badge>
              <Badge tone="success" className="text-xs">
                {isPlaybook ? "Frontend + Backend" : "Frontend"}
              </Badge>
              <Badge tone="success" className="text-xs">
                Preview + raw
              </Badge>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              {isPlaybook ? (
                <CopySequenceButton count={PLAYBOOK_STEPS.length} variant="primary" />
              ) : (
                <CopyButton
                  value={copyAllValue}
                  label={copyAllFilesLabel}
                  copiedLabel="Copied all files"
                  variant="primary"
                />
              )}
              <a
                href="#rules"
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                Read the vibe
              </a>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                <Icon name="FolderTree" className="size-3.5 accent-text" />
                {config.treeTitle}
              </p>
              <CopyButton value={category.tree} label="Copy tree" compact />
            </div>
            <pre className="mt-2 max-h-80 overflow-auto rounded-lg border border-border bg-surface-2/60 p-3 font-mono text-[11.5px] leading-5 text-muted-strong">
              {category.tree}
            </pre>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            {config.phasesHeading}
          </h2>
          <Badge tone={category.tone}>{config.versionLabel}</Badge>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {config.phases.map((phase) => (
            <div
              key={phase.key}
              className={cn(phase.accent, "rounded-xl border border-border bg-surface p-3.5")}
            >
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-md border accent-border accent-bg accent-text">
                  <Icon name={phase.icon} className="size-3.5" />
                </span>
                <p className="text-base font-semibold text-foreground">{phase.label}</p>
                <Badge tone={phase.tone} className="ml-auto text-xs">
                  {phase.count}
                </Badge>
              </div>
              <p className="mt-2 text-sm font-medium text-muted-strong">{phase.title}</p>
              <p className="mt-1 text-[13px] leading-5 text-muted">{phase.description}</p>
              <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
                {phase.meta}
              </p>
            </div>
          ))}
        </div>
      </section>

      <GuardrailPatternCards headerAction={{ href: "/vibecoding", label: "All folders" }} />

      <PlaybookGuidance
        workflow={config.workflow}
        rules={config.rules}
        note={config.rulesNote}
        workflowTitle={isPlaybook ? "How to run the playbook" : "How to use the guardrails"}
        rulesTitle="Rules of the vibe"
      />

      <section id="files" className="scroll-mt-20 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                {config.listHeading}
              </h2>
              <Badge tone={category.tone}>{config.versionLabel}</Badge>
            </div>
            <p className="mt-1 max-w-2xl text-base leading-6 text-muted">
              {config.listDescription}
            </p>
          </div>
          {isPlaybook ? (
            <CopySequenceButton count={PLAYBOOK_STEPS.length} />
          ) : (
            <CopyButton
              value={copyAllValue}
              label={copyAllFilesLabel}
              copiedLabel="Copied all files"
            />
          )}
        </div>

        {isPlaybook ? (
          <VibePlaybook previews={previews} />
        ) : (
          <VibePlaybook
            previews={previews}
            steps={numberedSteps}
            phases={config.phases}
            searchPlaceholder={`Search ${assets.length} files…`}
            searchLabel="Search frontend guardrails"
            indexTitle="Index"
            copyAllValue={copyAllValue}
            copyAllLabel={copyAllFilesLabel}
            copyAllNote="Paste the guardrail files into your agent before the first frontend feature so it knows each architecture, folder, design, and review rule."
            copyLabel="Copy file"
            producesLabel="Includes"
            emptyTitle="No files match"
            emptyDescription="Try a different keyword, or clear the filters to browse every frontend guardrail file."
          />
        )}
      </section>
    </div>
  );
}
