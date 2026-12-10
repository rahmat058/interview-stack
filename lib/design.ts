import type { Item } from "@/lib/content/types";

export interface DesignSection {
  id: string;
  label: string;
  placeholder: string;
}

const LLD_SECTIONS: DesignSection[] = [
  {
    id: "requirements",
    label: "Requirements",
    placeholder:
      "Functional requirements, non-functional requirements, constraints, assumptions, and what is explicitly out of scope.",
  },
  {
    id: "entities",
    label: "Entities & classes",
    placeholder:
      "Core classes, responsibilities, invariants, and the boundaries between them.",
  },
  {
    id: "interfaces",
    label: "Interfaces",
    placeholder:
      "Public methods, inputs, outputs, errors, and the contracts each component exposes.",
  },
  {
    id: "relationships",
    label: "Relationships",
    placeholder:
      "Composition, inheritance, dependencies, ownership, and cardinality between entities.",
  },
  {
    id: "patterns",
    label: "Design patterns",
    placeholder:
      "Patterns used (factory, strategy, observer, state, etc.) and why each one earns its place.",
  },
  {
    id: "state",
    label: "State transitions",
    placeholder:
      "States, events, valid transitions, invariants, and what happens on invalid transitions.",
  },
  {
    id: "concurrency",
    label: "Concurrency",
    placeholder:
      "Shared state, locking, atomicity, race conditions, deadlocks, and thread-safety strategy.",
  },
  {
    id: "tests",
    label: "Test cases",
    placeholder:
      "Key unit and integration tests, edge cases, failure cases, and the invariants they protect.",
  },
  {
    id: "extensibility",
    label: "Extensibility",
    placeholder:
      "Likely future requirements, extension points, and the trade-offs of the current design.",
  },
];

const HLD_SECTIONS: DesignSection[] = [
  {
    id: "requirements",
    label: "Requirements",
    placeholder:
      "Functional and non-functional requirements, assumptions, constraints, and out-of-scope items.",
  },
  {
    id: "estimates",
    label: "Capacity estimates",
    placeholder:
      "Users, QPS, read/write ratio, storage per year, bandwidth, and latency targets. State the math.",
  },
  {
    id: "apis",
    label: "APIs",
    placeholder:
      "Core endpoints or RPCs, request/response shapes, auth, idempotency, pagination, and error contracts.",
  },
  {
    id: "data-model",
    label: "Data model",
    placeholder:
      "Entities, keys, relationships, indexes, access patterns, retention, and where the source of truth lives.",
  },
  {
    id: "architecture",
    label: "Architecture",
    placeholder:
      "Major components, responsibilities, boundaries, sync/async paths, and the diagram in words.",
  },
  {
    id: "data-flow",
    label: "Data flow",
    placeholder:
      "Write path, read path, fan-out, caching layers, and what happens when a dependency is slow.",
  },
  {
    id: "bottlenecks",
    label: "Bottlenecks",
    placeholder:
      "Likely hot spots, database limits, queue depth, hot keys, and the first thing that breaks at 10x.",
  },
  {
    id: "failure",
    label: "Failure handling",
    placeholder:
      "Timeouts, retries with backoff/jitter, circuit breakers, fallbacks, idempotency, and partial failure.",
  },
  {
    id: "security",
    label: "Security",
    placeholder:
      "Authentication, authorization, tenant isolation, input validation, secrets, and abuse prevention.",
  },
  {
    id: "observability",
    label: "Observability",
    placeholder:
      "Logs, metrics, traces, dashboards, alerts, SLOs, and the signals you would check during an incident.",
  },
  {
    id: "scaling",
    label: "Scaling",
    placeholder:
      "Horizontal scaling, partitioning/sharding, replicas, caching, CDN, and what you would do first.",
  },
  {
    id: "tradeoffs",
    label: "Trade-offs",
    placeholder:
      "Alternatives considered, why you rejected them, cost/complexity/reliability trade-offs, and open questions.",
  },
];

const SCENARIO_SECTIONS: DesignSection[] = [
  {
    id: "symptom",
    label: "Symptom",
    placeholder:
      "What is observed, when it started, who is affected, and what changed recently.",
  },
  {
    id: "diagnosis",
    label: "Diagnosis",
    placeholder:
      "Hypotheses, the first checks you would run, and how you would narrow the search space.",
  },
  {
    id: "evidence",
    label: "Evidence & metrics",
    placeholder:
      "Metrics, logs, traces, dashboards, and queries that confirm or reject each hypothesis.",
  },
  {
    id: "root-cause",
    label: "Root cause",
    placeholder:
      "The actual bottleneck or failure, why existing safeguards did not catch it, and contributing factors.",
  },
  {
    id: "fix",
    label: "Fix",
    placeholder:
      "Immediate mitigation to restore service, then the durable fix and how you would verify it.",
  },
  {
    id: "prevention",
    label: "Prevention",
    placeholder:
      "Tests, alerts, capacity checks, runbooks, and design changes that prevent recurrence.",
  },
];

export function getDesignSections(item: Pick<Item, "kind" | "designType">): DesignSection[] {
  if (item.kind === "scenario") return SCENARIO_SECTIONS;
  if (item.designType === "lld") return LLD_SECTIONS;
  return HLD_SECTIONS;
}
