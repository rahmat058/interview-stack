import type { Metadata } from "next";
import { DesignCatalog } from "@/components/system-design/design-catalog";
import { PageHeader } from "@/components/ui/page-header";
import { getDesigns, getScenarios, getStats } from "@/lib/content";
import { getLessonByTopicSlug } from "@/lib/content/lessons";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "System design lab",
  description:
    "Low-level design, high-level design, and production-scenario canvases with structured prompts and locally saved notes.",
  alternates: { canonical: "/system-design" },
};

export default function SystemDesignPage() {
  const designs = getDesigns();
  const scenarios = getScenarios();
  const stats = getStats();
  const lessonSlugs: Record<string, string> = {};
  for (const entry of [...designs, ...scenarios]) {
    const lesson = getLessonByTopicSlug(entry.item.topicSlug);
    if (lesson) lessonSlugs[entry.slug] = lesson.slug;
  }
  const lessonCount = Object.keys(lessonSlugs).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Design"
        title="System design lab"
        description={`${formatNumber(stats.designs)} LLD/HLD problems and ${formatNumber(
          stats.scenarios
        )} production scenarios. Each one opens a structured canvas that saves locally.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">
          {lessonCount
            ? `Reference lessons are available for ${lessonCount} of these problems.`
            : "Reference solutions are pending."}
        </span>{" "}
        The canvas is the practice surface: clarify requirements, write the estimates and APIs,
        name the bottlenecks, and state the trade-offs. Covered problems also link to an authored
        guided lesson with code, data models, and diagrams.
      </div>

      <DesignCatalog designs={designs} scenarios={scenarios} lessonSlugs={lessonSlugs} />
    </div>
  );
}
