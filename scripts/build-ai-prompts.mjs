import fs from "node:fs";
import path from "node:path";
import { renderMarkdown } from "./lib/markdown.mjs";

const ROOT = process.cwd();
const SOURCE_DIR = path.join(ROOT, "ai-prompts");
const OUT_DIR = path.join(ROOT, "content", "generated", "ai-prompts");
const OUT_FILE = path.join(OUT_DIR, "manifest.json");

const CATEGORIES = [
  {
    id: "frontend-project-guardrails",
    slug: "frontend-project-guardrails",
    label: "Frontend project guardrails",
    version: "v1",
    description:
      "Version 1 frontend project guardrails: architecture layers, folder structure, design tokens, component registry, naming, services, state, routing, testing, mocks, and review gates.",
    icon: "Layout",
    tone: "info",
    accent: "accent-sky",
    sourceDir: "frontend-project-guardrails",
    sourcePrefix: "ai-prompts/frontend-project-guardrails",
    sourcePath: "ai-prompts/frontend-project-guardrails/",
  },
  {
    id: "frontend-backend-project-guardrails",
    slug: "frontend-backend-project-guardrails",
    label: "Frontend + backend project guardrails",
    version: "v2",
    description:
      "Version 2 frontend and backend project guardrails: the 15 documentation prompts that lock the product, design, data, API, agents, security, and quality requirements before any code is written.",
    icon: "ShieldCheck",
    tone: "accent",
    accent: "accent-violet",
    sourceDir: "frontend-backend-project-guardrails",
    sourcePrefix: "ai-prompts/frontend-backend-project-guardrails",
    sourcePath: "ai-prompts/frontend-backend-project-guardrails/",
  },
  {
    id: "backend-guardrails",
    slug: "backend-guardrails",
    label: "Backend guardrails",
    description:
      "Project startup rules and regulations for backend builds: architecture layers, folder structure, database schema, module and endpoint registry, naming, services, caching, routing, testing, mocks, and review gates.",
    icon: "Server",
    tone: "success",
    accent: "accent-emerald",
    sourceDir: "backend-guardrails",
    sourcePrefix: "ai-prompts/backend-guardrails",
    sourcePath: "ai-prompts/backend-guardrails/",
  },
  {
    id: "rules",
    slug: "rules",
    label: "Agent rules",
    description:
      "Always-on and scoped rule files that keep an AI agent aligned with the repo, language, and per-area contracts.",
    icon: "ListChecks",
    tone: "info",
    accent: "accent-blue",
    sourceDir: "rules",
    sourcePrefix: "rules",
    sourcePath: "ai-prompts/rules/",
  },
  {
    id: "skills",
    slug: "skills",
    label: "Skills",
    description:
      "Reusable skill playbooks and references that guide feature-level work with a fixed step order and hard stops.",
    icon: "Sparkles",
    tone: "warning",
    accent: "accent-amber",
    sourceDir: "skills",
    sourcePrefix: "skills",
    sourcePath: "ai-prompts/skills/",
  },
  {
    id: "questions",
    slug: "ai-questions",
    label: "AI question kits",
    description:
      "Prompt kits for understanding an existing codebase, from a phase-by-phase backend walkthrough to a focused episode breakdown.",
    icon: "CircleHelp",
    tone: "success",
    accent: "accent-rose",
    sourceDir: "ai-questions",
    sourcePrefix: "ai-questions",
    sourcePath: "ai-prompts/ai-questions/",
  },
];

function slugify(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function normalizeNewlines(value) {
  return value.replace(/\r\n/g, "\n");
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return { data: {}, body: raw };

  const data = {};
  for (const line of match[1].split("\n")) {
    const field = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!field) continue;
    data[field[1]] = field[2].replace(/^["']|["']$/g, "").trim();
  }

  return { data, body: raw.slice(match[0].length) };
}

function titleFromBody(body) {
  const heading = body.match(/^#\s+(.+)$/m);
  return heading ? heading[1].trim() : "";
}

function cleanTitle(title) {
  return title.replace(/\s*\((?:note|todo|important)\s*:[^)]*\)\s*$/i, "").trim();
}

function descriptionFromBody(body) {
  let inFence = false;

  for (const line of body.split("\n")) {
    const text = line.trim();
    if (!text) continue;
    if (text.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (text.startsWith("#")) continue;
    if (text.startsWith("|")) continue;
    if (/^[-*_]{3,}$/.test(text)) continue;
    return (text.startsWith(">") ? text.replace(/^>\s?/, "") : text).slice(0, 240);
  }

  return "";
}

function prettifyFileName(fileName) {
  return fileName
    .replace(/\.md$/i, "")
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasNumericPrefix(fileName) {
  return /^\d+[._-]/.test(fileName);
}

function compareNames(nameA, nameB) {
  const readmeA = nameA.toLowerCase() === "readme.md";
  const readmeB = nameB.toLowerCase() === "readme.md";
  if (readmeA && !readmeB) return -1;
  if (!readmeA && readmeB) return 1;

  const numA = hasNumericPrefix(nameA) ? Number.parseInt(nameA, 10) : null;
  const numB = hasNumericPrefix(nameB) ? Number.parseInt(nameB, 10) : null;

  if (numA !== null && numB !== null && numA !== numB) return numA - numB;
  if (numA !== null && numB === null) return -1;
  if (numA === null && numB !== null) return 1;
  return nameA.localeCompare(nameB);
}

function relativePosix(root, file) {
  return path.relative(root, file).replace(/\\/g, "/");
}

function buildTree(rootLabel, relativePaths) {
  const root = { files: [], dirs: new Map() };

  for (const relative of relativePaths) {
    const parts = relative.split("/");
    let node = root;
    for (let index = 0; index < parts.length - 1; index += 1) {
      const part = parts[index];
      if (!node.dirs.has(part)) {
        node.dirs.set(part, { files: [], dirs: new Map() });
      }
      node = node.dirs.get(part);
    }
    node.files.push(parts[parts.length - 1]);
  }

  const lines = [rootLabel];

  function renderNode(node, prefix) {
    const entries = [
      ...node.files.map((name) => ({ type: "file", name })),
      ...Array.from(node.dirs.entries()).map(([name, child]) => ({
        type: "dir",
        name,
        child,
      })),
    ];

    entries.forEach((entry, index) => {
      const last = index === entries.length - 1;
      lines.push(`${prefix}${last ? "└── " : "├── "}${entry.name}${entry.type === "dir" ? "/" : ""}`);
      if (entry.type === "dir") {
        renderNode(entry.child, `${prefix}${last ? "    " : "│   "}`);
      }
    });
  }

  renderNode(root, "");
  return lines.join("\n");
}

function compareFiles(categoryDir) {
  return (a, b) => {
    const relA = relativePosix(categoryDir, a);
    const relB = relativePosix(categoryDir, b);
    const dirA = path.posix.dirname(relA) === "." ? "" : path.posix.dirname(relA);
    const dirB = path.posix.dirname(relB) === "." ? "" : path.posix.dirname(relB);

    if (dirA !== dirB) {
      if (!dirA) return -1;
      if (!dirB) return 1;
      return dirA.localeCompare(dirB);
    }

    return compareNames(path.posix.basename(relA), path.posix.basename(relB));
  };
}

function walkMarkdown(dir) {
  const files = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkMarkdown(full));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      files.push(full);
    }
  }

  return files;
}

const assets = [];
const categoryTrees = new Map();

for (const category of CATEGORIES) {
  const categoryDir = path.join(SOURCE_DIR, category.sourceDir);
  if (!fs.existsSync(categoryDir)) continue;

  const files = walkMarkdown(categoryDir).sort(compareFiles(categoryDir));
  const relativePaths = [];

  for (const file of files) {
    const raw = normalizeNewlines(fs.readFileSync(file, "utf8"));
    const { data, body } = parseFrontmatter(raw);
    const relative = relativePosix(categoryDir, file);
    relativePaths.push(relative);
    const dirPart = path.posix.dirname(relative);
    const fileName = path.basename(file);
    const cleanBody = body.trim();
    const rendered = await renderMarkdown(cleanBody);

    assets.push({
      id: slugify(`${category.id}-${relative}`),
      category: category.id,
      group: dirPart === "." ? null : dirPart,
      title: cleanTitle(
        data.name || data.title || titleFromBody(cleanBody) || prettifyFileName(fileName)
      ),
      description: data.description || descriptionFromBody(cleanBody),
      fileName,
      sourcePath: `${category.sourcePrefix ?? category.sourceDir}/${relative}`,
      size: Buffer.byteLength(raw, "utf8"),
      content: raw,
      body: cleanBody,
      html: rendered.html,
      diagrams: rendered.diagrams,
    });
  }

  categoryTrees.set(
    category.id,
    buildTree(category.sourcePath ?? `ai-prompts/${category.sourceDir}/`, relativePaths)
  );
}

const manifest = {
  categories: CATEGORIES.map((category) => ({
    id: category.id,
    slug: category.slug ?? category.sourceDir,
    label: category.label,
    version: category.version ?? null,
    description: category.description,
    icon: category.icon,
    tone: category.tone,
    accent: category.accent,
    sourcePath: category.sourcePath ?? `ai-prompts/${category.sourceDir}/`,
    tree: categoryTrees.get(category.id) ?? "",
  })),
  assets,
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(
  `[ai-prompts] wrote ${assets.length} assets across ${manifest.categories.length} categories to ${path.relative(
    ROOT,
    OUT_FILE
  )}`
);
