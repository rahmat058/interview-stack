import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import type { CurriculumStats, SourceSummary } from "@/lib/content/types";
import { formatNumber } from "@/lib/utils/format";

function StatusCell({
  label,
  value,
  status,
  tone,
}: {
  label: string;
  value: string;
  status: string;
  tone: BadgeTone;
}) {
  return (
    <div className="bg-surface p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">{label}</p>
      <p className="mt-2 text-sm font-medium text-foreground">{value}</p>
      <Badge tone={tone} className="mt-2">
        {status}
      </Badge>
    </div>
  );
}

export function ContentStatus({
  stats,
  sources,
}: {
  stats: CurriculumStats;
  sources: SourceSummary[];
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">What is real right now</h2>
          <p className="mt-0.5 text-xs text-muted">
            No fabricated answers. The source files are outlines; the study prompts and local
            tools are ready.
          </p>
        </div>
        <Link
          href="/roadmap"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          Roadmap
          <Icon name="ArrowRight" className="size-3" />
        </Link>
      </div>

      <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-5">
        <StatusCell
          label="Curriculum"
          value={`${stats.tracks} tracks · ${formatNumber(sources.length)} source files`}
          status="Imported"
          tone="success"
        />
        <StatusCell
          label="Canonical topics"
          value={formatNumber(stats.topics)}
          status="Generated"
          tone="accent"
        />
        <StatusCell
          label="Study prompts"
          value="Every topic"
          status="Ready"
          tone="success"
        />
        <StatusCell
          label="Reference answers"
          value="0 authored"
          status="Pending"
          tone="warning"
        />
        <StatusCell
          label="Progress"
          value="Local browser"
          status="Ready"
          tone="success"
        />
      </div>

      <div className="border-t border-border px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">Why this matters:</span> the curriculum is
        honest about what exists. Use the prompts to build your own answers now; authored,
        reviewed reference answers can be added later without changing the routes or the progress
        model.{" "}
        <Link href="/roadmap" className="text-accent hover:underline">
          See the content workflow
        </Link>
        .
      </div>
    </section>
  );
}
