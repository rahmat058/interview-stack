import type { ItemContext, StudyPrompt, Topic } from "./types";

const KIND_LABELS: Record<string, string> = {
  concept: "concept",
  question: "interview question",
  challenge: "challenge",
  design: "design problem",
  scenario: "production scenario",
  command: "command",
};

function firstValue(values: (string | undefined)[]): string | undefined {
  return values.find((value): value is string => Boolean(value));
}

function meaningfulSummary(topic: Topic): string | null {
  const summary = topic.summary?.trim();
  if (!summary) return null;
  if (summary === topic.title || summary.length < 24 || summary.endsWith("?")) return null;
  return summary;
}

export function getGeneratedSolution(
  topic: Topic,
  prompt: StudyPrompt,
  occurrences: ItemContext[]
): string {
  const label = prompt.label.toLowerCase();
  const title = topic.title;
  const context = topic.appearsIn[0]?.context ?? "the outline";
  const kind = KIND_LABELS[topic.kinds[0] ?? "concept"] ?? "topic";
  const summary = meaningfulSummary(topic);
  const command = firstValue(occurrences.map(({ item }) => item.command));
  const symptom = firstValue(occurrences.map(({ item }) => item.symptom));
  const fix = firstValue(occurrences.map(({ item }) => item.fix));
  const children = [
    ...new Set(occurrences.flatMap(({ item }) => item.children.map((child) => child.label))),
  ];
  const childText = children.length
    ? `Related subtopics: ${children.slice(0, 4).join(", ")}.`
    : "";

  if (topic.kinds.includes("question") || topic.kinds.includes("challenge")) {
    if (label.includes("short interview answer")) {
      return `Give a direct one-paragraph answer to "${title}", then name one trade-off and one concrete production example.`;
    }
    if (label.includes("internals")) {
      return `Explain the internals behind "${title}", the trade-offs, and the failure modes. Name what you would measure in production.`;
    }
    if (label.includes("production example") || label.includes("failure mode")) {
      return `Answer "${title}" with a concrete production example or failure mode, the evidence you would collect, and the fix.`;
    }
    if (label.includes("follow-up")) {
      return `Expect follow-ups on edge cases, failure modes, and production trade-offs for "${title}". Prepare one example and one counterexample.`;
    }
    return `Answer "${title}" directly in one sentence, then add the internals, a trade-off, and a concrete example.`;
  }

  if (label.startsWith("what is") || label.startsWith("what are")) {
    return summary
      ? `${summary} In an interview, define it in one sentence, name the boundary, and add one concrete example.`
      : `${title} is a ${kind} in ${context}. Define it in one sentence, say what it is not, and add one concrete example.${childText}`;
  }

  if (label.startsWith("why")) {
    return `Explain the problem ${title} solves in ${context}, the failure mode or alternative without it, and the cost it introduces. Name a concrete symptom rather than repeating the definition.`;
  }

  if (label.startsWith("how")) {
    return `Walk through how ${title} works step by step: the inputs, the data flow or algorithm, the key data structure or protocol, and the failure modes.${childText}`;
  }

  if (label.startsWith("when")) {
    return `Use ${title} when its strengths match the constraints of ${context}. Avoid it when a simpler alternative is enough or when its operational cost outweighs the benefit. Give one example of each.`;
  }

  if (label.includes("trade-off") || label.includes("tradeoff")) {
    return `State the benefits of ${title}, the costs and bottleneck it creates, the mitigation, and the metric you would watch in production.`;
  }

  if (label.includes("mistake") || label.includes("misconception")) {
    return `Name the most common misconception about ${title}, the production symptom it causes, and the correct mental model or prevention.`;
  }

  if (
    label.includes("production scenario") ||
    label.includes("failure mode") ||
    label.startsWith("describe a production")
  ) {
    if (symptom || fix) {
      return [
        symptom ? `Symptom: ${symptom}` : null,
        fix ? `Fix: ${fix}` : null,
        "Walk through detection, root cause, remediation, and prevention.",
      ]
        .filter(Boolean)
        .join(" ");
    }
    return `Set a concrete production context for ${title}, describe the symptom and the evidence you would collect, then cover the root cause, fix, and prevention.`;
  }

  if (label.includes("short interview answer")) {
    return `Give a one-paragraph answer that defines ${title}, explains why it exists, and names one trade-off. Keep it concrete and avoid buzzwords.`;
  }

  if (label.includes("internals")) {
    return `Explain the internal mechanism of ${title}, the data flow, and the trade-offs. Call out the failure modes and what you would measure.`;
  }

  if (label.includes("follow-up")) {
    return `Expect follow-ups on edge cases, failure modes, and production trade-offs for ${title}. Prepare one example and one counterexample.`;
  }

  if (label.includes("example") || label.includes("smallest")) {
    return `Give the smallest concrete example of ${title} that shows the input, the change, and the result. State the risk and how you would verify it.`;
  }

  if (command) {
    return `The command is \`${command}\`. Explain what it reads or changes, the important flags, and the risk of running it in production.`;
  }

  return `Answer ${title} with a one-sentence definition, one concrete example, the main trade-off, and how you would verify it in production.`;
}

export function getTopicSolutions(
  topic: Topic,
  occurrences: ItemContext[]
): Record<string, string> {
  const solutions: Record<string, string> = {};
  for (const prompt of topic.prompts) {
    solutions[prompt.label] = getGeneratedSolution(topic, prompt, occurrences);
  }
  return solutions;
}

const DEFINITION = [
  "State the definition in one sentence.",
  "Name the boundary: what it is not, or what it does not cover.",
  "Add one concrete example or counterexample.",
];

const WHY = [
  "Name the problem it solves.",
  "Describe the failure mode or alternative without it.",
  "State the cost or constraint it introduces.",
];

const HOW = [
  "Describe the mechanism or data flow step by step.",
  "Name the key data structure, protocol, or algorithm.",
  "Call out the failure modes and how they surface.",
];

const WHEN = [
  "List the conditions where it is the right choice.",
  "List the conditions where it is overkill or harmful.",
  "Give one example of each.",
];

const TRADE_OFFS = [
  "List the benefits.",
  "List the costs and the bottleneck it creates.",
  "Name the mitigation or the metric you would watch.",
];

const MISTAKES = [
  "Name the most common misconception.",
  "Describe the production symptom it causes.",
  "State the correct mental model or prevention.",
];

const SCENARIO = [
  "Set the context: traffic, data size, and constraints.",
  "Describe the symptom and the evidence you would collect.",
  "Name the root cause, the fix, and the prevention.",
];

export const ANSWER_FRAMEWORK = [
  "Define it in one sentence and name the boundary.",
  "Explain the problem it solves and the alternative.",
  "Describe the mechanism or data flow.",
  "State the trade-offs, bottlenecks, and failure modes.",
  "Give a concrete production example and how you would verify it.",
];

export function getPromptOutline(label: string): string[] {
  const text = label.toLowerCase();

  if (text.startsWith("what is") || text.startsWith("what are")) return DEFINITION;
  if (text.startsWith("why")) return WHY;
  if (text.startsWith("how")) return HOW;
  if (text.startsWith("when")) return WHEN;
  if (text.includes("trade-off") || text.includes("tradeoff")) return TRADE_OFFS;
  if (text.includes("mistake") || text.includes("misconception")) return MISTAKES;
  if (text.startsWith("describe a production") || text.includes("production scenario")) {
    return SCENARIO;
  }

  return [
    "Define the term in one sentence.",
    "Give a concrete example.",
    "State the main trade-off or bottleneck.",
    "Name how you would verify the answer.",
  ];
}
