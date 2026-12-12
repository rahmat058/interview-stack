import { ProgressMeter } from "@/components/progress/progress-meter";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { SECTION_KIND_ICONS, SECTION_KIND_LABELS } from "@/lib/content/derive";
import { flattenSectionItems } from "@/lib/content";
import type { Item, Section } from "@/lib/content/types";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";
import { ItemRow } from "./item-row";

function ItemGrid({
  items,
  columns,
  className,
}: {
  items: Item[];
  columns: 1 | 2;
  className?: string;
}) {
  return (
    <ul className={cn("grid gap-0.5", columns === 2 && "xl:grid-cols-2", className)}>
      {items.map((item) => (
        <li key={item.id}>
          <ItemRow item={item} />
        </li>
      ))}
    </ul>
  );
}

export function SectionCard({
  section,
  defaultOpen = false,
}: {
  section: Section;
  defaultOpen?: boolean;
}) {
  const ownItems = flattenSectionItems(section);
  const childSections = section.children ?? [];
  const childItems = childSections.flatMap((child) => flattenSectionItems(child));
  const allItems = [...ownItems, ...childItems];
  const topicSlugs = [...new Set(allItems.map((item) => item.topicSlug))];

  const questionCount = allItems.filter(
    (item) => item.kind === "question" || item.kind === "challenge"
  ).length;
  const designCount = allItems.filter(
    (item) => item.kind === "design" || item.kind === "scenario"
  ).length;
  const commandCount = allItems.filter((item) => item.kind === "command").length;

  const columns: 1 | 2 =
    section.kind === "questions" || section.kind === "design" || section.kind === "scenarios"
      ? 1
      : 2;

  return (
    <details
      id={section.anchor}
      open={defaultOpen ? true : undefined}
      className="group scroll-mt-24 rounded-xl border border-border bg-surface"
    >
      <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 text-muted">
          <Icon name={SECTION_KIND_ICONS[section.kind]} className="size-4" />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">{section.title}</span>
            <Badge tone="neutral">{SECTION_KIND_LABELS[section.kind]}</Badge>
            {section.tag ? (
              <span className="font-mono text-[10px] text-muted">{section.tag}</span>
            ) : null}
          </span>
          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
            <span>{formatNumber(allItems.length)} items</span>
            {questionCount ? <span>{questionCount} questions</span> : null}
            {designCount ? <span>{designCount} designs</span> : null}
            {commandCount ? <span>{commandCount} commands</span> : null}
          </span>
        </span>

        {topicSlugs.length ? (
          <ProgressMeter topicSlugs={topicSlugs} compact className="mt-1 hidden sm:flex" />
        ) : null}

        <Icon
          name="ChevronDown"
          className="mt-1 size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
        />
      </summary>

      <div className="border-t border-border p-2 sm:p-3">
        {ownItems.length ? <ItemGrid items={ownItems} columns={columns} /> : null}

        {childSections.length ? (
          <div className={cn("space-y-4", ownItems.length && "mt-3")}>
            {childSections.map((child) => {
              const items = flattenSectionItems(child);
              return (
                <div key={child.id}>
                  <div className="flex items-center gap-2 px-2.5">
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                      {child.title}
                    </h3>
                    <span className="text-[10px] text-muted">{items.length} items</span>
                  </div>
                  <ItemGrid items={items} columns={columns} className="mt-1" />
                </div>
              );
            })}
          </div>
        ) : null}

        {!allItems.length ? (
          <p className="px-3 py-4 text-xs text-muted">No items in this section yet.</p>
        ) : null}
      </div>
    </details>
  );
}
