import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { KindBadge } from "@/components/ui/kind-badge";
import type { ItemContext, Topic } from "@/lib/content/types";

export function TopicMeta({
  topic,
  occurrences,
  guideKind,
}: {
  topic: Topic;
  occurrences: ItemContext[];
  guideKind?: "authored" | "brief";
}) {
  const sources = [
    ...new Set(occurrences.map(({ item }) => `${item.source.file}:${item.source.line}`)),
  ];

  return (
    <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
          Topic details
        </h2>
        <dl className="mt-3 space-y-3 text-xs">
          <div>
            <dt className="text-muted">Kind</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {topic.kinds.map((kind) => (
                <KindBadge key={kind} kind={kind} />
              ))}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Source contexts</dt>
            <dd className="mt-1 text-muted-strong">{occurrences.length}</dd>
          </div>
          <div>
            <dt className="text-muted">Study prompts</dt>
            <dd className="mt-1">
              {topic.prompts.length ? (
                <Badge tone="success">Ready</Badge>
              ) : (
                <Badge tone="muted">None</Badge>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Study guide</dt>
            <dd className="mt-1">
              {guideKind === "authored" ? (
                <Badge tone="success">Authored</Badge>
              ) : guideKind === "brief" ? (
                <Badge tone="info">Generated</Badge>
              ) : (
                <Badge tone="muted">None</Badge>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Source locations</dt>
            <dd className="mt-1 space-y-1 font-mono text-[10px] leading-4 text-muted-strong">
              {sources.map((source) => (
                <p key={source} className="break-all">
                  {source}
                </p>
              ))}
            </dd>
          </div>
        </dl>
      </div>

      <div className="rounded-xl border border-border bg-surface-2/40 p-4 text-xs leading-5 text-muted">
        <p className="flex items-center gap-1.5 font-medium text-muted-strong">
          <Icon name="CircleDot" className="size-3.5 text-accent" />
          Local-first
        </p>
        <p className="mt-1.5">
          Bookmarks, confidence, prompt checks, and notes are saved in this browser. Export them
          from the Progress page.
        </p>
        <Link
          href="/progress"
          className="mt-2 inline-flex items-center gap-1 font-medium text-accent hover:underline"
        >
          Open progress
          <Icon name="ArrowRight" className="size-3" />
        </Link>
      </div>

      <div className="rounded-xl border border-border bg-surface p-4 text-xs leading-5 text-muted">
        <p className="flex items-center gap-1.5 font-medium text-muted-strong">
          <Icon name="Info" className="size-3.5" />
          Content status
        </p>
        <p className="mt-1.5">
          {guideKind === "authored" ? (
            <>
              This topic has an authored reference guide above, with examples, diagrams, and
              trade-offs. Every question below has an exact answer.
            </>
          ) : guideKind === "brief" ? (
            <>
              This topic has a generated study guide above, built from its outline context and
              study prompts. Every question below has generated answer text.
            </>
          ) : (
            <>
              This outline topic does not have an authored lesson yet. The source lives in{" "}
              <span className="font-mono text-[10px]">content/catalog/</span>, and the study
              prompts are the current study surface.
            </>
          )}
        </p>
        <Link
          href={guideKind ? "/topics" : "/roadmap"}
          className="mt-2 inline-flex items-center gap-1 font-medium text-accent hover:underline"
        >
          {guideKind ? "Browse topics" : "See the roadmap"}
          <Icon name="ArrowRight" className="size-3" />
        </Link>
      </div>
    </aside>
  );
}
