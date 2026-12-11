import topicGuideManifestJson from "@/content/generated/topic-guides/manifest.json";
import { TOPIC_GUIDE_LOADERS } from "@/content/generated/topic-guides/loaders";
import type {
  TopicGuideDoc,
  TopicGuideManifest,
  TopicGuideManifestEntry,
} from "./topic-guide-types";

const manifest = topicGuideManifestJson as unknown as TopicGuideManifest;
const guideBySlug = new Map(manifest.guides.map((guide) => [guide.slug, guide]));

export function getTopicGuide(slug: string): TopicGuideManifestEntry | undefined {
  return guideBySlug.get(slug);
}

export function getTopicGuides(): TopicGuideManifestEntry[] {
  return manifest.guides;
}

export async function loadTopicGuide(slug: string): Promise<TopicGuideDoc | undefined> {
  const loader = TOPIC_GUIDE_LOADERS[slug];
  return loader ? loader() : undefined;
}
