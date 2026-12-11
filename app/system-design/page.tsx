import type { Metadata } from "next";
import { DesignCatalog } from "@/components/system-design/design-catalog";
import { PageHeader } from "@/components/ui/page-header";
import { getDesigns, getScenarios, getStats } from "@/lib/content";
import { getLessonByTopicSlug } from "@/lib/content/lessons";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "System design solutions",
  description:
    "Complete LLD, HLD, and production-scenario reference solutions with diagrams, code, data models, bottlenecks, trade-offs, and prevention.",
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
        title="System design solutions"
        description={`${formatNumber(
          stats.designs + stats.scenarios
        )} complete reference solutions across LLD, HLD, and production scenarios, with code, diagrams, bottlenecks, and trade-offs.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">
          {lessonCount
            ? `Complete reference solutions are available for all ${lessonCount} design and scenario entries.`
            : "Reference solutions are pending."}
        </span>{" "}
        Every entry opens the full solution: requirements or symptom, architecture or diagnosis,
        code, diagrams, bottlenecks, trade-offs, and prevention.
      </div>

      <DesignCatalog designs={designs} scenarios={scenarios} lessonSlugs={lessonSlugs} />
    </div>
  );
}
