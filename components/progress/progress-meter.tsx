"use client";

import { Progress } from "@/components/ui/progress";
import { useHydrated, useTrackProgress } from "@/lib/progress/hooks";
import { cn } from "@/lib/utils/cn";

export interface ProgressMeterProps {
  topicSlugs: string[];
  compact?: boolean;
  className?: string;
  barClassName?: string;
  label?: string;
}

export function ProgressMeter({
  topicSlugs,
  compact = false,
  className,
  barClassName,
  label = "topics studied",
}: ProgressMeterProps) {
  const hydrated = useHydrated();
  const progress = useTrackProgress(topicSlugs);

  if (!hydrated) {
    return (
      <div
        className={cn(
          compact ? "h-4 w-24" : "h-8 w-40",
          "animate-pulse rounded-md bg-surface-2",
          className
        )}
        aria-hidden="true"
      />
    );
  }

  if (!progress.total) return null;

  if (compact) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <Progress
          value={progress.percent}
          className="w-16"
          barClassName={barClassName}
          label={`${progress.studied} of ${progress.total} ${label}`}
        />
        <span className="font-mono text-[10px] text-muted">
          {progress.studied}/{progress.total}
        </span>
      </div>
    );
  }

  return (
    <div className={cn("min-w-40", className)}>
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
        <span className="capitalize">{label}</span>
        <span className="font-mono">
          {progress.studied}/{progress.total}
        </span>
      </div>
      <Progress
        value={progress.percent}
        className="mt-1.5"
        barClassName={barClassName}
        label={`${progress.studied} of ${progress.total} ${label}`}
      />
    </div>
  );
}
