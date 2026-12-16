import { Icon } from "@/components/ui/icon";
import type { GuardrailWorkflowStep } from "@/lib/guardrail-versions";

export function PlaybookGuidance({
  workflow,
  rules,
  note,
  workflowTitle = "How to run the playbook",
  rulesTitle = "Rules of the vibe",
}: {
  workflow: GuardrailWorkflowStep[];
  rules: string[];
  note: string;
  workflowTitle?: string;
  rulesTitle?: string;
}) {
  return (
    <section className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="rounded-xl border border-info/30 border-l-[3px] border-l-info bg-info/10 p-4">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-md bg-info/15 text-info">
            <Icon name="Info" className="size-3.5" />
          </span>
          <h2 className="text-base font-semibold text-foreground">{workflowTitle}</h2>
        </div>
        <ol className="mt-3 space-y-3">
          {workflow.map((item, index) => (
            <li key={item.label} className="flex gap-2.5">
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-info/40 bg-info/10 font-mono text-[11px] text-info">
                {index + 1}
              </span>
              <span className="text-sm leading-6 text-muted-strong">
                <span className="font-medium text-foreground">{item.label}.</span>{" "}
                {item.description}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div
        id="rules"
        className="scroll-mt-24 rounded-xl border border-warning/30 bg-warning/10 p-4"
      >
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-md bg-warning/15 text-warning">
            <Icon name="TriangleAlert" className="size-3.5" />
          </span>
          <h2 className="text-base font-semibold text-foreground">{rulesTitle}</h2>
        </div>
        <ul className="mt-3 space-y-2.5">
          {rules.map((rule) => (
            <li key={rule} className="flex items-start gap-2">
              <Icon name="CircleDot" className="mt-1 size-3 shrink-0 text-warning" />
              <span className="text-sm leading-6 text-muted-strong">{rule}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 border-t border-warning/20 pt-3 text-xs leading-5 text-muted">
          {note}
        </p>
      </div>
    </section>
  );
}
