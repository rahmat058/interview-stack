"use client";

import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center px-4 py-24 text-center">
      <span className="flex size-12 items-center justify-center rounded-full border border-danger/30 bg-danger/10 text-danger">
        <Icon name="TriangleAlert" className="size-6" />
      </span>
      <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
        Something broke
      </p>
      <h1 className="mt-2 max-w-2xl text-3xl font-semibold tracking-tight text-foreground">
        The workspace hit an unexpected error.
      </h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-muted">
        Your local progress is untouched. Try the page again, or return to the overview.
      </p>
      {error.digest ? (
        <p className="mt-2 font-mono text-[10px] text-muted">Digest: {error.digest}</p>
      ) : null}
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button onClick={reset}>
          <Icon name="RotateCcw" className="size-3.5" />
          Try again
        </Button>
        <ButtonLink href="/" variant="secondary">
          Back to overview
        </ButtonLink>
      </div>
    </div>
  );
}
