import type { AiPromptAsset } from "@/lib/ai-prompts";
import type { PlaybookTone } from "@/lib/vibecoding";

export interface PlaybookWorkspacePhase {
  key: string;
  label: string;
  title: string;
  description: string;
  icon: string;
  accent: string;
  tone: PlaybookTone;
}

export interface PlaybookWorkspaceStep {
  id: string;
  step: number;
  fileName: string;
  title: string;
  shortTitle: string;
  persona: string;
  summary: string;
  useWhen: string;
  inputs: string[];
  deliverables: string[];
  prompt: string;
  icon: string;
  phase: string;
}

interface PhaseStyle {
  label: string;
  title: string;
  description: string;
  icon: string;
  tone: PlaybookTone;
  accent: string;
}

export function formatWorkspaceGroup(group: string): string {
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

function extractTags(body: string): string[] {
  const tags: string[] = [];
  for (const line of body.split("\n")) {
    const heading = line.match(/^##\s+(.+)$/);
    if (!heading) continue;
    tags.push(heading[1].trim());
    if (tags.length === 3) break;
  }
  return tags;
}

function numberedPhaseKey(asset: AiPromptAsset): string {
  if (asset.group) return "quality";
  if (asset.fileName.toLowerCase() === "readme.md") return "foundations";

  const match = asset.fileName.match(/^(\d+)[._-]/);
  if (!match) return "quality";

  const number = Number.parseInt(match[1], 10);
  if (number <= 4) return "foundations";
  if (number <= 8) return "contracts";
  if (number <= 12) return "delivery";
  return "quality";
}

export function buildNumberedSteps(
  assets: AiPromptAsset[],
  phases: PlaybookWorkspacePhase[]
): PlaybookWorkspaceStep[] {
  let fallbackStep = 15;

  return assets.map((asset) => {
    const phaseKey = numberedPhaseKey(asset);
    const phase = phases.find((item) => item.key === phaseKey) ?? phases[0];
    const numericPrefix =
      !asset.group && asset.fileName.toLowerCase() !== "readme.md"
        ? asset.fileName.match(/^(\d+)[._-]/)
        : null;

    let stepNumber: number;
    if (!asset.group && asset.fileName.toLowerCase() === "readme.md") {
      stepNumber = 0;
    } else if (numericPrefix) {
      stepNumber = Number.parseInt(numericPrefix[1], 10);
    } else {
      stepNumber = fallbackStep;
      fallbackStep += 1;
    }

    const tags = extractTags(asset.body);

    return {
      id: asset.id,
      step: stepNumber,
      fileName: asset.fileName,
      title: asset.title,
      shortTitle: asset.title,
      persona: phase ? `${phase.label} · ${phase.title}` : "Project guardrail",
      summary: asset.description || "Open this guardrail file to read the full rule.",
      useWhen:
        phase?.description ?? "Read before working on the matching application layer.",
      inputs: [asset.group ? formatWorkspaceGroup(asset.group) : phase?.label ?? "Guardrails"],
      deliverables: tags.length ? tags : [asset.fileName],
      prompt: asset.content,
      icon: phase?.icon ?? "FileText",
      phase: phase?.key ?? "quality",
    };
  });
}

function groupKeyForAsset(asset: AiPromptAsset): string {
  return asset.group ?? "general";
}

function styleForGroupKey(key: string): PhaseStyle {
  if (key === "always") {
    return {
      label: "Always on",
      title: "Always-on rules",
      description: "Rules that apply to every task in the repo.",
      icon: "ListChecks",
      tone: "info",
      accent: "accent-blue",
    };
  }

  if (key === "scoped") {
    return {
      label: "Scoped",
      title: "Scoped rules",
      description: "Rules scoped to a specific area such as frontend, backend, or API.",
      icon: "Layers",
      tone: "warning",
      accent: "accent-amber",
    };
  }

  if (key === "general") {
    return {
      label: "Question kits",
      title: "Codebase question kits",
      description: "Prompt kits for understanding an existing codebase.",
      icon: "CircleHelp",
      tone: "accent",
      accent: "accent-rose",
    };
  }

  if (key === "frontend-feature") {
    return {
      label: "Skill playbook",
      title: "Feature skill playbook",
      description: "The fixed-order skill playbook for building a frontend feature.",
      icon: "Sparkles",
      tone: "warning",
      accent: "accent-amber",
    };
  }

  if (key.endsWith("/references")) {
    return {
      label: "References",
      title: "Skill references",
      description:
        "Copy-ready references for components, pages, services, and review checklists.",
      icon: "BookOpen",
      tone: "info",
      accent: "accent-sky",
    };
  }

  const label = formatWorkspaceGroup(key);
  return {
    label,
    title: `${label} files`,
    description: `Documents grouped under ${key}.`,
    icon: "FolderTree",
    tone: "info",
    accent: "accent-sky",
  };
}

export function buildGroupedPhases(assets: AiPromptAsset[]): PlaybookWorkspacePhase[] {
  const seen = new Set<string>();
  const phases: PlaybookWorkspacePhase[] = [];

  for (const asset of assets) {
    const key = groupKeyForAsset(asset);
    if (seen.has(key)) continue;
    seen.add(key);
    phases.push({ key, ...styleForGroupKey(key) });
  }

  return phases;
}

export function buildGroupedSteps(
  assets: AiPromptAsset[],
  phases: PlaybookWorkspacePhase[]
): PlaybookWorkspaceStep[] {
  return assets.map((asset, index) => {
    const key = groupKeyForAsset(asset);
    const phase = phases.find((item) => item.key === key) ?? phases[0];
    const tags = extractTags(asset.body);

    return {
      id: asset.id,
      step: index + 1,
      fileName: asset.fileName,
      title: asset.title,
      shortTitle: asset.title,
      persona: phase ? `${phase.label} · ${phase.title}` : "Folder document",
      summary: asset.description || "Open this file to read the full instructions.",
      useWhen:
        phase?.description ?? "Read before working on the matching part of the project.",
      inputs: [phase?.label ?? "Files"],
      deliverables: tags.length ? tags : [asset.fileName],
      prompt: asset.content,
      icon: phase?.icon ?? "FileText",
      phase: phase?.key ?? "general",
    };
  });
}

export function buildAssetPreviews(assets: AiPromptAsset[]): Record<string, string> {
  return Object.fromEntries(
    assets.map((asset) => [
      asset.fileName,
      asset.html.replace(/^\s*<h1[^>]*>[\s\S]*?<\/h1>\s*/, ""),
    ])
  );
}

export function buildAssetCopyAll(assets: AiPromptAsset[]): string {
  return assets
    .map((asset) => `# ${asset.sourcePath}\n\n${asset.body}`)
    .join("\n\n---\n\n");
}
