import { PLAYBOOK_PHASES, PLAYBOOK_STEPS, type PlaybookTone } from "@/lib/vibecoding";

export type GuardrailVersionId =
  | "frontend-project-guardrails"
  | "frontend-backend-project-guardrails";

export interface GuardrailWorkflowStep {
  label: string;
  description: string;
}

export interface GuardrailPhaseCard {
  key: string;
  label: string;
  title: string;
  description: string;
  icon: string;
  tone: PlaybookTone;
  accent: string;
  meta: string;
  count: number;
}

export interface GuardrailVersionConfig {
  id: GuardrailVersionId;
  versionLabel: string;
  versionShort: string;
  eyebrow: string;
  title: string;
  description: string;
  phasesHeading: string;
  phases: GuardrailPhaseCard[];
  workflow: GuardrailWorkflowStep[];
  rules: string[];
  rulesNote: string;
  listHeading: string;
  listDescription: string;
  treeTitle: string;
}

export function isGuardrailVersionId(id: string): id is GuardrailVersionId {
  return id === "frontend-project-guardrails" || id === "frontend-backend-project-guardrails";
}

export const BACKEND_GUARDRAIL_PHASES: GuardrailPhaseCard[] = [
  {
    key: "foundations",
    label: "Foundations",
    title: "Architecture, structure, and data",
    description:
      "Start with backend layers, folder boundaries, database schema, and the module and endpoint registry.",
    icon: "Compass",
    tone: "accent",
    accent: "accent-violet",
    meta: "Docs 00 – 04",
    count: 5,
  },
  {
    key: "contracts",
    label: "Contracts",
    title: "Naming, services, state, and routing",
    description:
      "Lock naming, service boundaries, caching and state, and routing and middleware rules.",
    icon: "Boxes",
    tone: "info",
    accent: "accent-sky",
    meta: "Docs 05 – 08",
    count: 4,
  },
  {
    key: "delivery",
    label: "Delivery",
    title: "Test, seed, and ship",
    description:
      "Define testing, local mocks and seeds, the build roadmap, and the contribution workflow.",
    icon: "Rocket",
    tone: "warning",
    accent: "accent-amber",
    meta: "Docs 09 – 12",
    count: 4,
  },
  {
    key: "quality",
    label: "Quality",
    title: "Review, agent setup, and templates",
    description:
      "Close the loop with the review checklist, agent setup, templates, and decision records.",
    icon: "ShieldCheck",
    tone: "danger",
    accent: "accent-rose",
    meta: "Docs 13 – 14 + extras",
    count: 11,
  },
];

const PLAYBOOK_PHASE_CARDS: GuardrailPhaseCard[] = PLAYBOOK_PHASES.map((phase) => {
  const steps = PLAYBOOK_STEPS.filter((step) => step.phase === phase.key);
  const first = steps[0]?.step ?? 1;
  const last = steps[steps.length - 1]?.step ?? first;

  return {
    key: phase.key,
    label: phase.label,
    title: phase.title,
    description: phase.description,
    icon: phase.icon,
    tone: phase.tone,
    accent: phase.accent,
    meta: `Step ${String(first).padStart(2, "0")} – ${String(last).padStart(2, "0")}`,
    count: steps.length,
  };
});

export const GUARDRAIL_VERSIONS: Record<GuardrailVersionId, GuardrailVersionConfig> = {
  "frontend-project-guardrails": {
    id: "frontend-project-guardrails",
    versionLabel: "Version 1",
    versionShort: "v1",
    eyebrow: "Version 1 · Frontend rulebook",
    title: "Frontend Project Guardrails",
    description:
      "Version 1 frontend project guardrails: copy-ready rules for architecture, folder structure, design tokens, components, naming, services, state, routing, testing, mocks, and review gates.",
    phasesHeading: "The frontend guardrail phases",
    phases: [
      {
        key: "foundations",
        label: "Foundations",
        title: "Architecture and structure",
        description: "Start with the app architecture, folder boundaries, and visual tokens before writing UI.",
        icon: "Compass",
        tone: "accent",
        accent: "accent-violet",
        meta: "Docs 00 – 04",
        count: 5,
      },
      {
        key: "contracts",
        label: "Contracts",
        title: "Naming, services, and state",
        description: "Lock naming, service boundaries, state ownership, and routing rules for every surface.",
        icon: "Boxes",
        tone: "info",
        accent: "accent-sky",
        meta: "Docs 05 – 08",
        count: 4,
      },
      {
        key: "delivery",
        label: "Delivery",
        title: "Test, mock, and ship",
        description: "Define testing, local mocks, the delivery roadmap, and the contribution workflow.",
        icon: "Rocket",
        tone: "warning",
        accent: "accent-amber",
        meta: "Docs 09 – 12",
        count: 4,
      },
      {
        key: "quality",
        label: "Quality",
        title: "Review, agent setup, and templates",
        description: "Close the loop with the review checklist, agent setup, templates, and decision records.",
        icon: "ShieldCheck",
        tone: "danger",
        accent: "accent-rose",
        meta: "Docs 13 – 14 + extras",
        count: 15,
      },
    ],
    workflow: [
      {
        label: "Read the architecture first",
        description:
          "Open 01-architecture.md before adding any module so the agent knows the allowed layers and imports.",
      },
      {
        label: "Follow the folder contract",
        description:
          "Use 02-folder-structure.md and the files in templates/ instead of inventing a new path.",
      },
      {
        label: "Reuse tokens and components",
        description:
          "Check 03-design-tokens.md and 04-components.md before styling or creating a component.",
      },
      {
        label: "Review before done",
        description:
          "Run 13-review-checklist.md and keep decisions/ updated when a frontend rule changes.",
      },
    ],
    rules: [
      "Read the guardrail docs before creating a file or refactoring a folder.",
      "Reuse existing tokens, components, and services before adding new ones.",
      "Keep the service layer as the only boundary that talks to an API.",
      "Run the review checklist before marking any frontend task done.",
    ],
    rulesNote:
      "Frontend guardrails work when the docs are the constraint. Skip them and every component starts from a guess.",
    listHeading: "The frontend guardrail files",
    listDescription:
      "Search, filter by stage, then open a guardrail file to read the full instructions. Copy a single file or every file in the order.",
    treeTitle: "Guardrail structure",
  },
  "frontend-backend-project-guardrails": {
    id: "frontend-backend-project-guardrails",
    versionLabel: "Version 2",
    versionShort: "v2",
    eyebrow: "Version 2 · Documentation playbook",
    title: "Frontend + Backend Project Guardrails",
    description:
      "Version 2 pairs the 15 copy-ready prompts with frontend and backend guardrails. Fill the first prompt, then feed each generated document into the next one until the agent has a complete path from product to production.",
    phasesHeading: "The four playbook phases",
    phases: PLAYBOOK_PHASE_CARDS,
    workflow: [
      {
        label: "Define first",
        description:
          "Start with the PRD prompt and replace [PROJECT IDEA]. Do not let the agent write code before the product contract exists.",
      },
      {
        label: "Feed the output forward",
        description:
          "Save each answer as the named Markdown file in docs/. Every later prompt already references those files as its source of truth.",
      },
      {
        label: "Build against documents",
        description:
          "Use the plan, setup, and feature prompts as the execution layer. The agent implements against explicit requirements, not vibes alone.",
      },
      {
        label: "Harden before shipping",
        description:
          "Run the auth, MCP, integrations, testing, and debugging prompts before launch so security and failure paths are designed, not discovered.",
      },
    ],
    rules: [
      "One prompt produces one document. Do not merge phases.",
      "No implementation code until the PRD, design, and architecture are approved.",
      "Keep every generated document in docs/ and commit it with the code.",
      "Review at each phase boundary before feeding the next prompt.",
    ],
    rulesNote:
      "Vibe coding works when the documentation is the guardrail. Skip the documents and the agent starts guessing.",
    listHeading: "The 15-step sequence",
    listDescription:
      "Search, filter by stage, then open a prompt to read the full instructions. Copy a single prompt or the entire ordered sequence.",
    treeTitle: "Prompt structure",
  },
};

export function getGuardrailVersionConfig(id: string): GuardrailVersionConfig | undefined {
  return isGuardrailVersionId(id) ? GUARDRAIL_VERSIONS[id] : undefined;
}
