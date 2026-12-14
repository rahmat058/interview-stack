import type { Metadata } from "next";
import { CommandList } from "@/components/commands/command-list";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { getCommands, getStats } from "@/lib/content";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = {
  title: "Command cheatsheets",
  description:
    "Git, Linux, Docker, Kubernetes, and testing-tool command cheatsheets with one-line hints, copy buttons, and risk flags for destructive operations.",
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
        )} Git, Linux, Docker, Kubernetes, and testing-tool commands imported from the full-stack outline. Search, copy, and flag the destructive ones.`}
      />

      <div
        role="note"
        aria-label="Info"
        className="flex gap-3 rounded-xl border border-info/30 border-l-[3px] border-l-info bg-info/10 px-4 py-3 text-xs leading-5 text-muted-strong"
      >
        <Icon name="Info" className="mt-0.5 size-4 shrink-0 text-info" />
        <p>
          <span className="font-medium text-info">Hints are curated; commands are real.</span>{" "}
          Destructive operations are marked. Every command links to a study sheet where you can
          write the flags, risks, and safe example.
        </p>
      </div>

      <CommandList commands={commands} />
    </div>
  );
}
