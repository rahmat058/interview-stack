import fs from "node:fs";
import path from "node:path";
import { renderMarkdown } from "./lib/markdown.mjs";

const ROOT = process.cwd();
const SOURCE_DIR = path.join(ROOT, "ai-prompts");
const OUT_DIR = path.join(ROOT, "content", "generated", "ai-prompts");
const OUT_FILE = path.join(OUT_DIR, "manifest.json");

const CATEGORIES = [
  {
    id: "guardrails",
    label: "Requirement guardrails",
    description:
      "The 15 documentation prompts that lock the product, data, API, and quality requirements for an empty project before any code is written.",
    icon: "ShieldCheck",
    tone: "accent",
    accent: "accent-violet",
    sourceDir: "empty-project-guardrails",
  },
  {
    id: "rules",
    label: "Agent rules",
    description:
      "Always-on and scoped rule files that keep an AI agent aligned with the repo, language, and per-area contracts.",
    icon: "ListChecks",
    tone: "info",
    accent: "accent-sky",
    sourceDir: "rules",
  },
  {
    id: "skills",
    label: "Skills",
    description:
      "Reusable skill playbooks and references that guide feature-level work with a fixed step order and hard stops.",
    icon: "Sparkles",
    tone: "warning",
    accent: "accent-amber",
    sourceDir: "skills",
  },
  {
    id: "questions",
    label: "AI question kits",
    description:
      "Prompt kits for understanding an existing codebase, from a phase-by-phase backend walkthrough to a focused episode breakdown.",
    icon: "CircleHelp",
    tone: "success",
    accent: "accent-rose",
    sourceDir: "ai-questions",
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

function compareFiles(a, b) {
  const nameA = path.basename(a);
  const nameB = path.basename(b);
  const numA = hasNumericPrefix(nameA) ? Number.parseInt(nameA, 10) : null;
  const numB = hasNumericPrefix(nameB) ? Number.parseInt(nameB, 10) : null;

  if (numA !== null && numB !== null && numA !== numB) return numA - numB;
  if (numA !== null && numB === null) return -1;
  if (numA === null && numB !== null) return 1;
  return nameA.localeCompare(nameB);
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

for (const category of CATEGORIES) {
  const categoryDir = path.join(SOURCE_DIR, category.sourceDir);
  if (!fs.existsSync(categoryDir)) continue;

  const files = walkMarkdown(categoryDir).sort(compareFiles);

  for (const file of files) {
    const raw = normalizeNewlines(fs.readFileSync(file, "utf8"));
    const { data, body } = parseFrontmatter(raw);
    const relative = path.relative(categoryDir, file).replace(/\\/g, "/");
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
      sourcePath: `${category.sourceDir}/${relative}`,
      size: Buffer.byteLength(raw, "utf8"),
      content: raw,
      body: cleanBody,
      html: rendered.html,
      diagrams: rendered.diagrams,
    });
  }
}

const manifest = {
  categories: CATEGORIES.map((category) => ({
    id: category.id,
    slug: category.sourceDir,
    label: category.label,
    description: category.description,
    icon: category.icon,
    tone: category.tone,
    accent: category.accent,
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
