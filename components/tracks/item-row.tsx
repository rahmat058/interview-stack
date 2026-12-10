import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { KIND_ICONS, KIND_LABELS } from "@/lib/content/derive";
import { getItemHref } from "@/lib/content";
import type { Item } from "@/lib/content/types";
import { cn } from "@/lib/utils/cn";

export function ItemRow({ item }: { item: Item }) {
  const href = getItemHref(item);

  return (
    <Link
      href={href}
      title={`${KIND_LABELS[item.kind]}: ${item.label}`}
      className="group flex items-start gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
    >
      <Icon
        name={KIND_ICONS[item.kind]}
        className="mt-0.5 size-3.5 shrink-0 text-muted transition-colors group-hover:text-accent"
      />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block break-words text-sm leading-5 text-foreground",
            item.kind === "command" && "font-mono text-xs"
          )}
        >
          {item.label}
        </span>
        {item.kind === "scenario" && item.fix ? (
          <span className="mt-0.5 block break-words text-[11px] leading-4 text-muted">
            {item.fix}
          </span>
        ) : null}
        {item.children.length ? (
          <span className="mt-1 flex flex-wrap gap-1">
            {item.children.slice(0, 4).map((child) => (
              <span
                key={child.id}
                className="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted"
              >
                {child.label}
              </span>
            ))}
            {item.children.length > 4 ? (
              <span className="px-1 py-0.5 text-[10px] text-muted">
                +{item.children.length - 4}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      <Icon
        name="ArrowUpRight"
        className="mt-0.5 size-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
      />
    </Link>
  );
}
