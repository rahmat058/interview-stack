import type { Metadata } from "next";
import { CommandList } from "@/components/commands/command-list";
import { PageHeader } from "@/components/ui/page-header";
import { getCommands, getStats } from "@/lib/content";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Command cheatsheets",
  description:
    "Git, Linux, Docker, and Kubernetes command cheatsheets with one-line hints, copy buttons, and risk flags for destructive operations.",
  alternates: { canonical: "/commands" },
};

export default function CommandsPage() {
  const commands = getCommands();
  const stats = getStats();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Toolkit"
        title="Command cheatsheets"
        description={`${formatNumber(
          stats.commands
        )} Git, Linux, Docker, and Kubernetes commands imported from the full-stack outline. Search, copy, and flag the destructive ones.`}
      />

      <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3 text-xs leading-5 text-muted">
        <span className="font-medium text-muted-strong">Hints are curated; commands are real.</span>{" "}
        Destructive operations are marked. Every command links to a study sheet where you can write
        the flags, risks, and safe example.
      </div>

      <CommandList commands={commands} />
    </div>
  );
}
