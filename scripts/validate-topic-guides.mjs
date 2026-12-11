import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { readJson, toPosixPath, walkFiles } from "./lib/fs.mjs";

const ROOT = process.cwd();
const GUIDES_DIR = path.join(ROOT, "content", "topic-guides");
const GENERATED_DIR = path.join(ROOT, "content", "generated", "topic-guides");
const MANIFEST_PATH = path.join(GENERATED_DIR, "manifest.json");
const CURRICULUM_PATH = path.join(ROOT, "content", "curriculum.json");

const errors = [];

function fail(message) {
  errors.push(message);
}

const curriculum = readJson(CURRICULUM_PATH, null);
if (!curriculum) {
  fail("content/curriculum.json is missing; run content:catalog first");
}

const manifest = readJson(MANIFEST_PATH, null);
if (!manifest) {
  fail("content/generated/topic-guides/manifest.json is missing; run content:guides first");
}

const topicsBySlug = new Map((curriculum?.topics ?? []).map((topic) => [topic.slug, topic]));
const files = walkFiles(GUIDES_DIR, (file) => file.endsWith(".md"));
const sourceSlugs = new Set();
const manifestSlugs = new Set((manifest?.guides ?? []).map((guide) => guide.slug));

for (const filePath of files) {
  const relative = toPosixPath(path.relative(ROOT, filePath));
  const parsed = matter(fs.readFileSync(filePath, "utf8"));
  const slug = String(parsed.data.topic || path.basename(filePath, ".md")).trim();

  if (!slug) {
    fail(`${relative} does not declare a topic`);
    continue;
  }
  if (sourceSlugs.has(slug)) {
    fail(`Duplicate topic guide for "${slug}"`);
  }
  sourceSlugs.add(slug);

  if (!topicsBySlug.has(slug)) {
    fail(`${relative} references unknown topic "${slug}"`);
    continue;
  }
  if (!manifestSlugs.has(slug)) {
    fail(`${relative} is missing from the generated manifest`);
    continue;
  }

  const generatedPath = path.join(GENERATED_DIR, `${slug}.json`);
  if (!fs.existsSync(generatedPath)) {
    fail(`Missing generated guide ${toPosixPath(path.relative(ROOT, generatedPath))}`);
    continue;
  }

  const doc = readJson(generatedPath, null);
  if (!doc) {
    fail(`Could not parse ${toPosixPath(path.relative(ROOT, generatedPath))}`);
    continue;
  }
  if (!doc.html || typeof doc.html !== "string") {
    fail(`Guide "${slug}" has no rendered HTML`);
  }
  if (!Array.isArray(doc.headings) || doc.headings.length === 0) {
    fail(`Guide "${slug}" has no headings`);
  }
  if (doc.slug !== slug) {
    fail(`Guide "${slug}" generated a mismatched slug "${doc.slug}"`);
  }

  const solutions = doc.solutions ?? {};
  if (typeof solutions !== "object" || Array.isArray(solutions)) {
    fail(`Guide "${slug}" has invalid solutions`);
  } else {
    const promptLabels = new Set(
      (topicsBySlug.get(slug)?.prompts ?? []).map((prompt) => prompt.label)
    );
    for (const question of Object.keys(solutions)) {
      if (!promptLabels.has(question)) {
        fail(`Guide "${slug}" has a solution for an unknown prompt: ${question}`);
      }
    }
    const manifestGuide = (manifest?.guides ?? []).find((guide) => guide.slug === slug);
    if (manifestGuide && manifestGuide.solutionCount !== Object.keys(solutions).length) {
      fail(
        `Guide "${slug}" solution count does not match the manifest (${Object.keys(solutions).length} vs ${manifestGuide.solutionCount})`
      );
    }
  }
}

for (const guide of manifest?.guides ?? []) {
  if (!sourceSlugs.has(guide.slug)) {
    fail(`Manifest lists "${guide.slug}" but no source markdown exists`);
  }
  if (!topicsBySlug.has(guide.slug)) {
    fail(`Manifest lists unknown topic "${guide.slug}"`);
  }
  if (!fs.existsSync(path.join(ROOT, guide.sourceFile))) {
    fail(`Manifest lists a missing source file ${guide.sourceFile}`);
  }
}

if (errors.length) {
  console.error("Interview Stack topic guide validation failed");
  for (const error of errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}

console.log("Interview Stack topic guide validation");
console.log("--------------------------------------");
console.log(`  ${manifest.guides.length} guides · ${files.length} source files`);
console.log("\nAll topic guide checks passed.");
