import type { Metadata } from "next";
import { DesignCatalog } from "@/components/system-design/design-catalog";
import { PageHeader } from "@/components/ui/page-header";
import { getDesigns, getScenarios, getStats } from "@/lib/content";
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
        <span className="font-medium text-muted-strong">Reference solutions are pending.</span>{" "}
        The canvas is the practice surface: clarify requirements, write the estimates and APIs,
        name the bottlenecks, and state the trade-offs. Nothing is scored automatically.
      </div>

      <DesignCatalog designs={designs} scenarios={scenarios} />
    </div>
  );
}
