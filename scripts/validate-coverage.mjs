import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const ROOT = process.cwd();
const CONTENT = path.join(ROOT, "content");
const ENFORCE = process.argv.includes("--enforce") || process.env.COVERAGE_ENFORCE === "1";

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const curriculum = readJson(path.join(CONTENT, "curriculum.json"));
const lessonManifest = readJson(
  path.join(CONTENT, "generated", "lessons", "manifest.json")
);
const questionManifest = readJson(
  path.join(CONTENT, "generated", "questions", "manifest.json")
);

if (!curriculum || !lessonManifest || !questionManifest) {
  console.error("Coverage check needs curriculum, lesson, and question manifests. Run content:build.");
  process.exit(1);
}

const topics = curriculum.topics ?? [];
const lessons = (lessonManifest.tracks ?? []).flatMap((track) =>
  (track.subjects ?? []).flatMap((subject) =>
    (subject.lessons ?? []).map((lesson) => ({
      ...lesson,
      trackId: track.id,
      subjectId: subject.id,
    }))
  )
);
const questions = questionManifest.entries ?? [];

const catalogByTopic = new Map();
const lessonQuestionsByKey = new Map();
for (const question of questions) {
  if (question.scope === "catalog") {
    catalogByTopic.set(question.topicSlug, question);
  } else {
    lessonQuestionsByKey.set(
      question.lessonKey,
      (lessonQuestionsByKey.get(question.lessonKey) ?? 0) + 1
    );
  }
}

const lessonSourceFiles = new Map(
  lessons.map((lesson) => [lesson.key, path.join(ROOT, lesson.sourceFile)])
);

function lessonBody(lesson) {
  const filePath = lessonSourceFiles.get(lesson.key);
  if (!filePath || !fs.existsSync(filePath)) return "";
  return matter(fs.readFileSync(filePath, "utf8")).content;
}

const covers = new Map();
for (const lesson of lessons) {
  const filePath = lessonSourceFiles.get(lesson.key);
  if (!filePath || !fs.existsSync(filePath)) continue;
  const data = matter(fs.readFileSync(filePath, "utf8")).data;
  const list = Array.isArray(data.covers) ? data.covers.map(String) : [];
  for (const slug of list) {
    if (!covers.has(slug)) covers.set(slug, []);
    covers.get(slug).push(lesson.key);
  }
}

const topicsByTrack = new Map();
for (const topic of topics) {
  const owner = topic.appearsIn?.[0]?.trackSlug;
  if (!owner) continue;
  if (!topicsByTrack.has(owner)) topicsByTrack.set(owner, []);
  topicsByTrack.get(owner).push(topic);
}

const commandItems = (curriculum.tracks ?? []).flatMap((track) =>
  (track.sections ?? []).flatMap((section) =>
    (section.items ?? []).flatMap(function walkItem(item) {
      return [
        ...(item.kind === "command" ? [{ track: track.slug, label: item.label }] : []),
        ...(item.children ?? []).flatMap(walkItem),
      ];
    })
  )
);
const commandSections = new Set();
for (const file of walk(path.join(CONTENT, "commands"))) {
  if (!file.endsWith(".md")) continue;
  const raw = fs.readFileSync(file, "utf8");
  for (const match of raw.matchAll(/^## (.+)$/gm)) {
    commandSections.add(match[1].trim());
  }
}

const answerFiles = new Set(
  walk(path.join(CONTENT, "answers"))
    .filter((file) => file.endsWith(".md"))
    .map((file) => path.basename(file, ".md"))
);
const answerRequired = topics.filter((topic) =>
  topic.kinds.some((kind) =>
    ["question", "challenge", "design", "scenario"].includes(kind)
  )
);

const styleGaps = [];
for (const lesson of lessons) {
  const body = lessonBody(lesson);
  const hasDiagram = /```mermaid/.test(body);
  const hasInfo = />\s*\[!(NOTE|INFO|TIP)\]/i.test(body) || />\s*(Note|Hint|Tip|Info):/i.test(body);
  const hasWarning = />\s*\[!(WARNING|CAUTION|DANGER|ERROR)\]/i.test(body) || />\s*Warning:/i.test(body);
  const missing = [];
  if (!hasDiagram) missing.push("diagram");
  if (!hasInfo) missing.push("info callout");
  if (!hasWarning) missing.push("warning callout");
  if (missing.length) styleGaps.push({ key: lesson.key, missing });
}

const catalogMcqCount = catalogByTopic.size;
const lessonsWithBanks = lessons.filter(
  (lesson) => (lessonQuestionsByKey.get(lesson.key) ?? 0) >= 3
).length;
const coveredTopics = topics.filter((topic) => covers.has(topic.slug)).length;
const answeredTopics = answerRequired.filter((topic) => answerFiles.has(topic.slug)).length;
const commandCovered = commandItems.filter((item) => commandSections.has(item.label)).length;

const rows = [];
const trackSlugs = (curriculum.tracks ?? []).map((track) => track.slug);
for (const trackSlug of trackSlugs) {
  const trackTopics = topicsByTrack.get(trackSlug) ?? [];
  if (!trackTopics.length) continue;
  rows.push({
    track: trackSlug,
    topics: trackTopics.length,
    mcq: trackTopics.filter((topic) => catalogByTopic.has(topic.slug)).length,
    covered: trackTopics.filter((topic) => covers.has(topic.slug)).length,
  });
}

const totalTopics = topics.length;
const totals = {
  catalogMcq: `${catalogMcqCount} / ${totalTopics}`,
  lessonCoverage: `${coveredTopics} / ${totalTopics}`,
  lessonBanks: `${lessonsWithBanks} / ${lessons.length}`,
  commandSheets: `${commandCovered} / ${commandItems.length}`,
  topicAnswers: `${answeredTopics} / ${answerRequired.length}`,
  styleClean: `${lessons.length - styleGaps.length} / ${lessons.length}`,
};

console.log("Interview Stack coverage report");
console.log("-------------------------------");
console.log(
  "Track".padEnd(32),
  "Topics".padStart(6),
  "MCQ".padStart(5),
  "Covers".padStart(7)
);
for (const row of rows) {
  console.log(
    row.track.padEnd(32),
    String(row.topics).padStart(6),
    String(row.mcq).padStart(5),
    String(row.covered).padStart(7)
  );
}
console.log("");
for (const [label, value] of Object.entries(totals)) {
  console.log(`${label.padEnd(18)} ${value}`);
}

const missingCatalog = topics.filter((topic) => !catalogByTopic.has(topic.slug));
const uncovered = topics.filter((topic) => !covers.has(topic.slug));
const missingAnswers = answerRequired.filter((topic) => !answerFiles.has(topic.slug));
const missingCommands = commandItems.filter((item) => !commandSections.has(item.label));

function reportList(label, values, format = (value) => value) {
  if (!values.length) return;
  console.log(`\n${label} (${values.length}):`);
  for (const value of values.slice(0, 12)) console.log(`  - ${format(value)}`);
  if (values.length > 12) console.log(`  … ${values.length - 12} more`);
}

reportList("Catalog topics without an MCQ", missingCatalog, (topic) => topic.slug);
reportList("Topics with no covering lesson (add frontmatter covers)", uncovered, (topic) => topic.slug);
reportList("Question/design topics without an answer sheet", missingAnswers, (topic) => topic.slug);
reportList("Commands without a sheet section", missingCommands, (item) => `${item.track} · ${item.label}`);
reportList("Lessons missing diagram/callouts", styleGaps, (gap) => `${gap.key} (${gap.missing.join(", ")})`);

const coverageComplete =
  missingCatalog.length === 0 &&
  uncovered.length === 0 &&
  missingAnswers.length === 0 &&
  missingCommands.length === 0 &&
  lessonsWithBanks === lessons.length &&
  styleGaps.length === 0;

console.log("");
if (coverageComplete) {
  console.log("Full coverage: catalog items, lessons, questions, commands, and answers are aligned.");
} else if (ENFORCE) {
  console.log("COVERAGE INCOMPLETE — failing because --enforce is set.");
  process.exit(1);
} else {
  console.log("Coverage incomplete. Run with --enforce (or COVERAGE_ENFORCE=1) to fail the build.");
}

fs.mkdirSync(path.join(CONTENT, "generated"), { recursive: true });
fs.writeFileSync(
  path.join(CONTENT, "generated", "coverage.json"),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      totals,
      tracks: rows,
      lessonsWithBanks,
      styleGapCount: styleGaps.length,
      missingCatalog,
      uncovered,
      missingAnswers,
      missingCommands,
    },
    null,
    2
  )
);
