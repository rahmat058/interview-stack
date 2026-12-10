export function ContentSkeleton({ variant = "page" }: { variant?: "page" | "split" }) {
  if (variant === "split") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]"
      >
        <span className="sr-only">Loading content…</span>
        <div className="space-y-4">
          <div className="h-52 animate-pulse rounded-2xl border border-border bg-surface-2" />
          <div className="h-72 animate-pulse rounded-xl border border-border bg-surface-2" />
          <div className="h-40 animate-pulse rounded-xl border border-border bg-surface-2" />
        </div>
        <div className="space-y-4">
          <div className="h-56 animate-pulse rounded-xl border border-border bg-surface-2" />
          <div className="h-40 animate-pulse rounded-xl border border-border bg-surface-2" />
        </div>
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <span className="sr-only">Loading content…</span>
      <div className="h-56 animate-pulse rounded-2xl border border-border bg-surface-2" />
      <div className="h-20 animate-pulse rounded-xl border border-border bg-surface-2" />
      <div className="h-20 animate-pulse rounded-xl border border-border bg-surface-2" />
      <div className="h-20 animate-pulse rounded-xl border border-border bg-surface-2" />
    </div>
  );
}
