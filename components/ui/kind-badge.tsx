import type { ItemKind } from "@/lib/content/types";
import { KIND_ICONS, KIND_LABELS } from "@/lib/content/derive";
import { Badge, type BadgeTone } from "./badge";
import { Icon } from "./icon";

const TONES: Record<ItemKind, BadgeTone> = {
  concept: "neutral",
  question: "info",
  challenge: "warning",
  design: "accent",
  scenario: "danger",
  command: "muted",
};

export function KindBadge({
  kind,
  showIcon = true,
  className,
}: {
  kind: ItemKind;
  showIcon?: boolean;
  className?: string;
}) {
  return (
    <Badge tone={TONES[kind]} className={className}>
      {showIcon ? <Icon name={KIND_ICONS[kind]} className="size-3" /> : null}
      {KIND_LABELS[kind]}
    </Badge>
  );
}
