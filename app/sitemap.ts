import type { MetadataRoute } from "next";
import { curriculum, getDesignEntries, getTopics, getTracks } from "@/lib/content";
import { SITE } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = SITE.url.replace(/\/$/, "");
  const lastModified = new Date(curriculum.generatedAt);

  const staticRoutes = [
    "",
    "/tracks",
    "/topics",
    "/questions",
    "/system-design",
    "/commands",
    "/progress",
    "/roadmap",
    "/search",
  ].map((route) => ({
    url: `${base}${route}`,
    lastModified,
    changeFrequency: "weekly" as const,
    priority: route === "" ? 1 : 0.8,
  }));

  const trackRoutes = getTracks().map((track) => ({
    url: `${base}/tracks/${track.slug}`,
    lastModified,
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  const topicRoutes = getTopics().map((topic) => ({
    url: `${base}/topics/${topic.slug}`,
    lastModified,
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  const designRoutes = getDesignEntries().map((entry) => ({
    url: `${base}/system-design/${entry.slug}`,
    lastModified,
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  return [...staticRoutes, ...trackRoutes, ...topicRoutes, ...designRoutes];
}
