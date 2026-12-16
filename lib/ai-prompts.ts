import manifestJson from "@/content/generated/ai-prompts/manifest.json";
import type { LessonDiagram } from "@/lib/content/lesson-types";

export type AiPromptTone =
  | "neutral"
  | "accent"
  | "info"
  | "success"
  | "warning"
  | "danger";

export interface AiPromptCategory {
  id: string;
  slug: string;
  label: string;
  version: string | null;
  description: string;
  icon: string;
  tone: AiPromptTone;
  accent: string;
  sourcePath: string;
  tree: string;
}

export interface AiPromptAsset {
  id: string;
  category: string;
  group: string | null;
  title: string;
  description: string;
  fileName: string;
  sourcePath: string;
  size: number;
  content: string;
  body: string;
  html: string;
  diagrams: LessonDiagram[];
}

interface AiPromptManifest {
  categories: AiPromptCategory[];
  assets: AiPromptAsset[];
}

const manifest = manifestJson as unknown as AiPromptManifest;

export const AI_PROMPT_CATEGORIES: AiPromptCategory[] = manifest.categories;
export const AI_PROMPT_ASSETS: AiPromptAsset[] = manifest.assets;

export const AI_PROMPT_COUNTS: Record<string, number> = Object.fromEntries(
  AI_PROMPT_CATEGORIES.map((category) => [
    category.id,
    AI_PROMPT_ASSETS.filter((asset) => asset.category === category.id).length,
  ])
);

export function getAiPromptCategory(id: string): AiPromptCategory | undefined {
  return AI_PROMPT_CATEGORIES.find((category) => category.id === id);
}

export function getAiPromptCategoryBySlug(slug: string): AiPromptCategory | undefined {
  return AI_PROMPT_CATEGORIES.find((category) => category.slug === slug);
}

export function getAiPromptAssets(category?: string): AiPromptAsset[] {
  return category
    ? AI_PROMPT_ASSETS.filter((asset) => asset.category === category)
    : AI_PROMPT_ASSETS;
}
