"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { ANSWER_FRAMEWORK } from "@/lib/content/study-framework";
import { useHydrated } from "@/lib/progress/hooks";
import { LessonInteractions } from "./lesson-interactions";

export interface StudyBriefOccurrence {
  itemId: string;
  trackSlug: string;
  trackTitle: string;
  sectionTitle: string;
  sectionAnchor: string;
  prompt?: string;
  command?: string;
  symptom?: string;
  fix?: string;
  childLabels: string[];
  sourceFile: string;
  sourceLine: number;
}

export interface StudyBriefTopic {
  slug: string;
  title: string;
  summary?: string;
  kinds: string[];
  promptCount: number;
}

export interface StudyBriefRelated {
  slug: string;
  title: string;
}

type Profile =
  | "backend"
  | "rendering"
  | "performance"
  | "networking"
  | "caching"
  | "security"
  | "database"
  | "microservices"
  | "commands"
  | "scenario"
  | "design";

function sectionHref(trackSlug: string, anchor: string): string {
  return `/topics/track/${trackSlug}#${anchor}`;
}

const ANSWER_FRAMEWORK_BN = [
  "এক বাক্যে define করুন এবং boundary বলুন।",
  "কেন এটি আছে, কী problem solve করে এবং alternative কী—বলুন।",
  "Mechanism বা data flow বর্ণনা করুন।",
  "Trade-offs, bottlenecks এবং failure modes বলুন।",
  "একটি concrete production example এবং কীভাবে verify করবেন—বলুন।",
];

function uniqueStrings(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function mermaidLabel(value: string): string {
  return value
    .replace(/&/g, "and")
    .replace(/["\[\]{}();#|<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

const KIND_LABELS: Record<string, string> = {
  concept: "concept",
  question: "interview question",
  challenge: "challenge",
  design: "design problem",
  scenario: "production scenario",
  command: "command",
};

function detectProfile(contexts: string[], kinds: string[]): Profile {
  const text = contexts.join(" ").toLowerCase();
  if (kinds.includes("scenario") || text.includes("production scenarios")) return "scenario";
  if (
    kinds.includes("design") ||
    text.includes("low-level design") ||
    text.includes("high-level design")
  ) {
    return "design";
  }
  if (text.includes("command") || text.includes("linux") || text.includes("git")) {
    return "commands";
  }
  if (text.includes("render")) return "rendering";
  if (text.includes("performance")) return "performance";
  if (text.includes("caching") || text.includes("storage")) return "caching";
  if (text.includes("network")) return "networking";
  if (text.includes("security")) return "security";
  if (
    text.includes("postgres") ||
    text.includes("mongo") ||
    text.includes("database") ||
    text.includes("sql")
  ) {
    return "database";
  }
  if (text.includes("microservice")) return "microservices";
  return "backend";
}

const PROFILE_CONTENT: Record<
  Profile,
  {
    works: (title: string) => string[];
    implement: (title: string) => string[];
    bottlenecks: (title: string) => string[];
    pros: string[];
    cons: string[];
    metrics: string[];
    mistakes: string[];
  }
> = {
  backend: {
    works: (title) => [
      `Traffic enters through the edge and gateway, which terminate TLS, authenticate the caller, and apply rate limits.`,
      `The service applies ${title} at one boundary: it validates input, reads or writes the state it owns, and returns one result.`,
      `State sits behind a cache and a primary database; slow or retryable work moves to a queue and a worker.`,
      `The response carries a correlation id, so logs, metrics, and traces can confirm what actually happened.`,
    ],
    implement: (title) => [
      `Decide which service owns ${title} and write the request and response contract before the code.`,
      `Set hard limits: timeout, pool size, retry budget, payload size, and a feature flag.`,
      `Implement the failure path first: timeout, partial write, duplicate retry, and dependency outage.`,
      `Add structured logs, a latency histogram, and one saturation metric before enabling real traffic.`,
      `Roll out behind the flag, compare error rate and p95 latency against the baseline, then delete the fallback.`,
    ],
    bottlenecks: (title) => [
      `CPU on the hot path: ${title} runs per request, so synchronous work multiplies with traffic.`,
      `Shared state: locks, a single primary database, or one Redis key concentrate load.`,
      `Network hops: each dependency adds latency and a partial-failure mode.`,
      `Pool and queue limits: exhaustion looks like a slow service even when CPU is idle.`,
    ],
    pros: [
      "One place owns the behavior and its policy",
      "Scales independently from the caller",
      "Easy to observe and rate-limit at the boundary",
    ],
    cons: [
      "Adds a network hop and a new failure mode",
      "Needs capacity planning and clear ownership",
      "A bad default affects every caller at once",
    ],
    metrics: [
      "p95 and p99 latency for the affected route",
      "Error rate split by dependency",
      "Saturation: CPU, connections, queue depth",
      "Cache hit ratio and retry rate",
    ],
    mistakes: [
      "Optimizing the average and hiding the tail",
      "Ignoring the failure path until an incident",
      "Unbounded retries without backoff or jitter",
      "No timeout on a dependency call",
    ],
  },
  rendering: {
    works: () => [
      "The server resolves data and produces HTML for the route, either per request or at build time.",
      "The HTML streams to the browser, which parses it and can paint content before JavaScript finishes.",
      "The bundle downloads and hydrates the markup, attaching handlers to the existing DOM.",
      "Client components take over interactive regions while the server-rendered shell stays static.",
    ],
    implement: (title) => [
      `Choose the rendering mode per route, not for the whole app: ${title} is a route-level decision.`,
      "Keep data fetching on the server and pass serializable props into small client islands.",
      "Set cache and revalidation policy explicitly for every server-rendered route.",
      "Add loading and error boundaries around slow data so a failure does not blank the page.",
      "Measure LCP, INP, and TTFB on a throttled mid-range phone before and after the change.",
    ],
    bottlenecks: () => [
      "Hydration cost grows with the client component tree, not the HTML size.",
      "A large shared bundle delays interactivity on slow networks.",
      "Server render CPU and data waterfalls dominate TTFB.",
      "Personalized data prevents shared caching and forces per-request renders.",
    ],
    pros: [
      "Content is visible before JavaScript runs",
      "Better SEO and first-paint on slow devices",
      "Server data access avoids client waterfalls",
    ],
    cons: [
      "Hydration adds browser CPU and can delay INP",
      "Server and client can disagree, causing mismatches",
      "Per-request rendering needs caching and capacity",
    ],
    metrics: ["LCP and TTFB per route", "INP and hydration duration", "JS bytes shipped to the client", "Cache hit ratio at the edge"],
    mistakes: [
      "Marking a whole page as a client component for one widget",
      "Reading browser APIs during server render",
      "Assuming SSR fixes INP without measuring hydration",
      "Caching personalized output in a shared cache",
    ],
  },
  performance: {
    works: () => [
      "Navigation starts with DNS, TLS, and the first byte from the server.",
      "The browser parses HTML and discovers the resources that determine the largest paint.",
      "JavaScript downloads, executes, and hydrates, which determines when interactions respond.",
      "Layout shifts settle as fonts, images, and late content arrive.",
    ],
    implement: (title) => [
      `Record a baseline for ${title} on a real device profile before changing code.`,
      "Set a budget for bytes, requests, and the core metric you are protecting.",
      "Fix the largest contributor first, then re-measure instead of stacking optimizations.",
      "Move non-critical work off the initial path: lazy loading, code splitting, deferral.",
      "Track real-user metrics after release; lab scores alone miss field conditions.",
    ],
    bottlenecks: () => [
      "Main-thread work from JavaScript and hydration",
      "Unoptimized images, fonts, and third-party tags",
      "Request waterfalls and late-discovered resources",
      "Layout shifts from content inserted without dimensions",
    ],
    pros: ["Directly improves user-perceived speed", "Reduces bandwidth and infrastructure cost", "Measurable with field data"],
    cons: ["Budgets can conflict with feature scope", "Optimizations can add complexity", "Lab and field results often diverge"],
    metrics: ["LCP, INP, CLS, TTFB at p75", "Bytes and requests per route", "Long tasks and main-thread time", "Third-party script cost"],
    mistakes: [
      "Optimizing a metric that is already healthy",
      "Testing only on a fast laptop",
      "Shipping a large dependency for one helper",
      "Ignoring third-party scripts in the budget",
    ],
  },
  networking: {
    works: () => [
      "The client resolves the host, opens a TLS connection, and sends the request.",
      "An edge or CDN may answer directly from cache before the origin is involved.",
      "The origin validates the request, applies policy, and returns a typed response.",
      "The client retries, caches, or renders based on status, headers, and payload.",
    ],
    implement: (title) => [
      `Define the contract for ${title}: method, path, status codes, error envelope, and pagination.`,
      "Choose caching and retry policy per endpoint, including idempotency for writes.",
      "Add request timeouts, a retry budget with backoff and jitter, and cancellation.",
      "Instrument request count, latency, and error rate by endpoint and client.",
      "Test the degraded path: slow origin, partial response, and rate limit.",
    ],
    bottlenecks: () => [
      "Round-trip time and connection setup on far-away clients",
      "Request waterfalls and over-fetching",
      "Payload size and missing compression",
      "Connection limits and head-of-line blocking",
    ],
    pros: ["A clear contract decouples client and server", "Caching at the edge cuts latency", "Typed errors make failures recoverable"],
    cons: ["Versioning and compatibility become ongoing work", "Retries can amplify an outage", "Caching introduces staleness"],
    metrics: ["TTFB and total request time", "Error rate by status class", "Retry and timeout counts", "Cache hit ratio"],
    mistakes: [
      "Retrying non-idempotent writes without a key",
      "Returning 200 with an error body",
      "Caching authenticated responses in a shared cache",
      "No timeout on the client",
    ],
  },
  caching: {
    works: () => [
      "A read checks the nearest cache: browser, then CDN, then application cache.",
      "On a miss, the application loads from the source of truth and populates the cache with a TTL.",
      "A write updates the database and invalidates or updates the cached entry.",
      "Eviction and TTL keep memory bounded while refresh policy controls staleness.",
    ],
    implement: (title) => [
      `Design the cache key for ${title} first; include tenant, locale, and version where they change the result.`,
      "Pick a TTL from how stale the data may be, not from how long it took to compute.",
      "Add stampede protection: request coalescing, jittered TTLs, or a short lock.",
      "Define invalidation on write and test the race between commit and invalidation.",
      "Monitor hit ratio and miss latency before and after enabling the cache.",
    ],
    bottlenecks: () => [
      "Hot keys concentrate load on one shard",
      "Stampedes hit the database when a popular key expires",
      "Memory pressure causes early eviction and more misses",
      "Stale reads after a write that did not invalidate",
    ],
    pros: ["Cuts read latency and database load", "Absorbs traffic spikes", "Cheap to add for read-heavy paths"],
    cons: ["Adds a coherence problem", "Invalidation is easy to get wrong", "Memory and eviction need tuning"],
    metrics: ["Hit ratio by key space", "Miss latency and origin load", "Evictions and memory usage", "Staleness and invalidation lag"],
    mistakes: [
      "Caching per-user data under a shared key",
      "Setting one TTL for every key",
      "Invalidating before the write commits",
      "Treating the cache as durable storage",
    ],
  },
  security: {
    works: () => [
      "Traffic crosses a trust boundary at the edge, where TLS and abuse controls apply.",
      "The application authenticates the caller and authorizes every protected action server-side.",
      "Input is validated at the boundary and output is encoded for its destination.",
      "Security-relevant events are logged and audited without leaking secrets.",
    ],
    implement: (title) => [
      `Threat-model ${title}: who can call it, what they control, and what they gain if it fails.`,
      "Validate and constrain input at the boundary; never trust client checks.",
      "Enforce authorization next to the data, not only in the UI or gateway.",
      "Add security headers, rate limits, and safe defaults, then test the bypass cases.",
      "Log denials and rotate secrets and keys on a schedule.",
    ],
    bottlenecks: () => [
      "Token verification and key rotation on the hot path",
      "Extra round trips to an identity provider",
      "Rate limiting state shared across regions",
      "Audit logging volume during an incident",
    ],
    pros: ["Blocks a class of attacks centrally", "Creates an auditable boundary", "Reduces per-service security work"],
    cons: ["Adds latency and operational steps", "Misconfiguration can lock out users", "Key and policy management is ongoing"],
    metrics: ["Auth and authorization failure rate", "Blocked and rate-limited requests", "Token verification latency", "Secret and certificate age"],
    mistakes: [
      "Checking permissions only in the client",
      "Trusting a decoded token without verifying it",
      "Logging tokens or secrets",
      "Allowing a permissive CORS or CSP fallback",
    ],
  },
  database: {
    works: () => [
      "The application checks out a connection from a bounded pool.",
      "The planner chooses an access path using statistics and available indexes.",
      "The executor reads index pages and table rows, then applies filters and joins.",
      "Writes go through the write-ahead log before pages are flushed, enabling recovery.",
    ],
    implement: (title) => [
      `Model the data for ${title} first: keys, constraints, and the queries that must be fast.`,
      "Add the smallest index that serves the real predicates, then read the plan.",
      "Run EXPLAIN ANALYZE with production-like volume, not a nearly empty table.",
      "Load-test the write path and the pool; watch locks and replication lag.",
      "Ship migrations with a rollback plan and a backfill that can resume.",
    ],
    bottlenecks: () => [
      "Missing or unused indexes forcing sequential scans",
      "Lock contention and long transactions",
      "Connection pool exhaustion under concurrency",
      "Replication lag turning reads stale",
    ],
    pros: ["Durable, queryable source of truth", "Constraints protect invariants", "Mature tooling for recovery"],
    cons: ["Schema changes require coordination", "Scaling writes is hard", "Bad plans degrade silently"],
    metrics: ["Query p95 and slow-query count", "Lock waits and deadlocks", "Connections in use vs pool size", "Replication lag and disk growth"],
    mistakes: [
      "Adding indexes without checking the write cost",
      "Testing queries on tiny datasets",
      "Holding a transaction open across a network call",
      "Ignoring the plan because the query 'looks simple'",
    ],
  },
  microservices: {
    works: () => [
      "The gateway routes a request to the owning service and enforces edge policy.",
      "The service commits its own data and publishes an event instead of writing another service's tables.",
      "A broker delivers the event; consumers process it idempotently and acknowledge it.",
      "Tracing follows the correlation id across services, queues, and databases.",
    ],
    implement: (title) => [
      `Draw the boundary for ${title}: which service owns the data and which events leave it.`,
      "Define versioned events and keep consumers backward-compatible.",
      "Make handlers idempotent, add a dead-letter queue, and bound retries.",
      "Add timeouts, circuit breakers, and per-dependency metrics.",
      "Prove the flow with a contract test and a failure drill.",
    ],
    bottlenecks: () => [
      "Every extra hop adds latency and partial failure",
      "Duplicate delivery without idempotent consumers",
      "Consumer lag and backlog growth",
      "Schema drift between producers and consumers",
    ],
    pros: ["Independent deploy and scaling per service", "Isolated failure domains", "Clear data ownership"],
    cons: ["Distributed debugging and tracing cost", "Eventual consistency in the product", "More moving parts to operate"],
    metrics: ["Per-service error rate and p95", "Consumer lag and DLQ depth", "Cross-service trace latency", "Retry and circuit-breaker counts"],
    mistakes: [
      "Sharing a database between services",
      "Publishing events before the transaction commits",
      "Assuming exactly-once delivery",
      "No dead-letter queue",
    ],
  },
  commands: {
    works: (title) => [
      `You invoke ${title} from a shell with a specific working directory and user.`,
      "The command resolves its target: files, a process, a container, or a cluster resource.",
      "It applies the change or prints a result, and may emit warnings or a non-zero exit code.",
      "You verify the effect, record what changed, and keep a rollback path.",
    ],
    implement: (title) => [
      `Read the help for ${title} and identify the flags that change scope or delete data.`,
      "Run a read-only or dry-run form first and confirm you are on the intended environment.",
      "Snapshot or back up the target when the operation is destructive.",
      "Run the command, capture the exit code and output, and verify the result.",
      "Document the command and its rollback next to the runbook.",
    ],
    bottlenecks: () => [
      "Blast radius: one flag can affect an entire cluster",
      "Permissions: sudo or cluster-admin turns a typo into an outage",
      "Locks and contention while the command holds resources",
      "No dry run on destructive operations",
    ],
    pros: ["Fast, repeatable, scriptable", "Available on every host", "Easy to compose with pipes"],
    cons: ["Irreversible when misapplied", "Flags differ across versions", "No built-in audit unless you add one"],
    metrics: ["Exit code and error output", "Objects or rows affected", "Duration and resource usage", "Rollback success"],
    mistakes: [
      "Running a destructive command before confirming the context",
      "Copying a command without reading its flags",
      "Ignoring a non-zero exit code",
      "No backup before a migration or prune",
    ],
  },
  scenario: {
    works: () => [
      "An alert fires on a symptom such as latency, error rate, or queue depth.",
      "The on-call triage separates the symptom from the cause using dashboards and recent changes.",
      "Evidence from logs, metrics, and traces narrows the failing component.",
      "An immediate mitigation restores service; a durable fix removes the cause.",
      "A postmortem records detection, mitigation, and prevention with owners.",
    ],
    implement: () => [
      "Write the runbook for the alert: first query, first dashboard, first rollback.",
      "Capture evidence before changing anything, so the cause is not erased.",
      "Apply the smallest mitigation that restores service, then verify with the same metric.",
      "Schedule the durable fix and a test that fails if the scenario returns.",
      "Record timeline, impact, and action items in the postmortem.",
    ],
    bottlenecks: () => [
      "Noisy alerts hide the real signal",
      "Missing traces make the failing hop invisible",
      "Unclear ownership delays the fix",
      "Manual steps under pressure cause mistakes",
    ],
    pros: ["Turns an incident into a repeatable procedure", "Improves detection and response time", "Prevents recurrence with tests"],
    cons: ["Runbooks go stale", "Alerts can be over-tuned or ignored", "Postmortems without owners change nothing"],
    metrics: ["Time to detect and time to mitigate", "Error-budget burn", "Alert precision", "Recurrence rate"],
    mistakes: [
      "Changing production before capturing evidence",
      "Fixing the symptom and skipping prevention",
      "Alerting on causes instead of user-visible symptoms",
      "No owner or deadline on action items",
    ],
  },
  design: {
    works: () => [
      "Requirements define the read and write paths, the consistency needed, and the scale target.",
      "Capacity math turns users and payloads into requests per second, storage, and bandwidth.",
      "The API and data model fix the contract and the ownership boundary.",
      "Components are placed by responsibility: gateway, services, cache, primary, replicas, queue, workers.",
      "Failure analysis and trade-offs close the loop before implementation.",
    ],
    implement: () => [
      "Clarify functional and non-functional requirements, then write the estimates down.",
      "Define the core API and data model before drawing components.",
      "Draw the read path and the write path separately; they have different bottlenecks.",
      "Name the failure modes: dependency down, hot shard, queue backlog, region outage.",
      "State the trade-offs and the alternatives you rejected.",
    ],
    bottlenecks: () => [
      "A single primary database capping writes",
      "Hot shards or hot keys concentrating traffic",
      "Queue backlog and consumer lag under spikes",
      "Cross-region latency and consistency",
    ],
    pros: ["Explicit requirements and capacity targets", "Clear ownership and data flow", "Failure modes designed in advance"],
    cons: ["Estimates are easy to get wrong", "More components mean more operations", "Premature scaling adds cost"],
    metrics: ["p95 latency per path", "Saturation of each tier", "Queue depth and lag", "Cost per request"],
    mistakes: [
      "Designing components before requirements",
      "Ignoring the write path",
      "Assuming infinite database connections",
      "No plan for the first bottleneck",
    ],
  },
};

function diagramFor(profile: Profile, title: string): string {
  const label = mermaidLabel(title);
  const text = title.toLowerCase();

  if (text.includes("shard") || text.includes("partition")) {
    return `flowchart LR
  App --> Router["Shard router"]
  Router -->|hash key| S1[(Shard 1)]
  Router --> S2[(Shard 2)]
  Router --> S3[(Shard 3)]
  S1 --> Q["Cross-shard query"]
  S2 --> Q
  S3 --> Q`;
  }
  if (text.includes("replic")) {
    return `flowchart LR
  App -->|writes| Primary[(Primary)]
  Primary -->|WAL| R1[(Replica 1)]
  Primary -->|WAL| R2[(Replica 2)]
  App -->|reads| R1
  App -->|reads| R2`;
  }
  if (text.includes("bloom")) {
    return `flowchart LR
  Key --> Filter["Bloom filter: ${label}"]
  Filter -->|possibly present| DB[(Database)]
  Filter -->|definitely absent| Miss["Return not found"]`;
  }
  if (text.includes("consistent hashing")) {
    return `flowchart LR
  Key --> Hash["Hash ring"]
  Hash --> N1["Node A arc"]
  Hash --> N2["Node B arc"]
  Hash --> N3["Node C arc"]
  N1 --> Store[(Keys)]
  N2 --> Store
  N3 --> Store`;
  }
  if (text.includes("rate limit") || text.includes("throttl")) {
    return `flowchart LR
  Client --> Limiter["Token bucket: ${label}"]
  Limiter --> Redis[(Redis counter)]
  Limiter -->|allowed| Service["Service"]
  Limiter -->|empty| Reject["429 + Retry-After"]`;
  }
  if (text.includes("queue") || text.includes("messag")) {
    return `flowchart LR
  Producer --> Queue[[Queue: ${label}]]
  Queue --> C1["Consumer 1"]
  Queue --> C2["Consumer 2"]
  C1 -->|failure| DLQ[[Dead-letter queue]]
  C2 -->|ack| Done["Processed"]`;
  }
  if (text.includes("api gateway")) {
    return `flowchart LR
  Client --> Gateway["API gateway: ${label}"]
  Gateway --> Auth["Auth / rate limit"]
  Auth --> A["Service A"]
  Auth --> B["Service B"]
  Gateway --> Logs[(Logs and metrics)]`;
  }
  if (text.includes("idempoten")) {
    return `flowchart LR
  Client -->|key| API["API"]
  API --> Store[(Idempotency store)]
  Store -->|new| Handler["Execute once"]
  Store -->|seen| Replay["Replay stored response"]`;
  }
  if (text.includes("cap theorem") || text.includes("consistency model")) {
    return `flowchart LR
  Partition["Network partition"] --> CP["CP: reject some requests"]
  Partition --> AP["AP: serve stale reads"]
  CP --> Recover["Reconcile after heal"]
  AP --> Recover`;
  }
  if (text.includes("distributed transaction")) {
    return `flowchart LR
  Tx["Saga or 2PC"] --> A["Service A commits"]
  Tx --> B["Service B commits"]
  B -->|failure| Comp["Compensate A"]`;
  }
  if (text.includes("load balanc")) {
    return `flowchart LR
  Client --> LB["Load balancer"]
  LB --> S1["Backend 1"]
  LB --> S2["Backend 2"]
  LB --> S3["Backend 3"]
  LB --> HC["Health checks"]`;
  }
  if (text.includes("indexing") || text.includes("indexes")) {
    return `flowchart LR
  Query --> Planner["Query planner"]
  Planner --> BTree[(B-tree index)]
  BTree --> Rows["Matching rows"]
  Planner --> Scan["Sequential scan fallback"]`;
  }
  if (text.includes("proxy")) {
    return `flowchart LR
  Client -->|forward proxy| Internet
  Internet -->|reverse proxy| Origin["Origin: ${label}"]`;
  }
  if (text.includes("heartbeat") || text.includes("health check")) {
    return `flowchart LR
  Monitor -->|probe| App["App instance"]
  App -->|200| Ready["Kept in rotation"]
  App -->|timeout| Remove["Removed from rotation"]`;
  }
  if (text.includes("monolith") || text.includes("microservice")) {
    return `flowchart LR
  M["Modular monolith"] --> DB1[(One database)]
  A["Service A"] --> DB2[(DB A)]
  B["Service B"] --> DB3[(DB B)]
  A <-->|events| B`;
  }
  if (text.includes("sql") || text.includes("nosql")) {
    return `flowchart LR
  SQL["SQL: normalized tables"] --> Join["Joins at read time"]
  Doc["Document store"] --> Embed["Aggregate embedded"]
  Join --> Result["Result"]
  Embed --> Result`;
  }
  if (text.includes("vertical") || text.includes("horizontal")) {
    return `flowchart LR
  V["Vertical: bigger host"] --> V1["CPU / RAM / disk"]
  H["Horizontal: more hosts"] --> H1["Replica 1"]
  H --> H2["Replica 2"]`;
  }
  if (text.includes("cache") || text.includes("cdn")) {
    return `flowchart LR
  Client --> Browser[(Browser cache)]
  Browser --> CDN[(CDN cache)]
  CDN --> App["Application: ${label}"]
  App --> Redis[(Redis)]
  Redis --> DB[(Database)]`;
  }

  switch (profile) {
    case "rendering":
      return `flowchart LR
  Request --> Server["Server render"]
  Server --> HTML["HTML + payload"]
  HTML --> Browser["Browser parse"]
  Browser --> Hydrate["Hydrate ${label}"]
  Hydrate --> Paint["Paint and interact"]`;
    case "performance":
      return `flowchart LR
  Nav["Navigation"] --> TTFB["TTFB"]
  TTFB --> HTML["HTML"]
  HTML --> LCP["LCP resource"]
  LCP --> JS["JS + hydration"]
  JS --> INP["INP interaction"]
  INP --> CLS["CLS layout"]`;
    case "networking":
      return `flowchart LR
  Client --> DNS["DNS"]
  DNS --> TLS["TLS"]
  TLS --> Edge["CDN / edge"]
  Edge --> Origin["Origin: ${label}"]
  Origin --> Data[(Data)]`;
    case "caching":
      return `flowchart LR
  Client --> Browser[(Browser cache)]
  Browser --> CDN[(CDN cache)]
  CDN --> App["Application"]
  App --> Redis[(Redis)]
  Redis --> DB[(Database)]`;
    case "security":
      return `flowchart LR
  Client --> Edge["TLS / WAF"]
  Edge --> App["App: ${label}"]
  App --> Auth["Authn / authz"]
  Auth --> Data[(Sensitive data)]
  App --> Audit[(Audit log)]`;
    case "database":
      return `flowchart LR
  App --> Pool["Connection pool"]
  Pool --> Planner["Query planner"]
  Planner --> Index[(Index)]
  Planner --> Heap[(Table heap)]
  Index --> Result["Rows"]
  Heap --> Result`;
    case "microservices":
      return `flowchart LR
  Gateway["API gateway"] --> A["Service A"]
  A --> DB1[(Own database)]
  A --> Broker[[Event broker]]
  Broker --> B["Service B: ${label}"]
  B --> DB2[(Own database)]`;
    case "commands":
      return `flowchart LR
  Shell --> Command["${label}"]
  Command --> Target["Files / process / cluster"]
  Target --> Effect["Effect"]
  Effect --> Verify["Verify and roll back"]`;
    case "scenario":
      return `flowchart LR
  Alert["Alert: symptom"] --> Triage["Diagnose"]
  Triage --> Evidence["Logs / metrics / traces"]
  Evidence --> Fix["Immediate fix"]
  Fix --> Prevent["Prevent recurrence"]
  Prevent --> Monitor["Monitor"]`;
    case "design":
      return `flowchart LR
  Client --> Gateway["API gateway"]
  Gateway --> Service["${label}"]
  Service --> Cache[(Cache)]
  Service --> DB[(Primary DB)]
  DB --> Replica[(Read replica)]
  Service --> Queue[[Queue]]
  Queue --> Worker["Worker"]`;
    default:
      return `flowchart LR
  Client --> Edge["CDN / WAF"]
  Edge --> Gateway["API gateway"]
  Gateway --> Service["${label}"]
  Service --> Cache[(Cache)]
  Service --> DB[(Primary DB)]
  Service --> Queue[[Queue]]
  Queue --> Worker["Worker"]`;
  }
}

function captionFor(profile: Profile, title: string): string {
  switch (profile) {
    case "rendering":
      return `Where ${title} sits in the render-to-interaction pipeline.`;
    case "performance":
      return `The path each core metric measures for ${title}.`;
    case "networking":
      return `How a request reaches ${title} through DNS, TLS, and the edge.`;
    case "caching":
      return `Cache layers around ${title} and the path back to the database.`;
    case "security":
      return `The trust boundary ${title} enforces.`;
    case "database":
      return `How ${title} moves through the pool, planner, and storage.`;
    case "microservices":
      return `How ${title} passes between services through an event broker.`;
    case "commands":
      return `What ${title} changes and how to verify it.`;
    case "scenario":
      return `The incident loop this scenario follows.`;
    case "design":
      return `The production topology ${title} is designed into.`;
    default:
      return `Where ${title} sits in a production request path.`;
  }
}

export function TopicStudyBrief({
  topic,
  occurrences,
  related,
  authored,
}: {
  topic: StudyBriefTopic;
  occurrences: StudyBriefOccurrence[];
  related: StudyBriefRelated[];
  authored?: {
    description?: string;
    mechanism?: string;
    example?: string;
  };
}) {
  const { i18n } = useTranslation();
  const hydrated = useHydrated();
  const isBn = hydrated && i18n.resolvedLanguage === "bn";

  const trackTitles = uniqueStrings(occurrences.map(({ trackTitle }) => trackTitle));
  const contexts = uniqueStrings(occurrences.map(({ sectionTitle }) => sectionTitle));
  const prompts = uniqueStrings(occurrences.map(({ prompt }) => prompt));
  const commands = uniqueStrings(occurrences.map(({ command }) => command));
  const symptoms = uniqueStrings(occurrences.map(({ symptom }) => symptom));
  const fixes = uniqueStrings(occurrences.map(({ fix }) => fix));
  const children = uniqueStrings(occurrences.flatMap(({ childLabels }) => childLabels));
  const kind = KIND_LABELS[topic.kinds[0] ?? "concept"] ?? "topic";
  const profile = detectProfile(contexts, topic.kinds);
  const content = PROFILE_CONTENT[profile];
  const summary = topic.summary?.trim();
  const hasSummary =
    Boolean(summary) &&
    summary !== topic.title &&
    summary!.length >= 24 &&
    !summary!.endsWith("?");

  const description =
    authored?.description ||
    (hasSummary
      ? summary!
      : isBn
        ? `${topic.title} হলো ${contexts.join(", ") || "outline"}-এর একটি ${kind}। নিচে mechanism, production flow, implementation, bottlenecks এবং trade-offs দেওয়া আছে।`
        : `${topic.title} is a ${kind} in ${contexts.join(", ") || "the outline"}. The sections below cover the mechanism, a production flow, how to implement it, its bottlenecks, and its trade-offs.`);

  const mechanism = authored?.mechanism;
  const works = mechanism ? [mechanism] : content.works(topic.title);

  const example =
    authored?.example ||
    (symptoms.length || fixes.length
      ? `During an incident, the team sees ${symptoms[0] ?? "the symptom"} in a ${contexts[0] ?? "production"} system. They capture logs and metrics, apply the fix${fixes[0] ? ` (${fixes[0]})` : ""}, and verify the same metric recovers before closing the incident.`
      : `A team running ${contexts[0] ?? "this area"} in production sees the failure mode ${topic.title} addresses during a traffic spike. They reproduce it in staging, change only this variable, and compare the same metric before and after. The change ships behind a flag and stays only if it survives a rollback drill.`);

  const connectionTitles = [...related.map((item) => item.title), ...children].slice(0, 4);
  const diagramCode = diagramFor(profile, topic.title);
  const diagramId = `topic-map-${topic.slug}`;
  const articleId = `topic-guide-${topic.slug}`;
  const diagramCaption = captionFor(profile, topic.title);
  const framework = isBn ? ANSWER_FRAMEWORK_BN : ANSWER_FRAMEWORK;

  return (
    <section
      id={articleId}
      data-no-translate
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Study guide</h2>
          <p className="mt-0.5 text-xs leading-5 text-muted">
            {isBn
              ? `Outline context এবং ${topic.promptCount}টি study prompt থেকে generated।`
              : `Generated from the outline context and ${topic.promptCount} study prompts.`}
          </p>
        </div>
        <Badge tone="info">
          {isBn
            ? `Generated · ${topic.promptCount}টি answer`
            : `Generated · ${topic.promptCount} ${
                topic.promptCount === 1 ? "answer" : "answers"
              }`}
        </Badge>
      </div>

      <div className="space-y-6 px-4 py-5 text-sm leading-6 text-muted">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "বর্ণনা" : "Description"}
          </h3>
          <p className="mt-2">{description}</p>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "কীভাবে কাজ করে" : "How it works"}
          </h3>
          {works.length === 1 ? (
            <p className="mt-2 whitespace-pre-line">{works[0]}</p>
          ) : (
            <ol className="mt-2 list-decimal space-y-1.5 pl-5">
              {works.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "বাস্তব উদাহরণ" : "Real-world example"}
          </h3>
          <p className="mt-2 whitespace-pre-line">{example}</p>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "কীভাবে implement করবেন" : "How to implement it"}
          </h3>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5">
            {content.implement(topic.title).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "প্রোডাকশন ফ্লো" : "Production flow"}
          </h3>
          <div className="lesson-article mt-2">
            <figure
              data-mermaid-id={diagramId}
              className="mermaid-block"
              aria-label={diagramCaption}
            >
              <div className="mermaid-render">
                <pre className="mermaid-fallback">{diagramCode}</pre>
              </div>
              <figcaption>{diagramCaption}</figcaption>
            </figure>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "Bottlenecks" : "Bottlenecks"}
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            {content.bottlenecks(topic.title).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "Trade-offs: pros ও cons" : "Trade-offs: pros and cons"}
          </h3>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-success/30 bg-success/10 p-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-success">
                {isBn ? "সুবিধা" : "Pros"}
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-strong">
                {content.pros.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-warning">
                {isBn ? "অসুবিধা" : "Cons"}
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-strong">
                {content.cons.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "সাধারণ ভুল" : "Common mistakes"}
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            {content.mistakes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "কোন metric দেখবেন" : "Metrics to watch"}
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            {content.metrics.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        {prompts.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              {isBn ? "Interview prompt" : "Interview prompt"}
            </h3>
            <div className="mt-2 space-y-2">
              {prompts.map((prompt) => (
                <p
                  key={prompt}
                  className="rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-foreground"
                >
                  {prompt}
                </p>
              ))}
            </div>
          </div>
        ) : null}

        {symptoms.length || fixes.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {symptoms.length ? (
              <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-warning">
                  {isBn ? "লক্ষণ" : "Symptom"}
                </p>
                <p className="mt-1 text-muted-strong">{symptoms.join(" ")}</p>
              </div>
            ) : null}
            {fixes.length ? (
              <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-success">
                  {isBn ? "সমাধান" : "Fix"}
                </p>
                <p className="mt-1 text-muted-strong">{fixes.join(" ")}</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {commands.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              {isBn ? "Command" : "Command"}
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-background/60 p-3 font-mono text-xs leading-5 text-foreground">
              <code>{commands.join("\n")}</code>
            </pre>
          </div>
        ) : null}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "একটি strong answer-এ যা থাকা উচিত" : "What a strong answer covers"}
          </h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {framework.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
            {isBn ? "যেখানে আছে" : "Appears in"}
          </h3>
          <ul className="mt-2 space-y-2">
            {occurrences.map((occurrence) => (
              <li
                key={occurrence.itemId}
                className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
              >
                <Link
                  href={sectionHref(occurrence.trackSlug, occurrence.sectionAnchor)}
                  className="font-medium text-foreground transition-colors hover:text-accent"
                >
                  {occurrence.trackTitle}
                  <span className="px-1.5 text-muted">›</span>
                  {occurrence.sectionTitle}
                </Link>
                <span className="font-mono text-[10px] text-muted">
                  {occurrence.sourceFile}:{occurrence.sourceLine}
                </span>
              </li>
            ))}
          </ul>
          {trackTitles.length ? (
            <p className="mt-2 text-xs text-muted">Tracks: {trackTitles.join(" · ")}</p>
          ) : null}
        </div>

        {children.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              {isBn ? "Subtopics" : "Subtopics"}
            </h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {children.map((child) => (
                <span
                  key={child}
                  className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] text-muted-strong"
                >
                  {child}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {connectionTitles.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-strong">
              {isBn ? "Related topics" : "Related topics"}
            </h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {related.map((item) => (
                <Link
                  key={item.slug}
                  href={`/topics/${item.slug}`}
                  className="rounded-full border border-border bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted-strong transition-colors hover:border-accent/40 hover:text-accent"
                >
                  {item.title}
                </Link>
              ))}
            </div>
          </div>
        ) : null}

        <p className="flex items-start gap-2 rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-xs leading-5">
          <Icon name="Info" className="mt-0.5 size-3.5 shrink-0 text-accent" />
          {isBn
            ? "নিচের study sheet-এ একটি প্রশ্ন খুললে উত্তর দেখা যাবে।"
            : "Open a question in the study sheet below to reveal its answer."}
        </p>
      </div>

      <LessonInteractions
        articleId={articleId}
        diagrams={[{ id: diagramId, code: diagramCode, caption: diagramCaption }]}
      />
    </section>
  );
}
