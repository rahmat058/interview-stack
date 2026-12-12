import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import type {
  CommandEntry,
  CurriculumStats,
  DesignEntry,
  QuestionEntry,
} from "@/lib/content/types";
import { formatNumber, truncate } from "@/lib/utils/format";

function PracticeCard({
  icon,
  title,
  description,
  badge,
  href,
  linkLabel,
  children,
}: {
  icon: string;
  title: string;
  description: string;
  badge: string;
  href: string;
  linkLabel: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-xl border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="flex size-9 items-center justify-center rounded-lg border border-border bg-surface-2 text-accent">
          <Icon name={icon} className="size-4" />
        </span>
        <Badge tone="neutral">{badge}</Badge>
      </div>
      <h3 className="mt-3 text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 text-xs leading-5 text-muted">{description}</p>
      <div className="mt-3 flex-1 space-y-0.5">{children}</div>
      <Link
        href={href}
        className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
      >
        {linkLabel}
        <Icon name="ArrowRight" className="size-3" />
      </Link>
    </div>
  );
}

export function FeaturedPractice({
  stats,
  designs,
  questions,
  commands,
}: {
  stats: CurriculumStats;
  designs: DesignEntry[];
  questions: QuestionEntry[];
  commands: CommandEntry[];
}) {
  return (
    <section>
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">Practice surfaces</h2>
        <p className="mt-1 text-sm text-muted">
          Three ways to turn the outline into interview reps.
        </p>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        <PracticeCard
          icon="Network"
          title="System design lab"
          description="Requirement prompts, structured canvases, and local autosave for LLD, HLD, and production scenarios."
          badge={`${stats.designs} designs · ${stats.scenarios} scenarios`}
          href="/system-design"
          linkLabel="Open the lab"
        >
          {designs.slice(0, 3).map((design) => (
            <Link
              key={design.slug}
              href={`/system-design/${design.slug}`}
              className="group flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-surface-2"
            >
              <span className="truncate text-muted-strong group-hover:text-foreground">
                {design.item.label}
              </span>
              <span className="shrink-0 font-mono text-[10px] uppercase text-muted">
                {design.item.designType}
              </span>
            </Link>
          ))}
        </PracticeCard>

        <PracticeCard
          icon="MessageSquare"
          title="Question bank"
          description="Interview questions and senior challenges with self-answer space, attempt counts, and self-ratings."
          badge={`${stats.questions} Qs · ${stats.challenges} challenges`}
          href="/questions/library"
          linkLabel="Open the bank"
        >
          {questions.slice(0, 3).map((question) => (
            <Link
              key={question.item.id}
              href={`/questions/library#${question.item.anchor}`}
              className="group block rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-surface-2"
            >
              <span className="line-clamp-1 text-muted-strong group-hover:text-foreground">
                {truncate(question.item.label, 64)}
              </span>
            </Link>
          ))}
        </PracticeCard>

        <PracticeCard
          icon="Terminal"
          title="Command cheatsheets"
          description="Git, Linux, Docker, and Kubernetes commands with one-line hints, copy buttons, and risk flags for destructive operations."
          badge={`${formatNumber(stats.commands)} commands`}
          href="/commands"
          linkLabel="Open commands"
        >
          {commands.slice(0, 3).map((command) => (
            <Link
              key={command.item.id}
              href={`/commands#${command.item.anchor}`}
              className="group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-surface-2"
            >
              <span className="text-accent">$</span>
              <code className="truncate font-mono text-[11px] text-muted-strong group-hover:text-foreground">
                {command.item.command}
              </code>
            </Link>
          ))}
        </PracticeCard>
      </div>
    </section>
  );
}
