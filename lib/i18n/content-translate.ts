"use client";

const ENDPOINT = "https://clients5.google.com/translate_a/t";
const CACHE_KEY = "interview-stack:content-translation:en-bn:v3";
const MAX_CACHE_ENTRIES = 3000;
const MAX_SEGMENT_LENGTH = 3500;
const BATCH_CHAR_LIMIT = 2600;
const BATCH_ITEM_LIMIT = 24;
const BENGALI_RE = /[\u0980-\u09FF]/;

const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "CODE",
  "PRE",
  "TEXTAREA",
  "INPUT",
  "SELECT",
  "OPTION",
  "KBD",
  "SVG",
  "PATH",
  "IMG",
  "VIDEO",
  "AUDIO",
  "CANVAS",
]);

const SKIP_ANCESTOR_SELECTOR =
  "code, pre, kbd, samp, script, style, textarea, input, select, option, svg, path, img, video, audio, canvas, [data-no-translate], .mermaid, .mermaid-block, .mermaid-render, .mermaid-fallback";

const ALL_CAPS_STOP_WORDS = new Set([
  "THE",
  "AND",
  "FOR",
  "WITH",
  "THIS",
  "THAT",
  "FROM",
  "INTO",
  "ONLY",
  "ALSO",
  "WHEN",
  "WHAT",
  "WHY",
  "HOW",
  "ARE",
  "NOT",
  "BUT",
  "YOU",
  "CAN",
  "ALL",
  "USE",
  "ITS",
  "HAS",
  "WAS",
  "WERE",
  "OUR",
  "OUT",
  "WHO",
  "HIS",
  "HER",
  "THEY",
  "THEM",
]);

const TECHNICAL_TERMS = [
  "API",
  "APIs",
  "HTTP",
  "HTTPS",
  "HTTP/2",
  "HTTP/3",
  "DNS",
  "TCP",
  "UDP",
  "TLS",
  "SSL",
  "SQL",
  "NoSQL",
  "JSON",
  "XML",
  "HTML",
  "CSS",
  "DOM",
  "URL",
  "URI",
  "REST",
  "GraphQL",
  "gRPC",
  "WebSocket",
  "WebSockets",
  "OAuth",
  "JWT",
  "CORS",
  "XSS",
  "CSRF",
  "SSR",
  "CSR",
  "ISR",
  "CDN",
  "CPU",
  "GPU",
  "RAM",
  "SSD",
  "HDD",
  "VM",
  "VPS",
  "CI/CD",
  "SLA",
  "SLO",
  "SLI",
  "QPS",
  "RPS",
  "P99",
  "P95",
  "P50",
  "TTL",
  "LRU",
  "LFU",
  "FIFO",
  "ACID",
  "BASE",
  "CAP",
  "1NF",
  "2NF",
  "3NF",
  "BCNF",
  "4NF",
  "5NF",
  "RDBMS",
  "ORM",
  "ODM",
  "SDK",
  "CLI",
  "GUI",
  "UI",
  "UX",
  "SEO",
  "WCAG",
  "ARIA",
  "i18n",
  "l10n",
  "CRUD",
  "ETag",
  "TTFB",
  "LCP",
  "CLS",
  "INP",
  "FCP",
  "TTI",
  "JavaScript",
  "TypeScript",
  "Node.js",
  "React",
  "Next.js",
  "Express",
  "NestJS",
  "PostgreSQL",
  "Postgres",
  "MongoDB",
  "Redis",
  "MySQL",
  "SQLite",
  "Docker",
  "Kubernetes",
  "Git",
  "GitHub",
  "Linux",
  "Nginx",
  "Apache",
  "Kafka",
  "RabbitMQ",
  "Elasticsearch",
  "Prisma",
  "Mongoose",
  "Jest",
  "Playwright",
  "Cypress",
  "Vite",
  "Webpack",
  "cache",
  "caches",
  "caching",
  "database",
  "databases",
  "index",
  "indexes",
  "query",
  "queries",
  "server",
  "servers",
  "client",
  "clients",
  "request",
  "requests",
  "response",
  "responses",
  "latency",
  "throughput",
  "bandwidth",
  "bottleneck",
  "bottlenecks",
  "queue",
  "queues",
  "worker",
  "workers",
  "thread",
  "threads",
  "process",
  "processes",
  "memory",
  "disk",
  "network",
  "networks",
  "protocol",
  "protocols",
  "endpoint",
  "endpoints",
  "payload",
  "transaction",
  "transactions",
  "replication",
  "sharding",
  "partition",
  "partitions",
  "consistency",
  "availability",
  "durability",
  "idempotency",
  "idempotent",
  "race condition",
  "deadlock",
  "backpressure",
  "rate limit",
  "rate limiting",
  "load balancer",
  "load balancing",
  "microservice",
  "microservices",
  "monolith",
  "container",
  "containers",
  "deployment",
  "deployments",
  "pipeline",
  "pipelines",
  "observability",
  "logging",
  "monitoring",
  "metrics",
  "tracing",
  "authentication",
  "authorization",
  "session",
  "sessions",
  "token",
  "tokens",
  "cookie",
  "cookies",
  "encryption",
  "hashing",
  "salt",
  "trade-off",
  "trade-offs",
  "tradeoff",
  "tradeoffs",
  "failure mode",
  "failure modes",
  "root cause",
  "rollback",
  "circuit breaker",
  "exponential backoff",
  "retry",
  "retries",
  "webhook",
  "webhooks",
  "schema",
  "schemas",
  "migration",
  "migrations",
  "N+1",
  "N+1 query",
  "connection pool",
  "connection pooling",
  "thread pool",
  "event loop",
  "garbage collection",
  "heap",
  "stack",
  "binary tree",
  "hash map",
  "hash table",
  "linked list",
  "array",
  "arrays",
  "string",
  "strings",
  "boolean",
  "integer",
  "float",
  "bigint",
  "null",
  "undefined",
  "async",
  "await",
  "promise",
  "promises",
  "callback",
  "callbacks",
  "closure",
  "closures",
  "hoisting",
  "prototype",
  "prototypes",
  "module",
  "modules",
  "import",
  "exports",
  "component",
  "components",
  "props",
  "state",
  "hook",
  "hooks",
  "render",
  "rendering",
  "hydration",
  "virtual DOM",
  "bundle",
  "bundler",
  "tree shaking",
  "lazy loading",
  "code splitting",
  "memoization",
  "memoize",
  "debounce",
  "throttle",
  "polling",
  "long polling",
  "server-sent events",
  "SSE",
  "service worker",
  "localStorage",
  "sessionStorage",
  "IndexedDB",
  "access token",
  "refresh token",
  "RBAC",
  "ABAC",
  "ACL",
  "DDoS",
  "WAF",
  "VPN",
  "VPC",
  "subnet",
  "availability zone",
  "region",
  "replica",
  "replicas",
  "primary",
  "secondary",
  "failover",
  "leader election",
  "consensus",
  "Raft",
  "Paxos",
  "two-phase commit",
  "saga",
  "outbox",
  "event sourcing",
  "CQRS",
  "message broker",
  "pub/sub",
  "producer",
  "consumer",
  "topic",
  "offset",
  "consumer group",
  "batch",
  "batching",
  "ms",
  "GB",
  "MB",
  "KB",
  "TB",
  "px",
  "rem",
  "req/s",
  "primary key",
  "foreign key",
  "unique constraint",
  "check constraint",
  "normal form",
  "normal forms",
  "normalization",
  "denormalization",
  "normalize",
  "normalized",
  "denormalize",
  "denormalized",
  "relational",
  "modeling",
  "entity",
  "entities",
  "relationship",
  "relationships",
  "cardinality",
  "join",
  "joins",
  "inner join",
  "left join",
  "right join",
  "full join",
  "table",
  "tables",
  "row",
  "rows",
  "column",
  "columns",
  "record",
  "records",
  "tuple",
  "tuples",
  "attribute",
  "attributes",
  "constraint",
  "constraints",
  "unique",
  "check",
  "foreign",
  "key",
  "keys",
  "query planner",
  "query plan",
  "index scan",
  "sequential scan",
  "full table scan",
  "write amplification",
  "read amplification",
  "prepared statement",
  "stored procedure",
  "trigger",
  "view",
  "materialized view",
  "isolation level",
  "MVCC",
  "vacuum",
  "autovacuum",
  "WAL",
  "B-tree",
  "B+ tree",
  "GIN",
  "GiST",
  "BRIN",
];

const textOriginals = new WeakMap<Text, string>();
let translationCache: Record<string, string> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeKey(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function loadCache(): Record<string, string> {
  if (translationCache) return translationCache;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    translationCache =
      parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    translationCache = {};
  }
  return translationCache;
}

function scheduleCacheSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const cache = loadCache();
      const keys = Object.keys(cache);
      if (keys.length > MAX_CACHE_ENTRIES) {
        for (const key of keys.slice(0, keys.length - MAX_CACHE_ENTRIES)) {
          delete cache[key];
        }
      }
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Caching is best-effort.
    }
  }, 800);
}

function getCached(source: string): string | undefined {
  return loadCache()[source];
}

function setCached(source: string, translation: string) {
  const cache = loadCache();
  cache[source] = translation;
  scheduleCacheSave();
}

function extractAutomaticTerms(text: string): string[] {
  const terms: string[] = [];
  const add = (value: string | undefined) => {
    if (!value) return;
    const term = value.trim();
    if (term.length < 2) return;
    if (ALL_CAPS_STOP_WORDS.has(term)) return;
    terms.push(term);
  };

  for (const match of text.match(/\b[A-Z][A-Z0-9+#.]{1,}\b/g) ?? []) add(match);
  for (const match of text.match(/\b[a-z]+[A-Z][A-Za-z0-9]*\b/g) ?? []) add(match);
  for (const match of text.match(/\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+\b/g) ?? []) {
    add(match);
  }
  for (const match of text.match(/\b[a-zA-Z][a-zA-Z0-9]*_[a-zA-Z0-9_]+\b/g) ?? []) {
    add(match);
  }
  for (const match of text.match(/\b[a-zA-Z_$][\w$]*\([^)]*\)/g) ?? []) add(match);

  return terms;
}

export function protectTechnicalTerms(text: string): { text: string; terms: string[] } {
  const terms: string[] = [];
  let output = text;
  const candidates = [
    ...new Set([...TECHNICAL_TERMS, ...extractAutomaticTerms(text)]),
  ].sort((a, b) => b.length - a.length);

  for (const term of candidates) {
    if (!term) continue;
    const pattern = new RegExp(
      `(^|[^A-Za-z0-9_$])(${escapeRegExp(term)})(?=$|[^A-Za-z0-9_$])`,
      "gi"
    );
    output = output.replace(
      pattern,
      (_match, prefix: string, matched: string) => {
        const token = `__T${terms.length}__`;
        terms.push(matched);
        return `${prefix}${token}`;
      }
    );
  }

  return { text: output, terms };
}

export function restoreTechnicalTerms(text: string, terms: string[]): string | null {
  if (!terms.length) return text;
  const found = new Set<number>();
  const restored = text.replace(/__T(\d+)__/g, (_match, index: string) => {
    const position = Number(index);
    const term = terms[position];
    if (term === undefined) return "";
    found.add(position);
    return term;
  });
  return found.size === terms.length ? restored : null;
}

function hasTranslatableText(text: string): boolean {
  const withoutTokens = text.replace(/__T\d+__/g, "");
  return (withoutTokens.match(/[A-Za-z]/g) ?? []).length >= 2;
}

function splitLongText(text: string, maxLength: number): string[] {
  if (text.length <= maxLength) return [text];

  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [text];
  const chunks: string[] = [];
  let current = "";

  const pushWords = (sentence: string) => {
    for (const word of sentence.split(/(\s+)/)) {
      if (current && current.length + word.length > maxLength) {
        chunks.push(current);
        current = "";
      }
      if (word.length > maxLength) {
        chunks.push(word.slice(0, maxLength));
        current = word.slice(maxLength);
      } else {
        current += word;
      }
    }
  };

  for (const sentence of sentences) {
    if (sentence.length > maxLength) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      pushWords(sentence);
      continue;
    }
    if (current && current.length + sentence.length > maxLength) {
      chunks.push(current);
      current = "";
    }
    current += sentence;
  }

  if (current) chunks.push(current);
  return chunks;
}

function normalizeResponse(data: unknown): string[] {
  if (!Array.isArray(data)) return [];
  return data.map((item) => {
    if (typeof item === "string") return item;
    if (Array.isArray(item)) return String(item[0] ?? "");
    if (item && typeof item === "object" && "translatedText" in item) {
      return String((item as { translatedText?: unknown }).translatedText ?? "");
    }
    return "";
  });
}

async function requestBatch(texts: string[], signal?: AbortSignal): Promise<string[]> {
  const params = new URLSearchParams({
    client: "dict-chrome-ex",
    sl: "en",
    tl: "bn",
  });
  for (const text of texts) params.append("q", text);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });

  try {
    const response = await fetch(`${ENDPOINT}?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Translation request failed: ${response.status}`);
    const data: unknown = await response.json();
    const translations = normalizeResponse(data);
    if (translations.length !== texts.length) {
      throw new Error("Translation response length mismatch");
    }
    return translations;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

async function requestBatchWithRetry(
  texts: string[],
  signal?: AbortSignal
): Promise<string[]> {
  try {
    return await requestBatch(texts, signal);
  } catch {
    if (signal?.aborted) return new Array(texts.length).fill("");
    if (texts.length > 1) {
      const midpoint = Math.ceil(texts.length / 2);
      const first = await requestBatchWithRetry(texts.slice(0, midpoint), signal);
      const second = await requestBatchWithRetry(texts.slice(midpoint), signal);
      return [...first, ...second];
    }
    await new Promise((resolve) => setTimeout(resolve, 900));
    try {
      return await requestBatch(texts, signal);
    } catch {
      const fallback = await requestMyMemory(texts[0], signal);
      return [fallback ?? ""];
    }
  }
}

async function requestMyMemory(
  text: string,
  signal?: AbortSignal
): Promise<string | null> {
  const params = new URLSearchParams({ q: text, langpair: "en|bn" });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });

  try {
    const response = await fetch(
      `https://api.mymemory.translated.net/get?${params.toString()}`,
      {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      }
    );
    if (!response.ok) return null;
    const data: unknown = await response.json();
    const translated = (
      data as { responseData?: { translatedText?: unknown } } | null
    )?.responseData?.translatedText;
    if (typeof translated !== "string") return null;
    if (translated.includes("MYMEMORY WARNING")) return null;
    return translated;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

async function translateLongText(
  text: string,
  terms: string[],
  signal?: AbortSignal
): Promise<string> {
  const chunks = splitLongText(text, MAX_SEGMENT_LENGTH);
  const translatedChunks: string[] = [];

  for (const chunk of chunks) {
    if (signal?.aborted) return text;
    const [translated] = await requestBatchWithRetry([chunk], signal);
    translatedChunks.push(translated || chunk);
    await new Promise((resolve) => setTimeout(resolve, 120));
  }

  const restored = restoreTechnicalTerms(translatedChunks.join(" "), terms);
  return restored ?? text;
}

async function translateTexts(
  texts: string[],
  signal?: AbortSignal
): Promise<(string | undefined)[]> {
  const results: (string | undefined)[] = new Array(texts.length);
  const shortJobs: {
    index: number;
    original: string;
    protectedText: string;
    terms: string[];
  }[] = [];
  const longJobs: {
    index: number;
    original: string;
    protectedText: string;
    terms: string[];
  }[] = [];

  texts.forEach((original, index) => {
    const cached = getCached(original);
    if (cached !== undefined) {
      results[index] = cached;
      return;
    }

    const { text, terms } = protectTechnicalTerms(original);
    if (!hasTranslatableText(text)) {
      results[index] = original;
      setCached(original, original);
      return;
    }

    const job = { index, original, protectedText: text, terms };
    if (text.length > MAX_SEGMENT_LENGTH) longJobs.push(job);
    else shortJobs.push(job);
  });

  let batch: typeof shortJobs = [];
  let batchChars = 0;

  const flush = async () => {
    if (!batch.length) return;
    const jobs = batch;
    batch = [];
    batchChars = 0;

    if (signal?.aborted) return;
    const translations = await requestBatchWithRetry(
      jobs.map((job) => job.protectedText),
      signal
    );
    if (signal?.aborted) return;

    jobs.forEach((job, position) => {
      const translated = translations[position];
      if (!translated) return;
      const restored = restoreTechnicalTerms(translated, job.terms);
      if (restored) {
        results[job.index] = restored;
        setCached(job.original, restored);
      }
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
  };

  for (const job of shortJobs) {
    if (batch.length && batchChars + job.protectedText.length > BATCH_CHAR_LIMIT) {
      await flush();
    }
    batch.push(job);
    batchChars += job.protectedText.length;
    if (batch.length >= BATCH_ITEM_LIMIT) await flush();
  }
  await flush();

  for (const job of longJobs) {
    if (signal?.aborted) break;
    const restored = await translateLongText(job.protectedText, job.terms, signal);
    results[job.index] = restored;
    setCached(job.original, restored);
  }

  return results;
}

function collectTextNodes(root: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(parent.tagName) || parent.closest(SKIP_ANCESTOR_SELECTOR)) {
        return NodeFilter.FILTER_REJECT;
      }
      const text = node.nodeValue?.trim() ?? "";
      if (!text || text.length < 2) return NodeFilter.FILTER_REJECT;
      if (BENGALI_RE.test(text)) return NodeFilter.FILTER_REJECT;
      if (!/[A-Za-z]/.test(text)) return NodeFilter.FILTER_REJECT;
      if (/^(https?:\/\/|mailto:)/i.test(text)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  return nodes;
}

type PlainWaiter = {
  resolve: (value: string) => void;
  reject: (error: unknown) => void;
};

const pendingPlainText = new Map<string, PlainWaiter[]>();
let plainTextTimer: ReturnType<typeof setTimeout> | null = null;

async function flushPlainTextQueue() {
  plainTextTimer = null;
  if (!pendingPlainText.size) return;

  const entries = [...pendingPlainText.entries()];
  pendingPlainText.clear();
  const keys = entries.map(([key]) => key);

  try {
    const results = await translateTexts(keys);
    entries.forEach(([key, waiters], index) => {
      const value = results[index] ?? key;
      waiters.forEach(({ resolve }) => resolve(value));
    });
  } catch (error) {
    entries.forEach(([, waiters]) => {
      waiters.forEach(({ reject }) => reject(error));
    });
  }
}

export function translatePlainText(text: string): Promise<string> {
  const key = normalizeKey(text);
  if (!key) return Promise.resolve(text);

  const cached = getCached(key);
  if (cached !== undefined) return Promise.resolve(cached);

  return new Promise((resolve, reject) => {
    const waiters = pendingPlainText.get(key) ?? [];
    waiters.push({ resolve, reject });
    pendingPlainText.set(key, waiters);

    if (!plainTextTimer) {
      plainTextTimer = setTimeout(() => {
        void flushPlainTextQueue();
      }, 50);
    }
  });
}

export function restoreContent(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    const node = current as Text;
    const original = textOriginals.get(node);
    if (original !== undefined && node.nodeValue !== original) {
      node.nodeValue = original;
    }
    current = walker.nextNode();
  }
  root.removeAttribute("data-translating");
}

export async function translateContent(
  root: HTMLElement,
  language: "en" | "bn",
  signal?: AbortSignal
): Promise<void> {
  if (language === "en") {
    restoreContent(root);
    return;
  }

  const nodes = collectTextNodes(root);
  if (!nodes.length) return;

  const jobs = nodes
    .map((node) => {
      const original = textOriginals.get(node) ?? node.nodeValue ?? "";
      if (!textOriginals.has(node)) textOriginals.set(node, original);
      return { node, original, key: normalizeKey(original) };
    })
    .filter((job) => job.key.length > 0);

  if (!jobs.length) return;

  const uniqueTexts = [...new Set(jobs.map((job) => job.key))];
  root.setAttribute("data-translating", "true");

  try {
    const translations = await translateTexts(uniqueTexts, signal);
    if (signal?.aborted) return;

    const translatedByKey = new Map<string, string>();
    uniqueTexts.forEach((text, index) => {
      const translated = translations[index];
      if (translated) translatedByKey.set(text, translated);
    });

    for (const job of jobs) {
      const translated = translatedByKey.get(job.key);
      if (!translated) continue;
      const leading = job.original.match(/^\s*/)?.[0] ?? "";
      const trailing = job.original.match(/\s*$/)?.[0] ?? "";
      job.node.nodeValue = `${leading}${translated}${trailing}`;
    }
  } finally {
    root.removeAttribute("data-translating");
  }
}
