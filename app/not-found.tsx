import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-24 text-center">
      <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
        404 · Not found
      </p>
      <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
        This page is not in the stack.
      </h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-muted">
        The topic, track, or design problem may have moved. Try the library, the track list, or
        search the full index.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <ButtonLink href="/topics">
          Browse topics
          <Icon name="ArrowRight" className="size-4" />
        </ButtonLink>
        <ButtonLink href="/tracks" variant="secondary">
          Open tracks
        </ButtonLink>
        <ButtonLink href="/system-design" variant="ghost">
          Design lab
        </ButtonLink>
      </div>
      <Link
        href="/search"
        className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
      >
        Or search everything
        <Icon name="Search" className="size-3" />
      </Link>
    </div>
  );
}
