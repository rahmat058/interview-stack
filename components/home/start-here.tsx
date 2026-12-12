import Link from "next/link";
import { Icon } from "@/components/ui/icon";

const STEPS = [
  {
    icon: "Layers",
    title: "Pick a track",
    description:
      "Seven cards, each with its lessons, topics, and local progress. Every track opens a table of contents.",
    href: "/topics",
    link: "Browse tracks",
  },
  {
    icon: "List",
    title: "Open the table of contents",
    description:
      "One table lists the guided lessons and canonical topics for that track, with level, time, and status.",
    href: "/topics/track/software-engineering-core",
    link: "See a track TOC",
  },
  {
    icon: "Lightbulb",
    title: "Read and practise",
    description:
      "Guided lessons add tabbed code and diagrams; every canonical topic keeps a study sheet and a matching MCQ.",
    href: "/topics/library",
    link: "Open topic library",
  },
  {
    icon: "BarChart3",
    title: "Track confidence",
    description:
      "Check prompts, save notes, bookmark weak topics, and rate confidence. Everything is stored locally.",
    href: "/progress",
    link: "View progress",
  },
];

export function StartHere() {
  return (
    <section>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Start here</h2>
          <p className="mt-1 text-sm text-muted">
            A four-step loop that works with a guided lesson or a canonical study sheet.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map((step, index) => (
          <div
            key={step.title}
            className="flex flex-col rounded-xl border border-border bg-surface p-4"
          >
            <div className="flex items-center justify-between">
              <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-surface-2 text-accent">
                <Icon name={step.icon} className="size-4" />
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                0{index + 1}
              </span>
            </div>
            <h3 className="mt-3 text-sm font-semibold text-foreground">{step.title}</h3>
            <p className="mt-1 flex-1 text-xs leading-5 text-muted">{step.description}</p>
            <Link
              href={step.href}
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              {step.link}
              <Icon name="ArrowRight" className="size-3" />
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}
