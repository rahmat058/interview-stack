import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Stat } from "@/components/ui/stat";
import type { CurriculumStats } from "@/lib/content/types";
import { formatNumber } from "@/lib/utils/format";

export function HomeHero({
  stats,
  lessonCount,
}: {
  stats: CurriculumStats;
  lessonCount: number;
}) {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="hero-glow pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative px-6 py-10 sm:px-10 sm:py-14">
        <div className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
          <span className="size-1.5 rounded-full bg-accent" />
          Content-first interview workspace
        </div>

        <h1 className="mt-5 max-w-3xl text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
          <span className="block">Learn the stack.</span>
          <span className="block text-muted">Explain the trade-offs.</span>
        </h1>

        <p className="mt-4 max-w-2xl text-base leading-7 text-muted">
          A structured workspace built from your own engineering outlines:{" "}
          {formatNumber(stats.tracks)} tracks, {formatNumber(stats.topics)} canonical topics,{" "}
          {formatNumber(lessonCount)} guided lessons,{" "}
          {formatNumber(stats.questions + stats.challenges)} questions, and{" "}
          {formatNumber(stats.designs + stats.scenarios)} design problems. Each track opens a
          table of contents, and progress stays in this browser.
        </p>

        <div className="mt-6 flex flex-wrap gap-2">
          <ButtonLink href="/topics" size="lg">
            Pick a track
            <Icon name="ArrowRight" className="size-4" />
          </ButtonLink>
          <ButtonLink href="/topics/track/software-engineering-core" variant="secondary" size="lg">
            Start with Core
          </ButtonLink>
          <ButtonLink href="/progress" variant="ghost" size="lg">
            Your progress
          </ButtonLink>
        </div>

        <p className="mt-4 flex items-center gap-1.5 text-xs text-muted">
          <Icon name="CircleDot" className="size-3.5 text-accent" />
          No account. No database. Progress and notes stay in this browser.
        </p>

        <div className="mt-8 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat
            label="Tracks"
            value={formatNumber(stats.tracks)}
            className="border-border/70 bg-background/40"
          />
          <Stat
            label="Topics"
            value={formatNumber(stats.topics)}
            className="border-border/70 bg-background/40"
          />
          <Stat
            label="Guided lessons"
            value={formatNumber(lessonCount)}
            hint="Tabbed code and diagrams"
            className="border-border/70 bg-background/40"
          />
          <Stat
            label="Questions"
            value={formatNumber(stats.questions + stats.challenges)}
            hint="incl. senior challenges"
            className="border-border/70 bg-background/40"
          />
          <Stat
            label="Designs"
            value={formatNumber(stats.designs + stats.scenarios)}
            hint="LLD, HLD, scenarios"
            className="border-border/70 bg-background/40"
          />
          <Stat
            label="Commands"
            value={formatNumber(stats.commands)}
            hint="Git, Linux, Docker, K8s"
            className="border-border/70 bg-background/40"
          />
        </div>
      </div>
    </section>
  );
}
