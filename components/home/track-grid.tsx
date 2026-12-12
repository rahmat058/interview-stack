import Link from "next/link";
import { TrackCard } from "@/components/tracks/track-card";
import { Icon } from "@/components/ui/icon";
import { getTrackTopics } from "@/lib/content";
import type { Track } from "@/lib/content/types";

export function TrackGrid({ tracks }: { tracks: Track[] }) {
  return (
    <section>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Pick a track</h2>
          <p className="mt-1 text-sm text-muted">
            {tracks.length} tracks, each with a table of contents for its guided lessons and canonical
            topics, plus a local progress bar.
          </p>
        </div>
        <Link
          href="/topics"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          Open topics
          <Icon name="ArrowRight" className="size-3" />
        </Link>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {tracks.map((track) => (
          <TrackCard key={track.slug} track={track} topicSlugs={getTrackTopics(track)} />
        ))}
      </div>
    </section>
  );
}
