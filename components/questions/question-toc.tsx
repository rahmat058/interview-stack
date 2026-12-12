"use client";

import { Fragment, useMemo, useState } from "react";
import type { MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { KindBadge } from "@/components/ui/kind-badge";
import type { ItemKind } from "@/lib/content/types";
import { useProgress } from "@/lib/progress/hooks";
import type { QuestionResult } from "@/lib/progress/types";
import { cn } from "@/lib/utils/cn";

export interface QuestionTocRow {
  id: string;
  slug: string;
  title: string;
  difficulty: string;
  optionCount: number;
  tags: string[];
}

export interface QuestionTocGroup {
  key: string;
  title: string;
  href: string | null;
  subtitle: string;
  questions: QuestionTocRow[];
}

export interface QuestionOutlineRow {
  id: string;
  anchor: string;
  label: string;
  kind: ItemKind;
  sectionTitle: string;
}

type Tab = "guided" | "outline";

const DIFFICULTY_TONES: Record<string, BadgeTone> = {
  beginner: "success",
  intermediate: "info",
  advanced: "warning",
};

const RESULT_BADGES: Record<QuestionResult, { label: string; tone: BadgeTone }> = {
  nailed: { label: "Got it", tone: "success" },
  partial: { label: "Shaky", tone: "warning" },
  missed: { label: "Missed", tone: "danger" },
};

const NEW_BADGE: { label: string; tone: BadgeTone } = { label: "New", tone: "muted" };

export function QuestionToc({
  guided,
  outline,
}: {
  guided: QuestionTocGroup[];
  outline: QuestionOutlineRow[];
}) {
  const progress = useProgress();
  const router = useRouter();
  const guidedCount = guided.reduce((total, group) => total + group.questions.length, 0);
  const [tab, setTab] = useState<Tab>(guidedCount ? "guided" : "outline");

  const outlineGroups = useMemo(() => {
    const map = new Map<string, QuestionOutlineRow[]>();
    for (const row of outline) {
      const rows = map.get(row.sectionTitle) ?? [];
      rows.push(row);
      map.set(row.sectionTitle, rows);
    }
    return [...map.entries()].map(([title, rows]) => ({ title, rows }));
  }, [outline]);

  function statusFor(id: string) {
    const entry = progress.questions[id];
    if (!entry || entry.attempts === 0) {
      return { attempts: 0, badge: NEW_BADGE };
    }
    return {
      attempts: entry.attempts,
      badge: entry.result ? RESULT_BADGES[entry.result] : { label: "In progress", tone: "info" as BadgeTone },
    };
  }

  function openRow(event: MouseEvent<HTMLTableRowElement>, href: string) {
    if ((event.target as HTMLElement).closest("a, button")) return;
    router.push(href);
  }

  const tabs: { id: Tab; label: string; icon: string; count: number }[] = [
    { id: "guided", label: "Guided MCQs", icon: "CircleHelp", count: guidedCount },
    { id: "outline", label: "Outline bank", icon: "MessageSquare", count: outline.length },
  ];

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Table of contents</h2>
            <p className="mt-0.5 text-xs leading-5 text-muted">
              Open a row to answer the MCQ and read the worked solution.
            </p>
          </div>
          <Badge tone="neutral">
            {tab === "guided" ? `${guidedCount} MCQs` : `${outline.length} questions`}
          </Badge>
        </div>

        <div
          role="tablist"
          aria-label="Track questions"
          className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface-2/40 p-1"
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={cn(
                  "inline-flex h-9 items-center justify-center gap-2 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  active
                    ? "bg-accent/10 text-foreground"
                    : "text-muted hover:bg-surface-2 hover:text-foreground"
                )}
              >
                <Icon name={item.icon} className="size-3.5" />
                {item.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-4",
                    active ? "bg-accent/15 text-accent-strong" : "bg-surface-2 text-muted"
                  )}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="overflow-x-auto">
        {tab === "guided" ? (
          guided.length ? (
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead className="bg-surface-2/50 text-[10px] uppercase tracking-[0.14em] text-muted">
                <tr>
                  <th className="w-12 px-4 py-2.5 font-medium">#</th>
                  <th className="px-4 py-2.5 font-medium">Question</th>
                  <th className="px-4 py-2.5 font-medium">Level</th>
                  <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Choices</th>
                  <th className="hidden px-4 py-2.5 font-medium md:table-cell">Tries</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="w-10 px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {guided.map((group) => (
                  <Fragment key={group.key}>
                    <tr className="bg-surface-2/40">
                      <td
                        colSpan={7}
                        className="px-4 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted"
                      >
                        {group.href ? (
                          <Link href={group.href} className="hover:text-accent">
                            {group.title}
                          </Link>
                        ) : (
                          group.title
                        )}
                        <span className="pl-2 normal-case tracking-normal text-muted">
                          {group.subtitle} · {group.questions.length}{" "}
                          {group.questions.length === 1 ? "question" : "questions"}
                        </span>
                      </td>
                    </tr>
                    {group.questions.map((question, index) => {
                      const status = statusFor(question.id);
                      return (
                        <tr
                          key={question.id}
                          onClick={(event) => openRow(event, `/questions/${question.slug}`)}
                          className="group cursor-pointer transition-colors hover:bg-surface-2"
                        >
                          <td className="px-4 py-3 font-mono text-[11px] text-muted">
                            {String(index + 1).padStart(2, "0")}
                          </td>
                          <td className="px-4 py-3">
                            <Link
                              href={`/questions/${question.slug}`}
                              className="font-medium text-foreground transition-colors hover:text-accent"
                            >
                              {question.title}
                            </Link>
                            {question.tags.length ? (
                              <p className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] uppercase tracking-[0.08em] text-muted">
                                {question.tags.slice(0, 3).join(" · ")}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              tone={DIFFICULTY_TONES[question.difficulty] ?? "neutral"}
                            >
                              {question.difficulty}
                            </Badge>
                          </td>
                          <td className="hidden px-4 py-3 text-xs text-muted sm:table-cell">
                            {question.optionCount}
                          </td>
                          <td className="hidden px-4 py-3 text-xs text-muted md:table-cell">
                            {status.attempts || "—"}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={status.badge.tone}>{status.badge.label}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            <Icon
                              name="ArrowUpRight"
                              className="size-3.5 text-muted transition-colors group-hover:text-foreground"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="px-4 py-10 text-center text-sm text-muted">
              No guided MCQs for this track yet.{" "}
              {outline.length ? (
                <button
                  type="button"
                  onClick={() => setTab("outline")}
                  className="font-medium text-accent hover:underline"
                >
                  Open the outline bank
                </button>
              ) : (
                <Link href="/topics" className="font-medium text-accent hover:underline">
                  Browse the topic library
                </Link>
              )}
              .
            </div>
          )
        ) : outline.length ? (
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead className="bg-surface-2/50 text-[10px] uppercase tracking-[0.14em] text-muted">
              <tr>
                <th className="w-12 px-4 py-2.5 font-medium">#</th>
                <th className="px-4 py-2.5 font-medium">Question</th>
                <th className="px-4 py-2.5 font-medium">Type</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Section</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Tries</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="w-10 px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {outlineGroups.map((group) => (
                <Fragment key={group.title}>
                  <tr className="bg-surface-2/40">
                    <td
                      colSpan={7}
                      className="px-4 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted"
                    >
                      {group.title}
                      <span className="pl-2 normal-case tracking-normal text-muted">
                        {group.rows.length}{" "}
                        {group.rows.length === 1 ? "question" : "questions"}
                      </span>
                    </td>
                  </tr>
                  {group.rows.map((row, index) => {
                    const status = statusFor(row.id);
                    const href = `/questions/library#${row.anchor}`;
                    return (
                      <tr
                        key={row.id}
                        onClick={(event) => openRow(event, href)}
                        className="group cursor-pointer transition-colors hover:bg-surface-2"
                      >
                        <td className="px-4 py-3 font-mono text-[11px] text-muted">
                          {String(index + 1).padStart(2, "0")}
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={href}
                            className="font-medium text-foreground transition-colors hover:text-accent"
                          >
                            {row.label}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <KindBadge kind={row.kind} showIcon={false} />
                        </td>
                        <td className="hidden px-4 py-3 text-xs text-muted md:table-cell">
                          {row.sectionTitle}
                        </td>
                        <td className="hidden px-4 py-3 text-xs text-muted md:table-cell">
                          {status.attempts || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={status.badge.tone}>{status.badge.label}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Icon
                            name="ArrowUpRight"
                            className="size-3.5 text-muted transition-colors group-hover:text-foreground"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="px-4 py-10 text-center text-sm text-muted">
            No outline questions for this track yet.{" "}
            {guidedCount ? (
              <button
                type="button"
                onClick={() => setTab("guided")}
                className="font-medium text-accent hover:underline"
              >
                Open the guided MCQs
              </button>
            ) : (
              <Link href="/topics" className="font-medium text-accent hover:underline">
                Browse the topic library
              </Link>
            )}
            .
          </div>
        )}
      </div>
    </section>
  );
}
