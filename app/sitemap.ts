import type { MetadataRoute } from "next";
import { curriculum, getDesignEntries, getTopics, getTracks } from "@/lib/content";
import { getLessonSummaryList } from "@/lib/content/lessons";
import { getAuthoredQuestions } from "@/lib/content/questions";
import { SITE } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = SITE.url.replace(/\/$/, "");
  const lastModified = new Date(curriculum.generatedAt);

  const staticRoutes = [
    "",
    "/topics",
    "/topics/library",
    "/questions",
    "/questions/library",
    "/system-design",
    "/vibecoding",
    "/vibecoding/ai-prompts",
    "/vibecoding/empty-project-guardrails",
    "/vibecoding/rules",
    "/vibecoding/skills",
    "/vibecoding/ai-questions",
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

  const topicTrackRoutes = getTracks().map((track) => ({
    url: `${base}/topics/track/${track.slug}`,
    lastModified,
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  const questionTrackRoutes = getTracks().map((track) => ({
    url: `${base}/questions/track/${track.slug}`,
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

  const lessonRoutes = getLessonSummaryList()
    .filter((lesson) => !lesson.topicSlug)
    .map((lesson) => ({
      url: `${base}/topics/${lesson.slug}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    }));

  const authoredQuestionRoutes = getAuthoredQuestions().map((question) => ({
    url: `${base}/questions/${question.slug}`,
    lastModified,
    changeFrequency: "monthly" as const,
    priority: 0.5,
  }));

  return [
    ...staticRoutes,
    ...topicTrackRoutes,
    ...questionTrackRoutes,
    ...topicRoutes,
    ...lessonRoutes,
    ...designRoutes,
    ...authoredQuestionRoutes,
  ];
}
