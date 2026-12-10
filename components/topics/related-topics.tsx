import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { KIND_ICONS } from "@/lib/content/derive";
import type { Topic } from "@/lib/content/types";

export function RelatedTopics({ topics }: { topics: Topic[] }) {
  if (!topics.length) return null;

  return (
    <section>
      <h2 className="text-sm font-semibold text-foreground">Related topics</h2>
      <p className="mt-0.5 text-xs text-muted">
        Same-section neighbours and shared keywords
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {topics.map((topic) => (
          <Link
            key={topic.slug}
            href={`/topics/${topic.slug}`}
            className="group flex items-start gap-2.5 rounded-lg border border-border bg-surface px-3 py-2.5 transition-colors hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            <Icon
              name={KIND_ICONS[topic.kinds[0] ?? "concept"]}
              className="mt-0.5 size-3.5 shrink-0 text-muted"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-foreground transition-colors group-hover:text-accent">
                {topic.title}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-muted">
                {topic.appearsIn[0]?.context ?? ""}
              </span>
            </span>
            <Icon
              name="ArrowUpRight"
              className="mt-0.5 size-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
            />
          </Link>
        ))}
      </div>
    </section>
  );
}
