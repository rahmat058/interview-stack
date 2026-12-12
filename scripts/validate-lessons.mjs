import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const LESSON_DIR = path.join(ROOT, "content", "generated", "lessons");
const LESSON_MANIFEST = path.join(LESSON_DIR, "manifest.json");
const QUESTION_DIR = path.join(ROOT, "content", "generated", "questions");
const QUESTION_MANIFEST = path.join(QUESTION_DIR, "manifest.json");
const CURRICULUM_PATH = path.join(ROOT, "content", "curriculum.json");
const SEARCH_PATH = path.join(ROOT, "public", "search-index.json");
const TOPICS_DIR = path.join(ROOT, "content", "topics");

const failures = [];
const notes = [];

function fail(message) {
  failures.push(message);
}

function note(message) {
  notes.push(message);
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function hasFile(filePath) {
  return fs.existsSync(filePath);
}

function allLessons(manifest) {
  const lessons = [];
  for (const track of manifest.tracks ?? []) {
    for (const subject of track.subjects ?? []) {
      for (const lesson of subject.lessons ?? []) {
        lessons.push({ track, subject, lesson });
      }
    }
  }
  return lessons;
}

function main() {
  if (!hasFile(LESSON_MANIFEST)) {
    fail("content/generated/lessons/manifest.json missing. Run pnpm content:build.");
  }
  if (!hasFile(QUESTION_MANIFEST)) {
    fail("content/generated/questions/manifest.json missing. Run pnpm content:build.");
  }
  if (!hasFile(CURRICULUM_PATH)) {
    fail("content/curriculum.json missing. Run pnpm content:build.");
  }
  if (failures.length) return finish();

  const manifest = readJson(LESSON_MANIFEST);
  const questionManifest = readJson(QUESTION_MANIFEST);
  const curriculum = readJson(CURRICULUM_PATH);
  const search = readJson(SEARCH_PATH);
  const tracksConfig = readJson(path.join(TOPICS_DIR, "_tracks.json"));

  if (!manifest || manifest.schemaVersion !== 1) fail("Invalid lesson manifest schemaVersion");
  if (!questionManifest || questionManifest.schemaVersion !== 1) {
    fail("Invalid question manifest schemaVersion");
  }
  if (!Array.isArray(search)) fail("public/search-index.json must be an array");
  if (!Array.isArray(tracksConfig)) fail("content/topics/_tracks.json must be an array");

  const topicSlugs = new Set((curriculum?.topics ?? []).map((topic) => topic.slug));
  const catalogTrackSlugs = new Set(
    (curriculum?.tracks ?? []).map((track) => track.slug)
  );
  const lessonSlugs = new Set();
  const lessonUrlSlugs = new Set();
  const lessonTopics = new Set();

  const lessons = allLessons(manifest);
  if (!lessons.length) fail("No authored lessons generated");

  const expectedTrackIds = new Set(
    Array.isArray(tracksConfig) ? tracksConfig.map((track) => track.id) : []
  );

  for (const { track, subject, lesson } of lessons) {
    if (!expectedTrackIds.has(track.id)) {
      fail(`Lesson ${lesson.key} references unknown track ${track.id}`);
    }
    if (!lesson.key || !lesson.slug || !lesson.lessonSlug) {
      fail(`Lesson manifest entry missing key/slug/lessonSlug: ${JSON.stringify(lesson)}`);
      continue;
    }
    if (!["beginner", "intermediate", "advanced"].includes(lesson.difficulty)) {
      fail(`Lesson ${lesson.key} has invalid difficulty ${lesson.difficulty}`);
    }
    if (!lesson.title || !lesson.summary) {
      fail(`Lesson ${lesson.key} needs title and summary`);
    }
    if (!lesson.sourceFile || !hasFile(path.join(ROOT, lesson.sourceFile))) {
      fail(`Lesson ${lesson.key} source file missing: ${lesson.sourceFile}`);
    }
    for (const catalogTrack of lesson.catalogTracks ?? []) {
      if (!catalogTrackSlugs.has(catalogTrack)) {
        fail(`Lesson ${lesson.key} references unknown catalog track ${catalogTrack}`);
      }
    }
    if (lessonSlugs.has(lesson.key)) fail(`Duplicate lesson key ${lesson.key}`);
    lessonSlugs.add(lesson.key);

    if (lessonUrlSlugs.has(lesson.slug)) {
      fail(`Duplicate lesson URL slug ${lesson.slug} (${lesson.key})`);
    }
    lessonUrlSlugs.add(lesson.slug);

    if (lesson.topicSlug) {
      if (!topicSlugs.has(lesson.topicSlug)) {
        fail(`Lesson ${lesson.key} references unknown canonical topic ${lesson.topicSlug}`);
      }
      if (lessonTopics.has(lesson.topicSlug)) {
        fail(`More than one lesson maps to canonical topic ${lesson.topicSlug}`);
      }
      lessonTopics.add(lesson.topicSlug);
      if (lesson.slug !== lesson.topicSlug) {
        fail(`Lesson ${lesson.key} slug must equal its mapped topic slug`);
      }
    } else if (topicSlugs.has(lesson.slug)) {
      fail(
        `Lesson-only slug ${lesson.slug} collides with a canonical topic; set frontmatter topic or rename the lesson`
      );
    }

    if (!Number.isFinite(lesson.readTimeMinutes) || lesson.readTimeMinutes < 1) {
      fail(`Lesson ${lesson.key} has invalid readTimeMinutes`);
    }
    if (!lesson.headingCount) fail(`Lesson ${lesson.key} has no H2/H3 headings`);

    const docPath = path.join(
      LESSON_DIR,
      track.id,
      subject.id,
      `${lesson.lessonSlug}.json`
    );
    const doc = readJson(docPath);
    if (!doc) {
      fail(`Lesson document missing for ${lesson.key}`);
      continue;
    }
    if (doc.schemaVersion !== 1) fail(`Lesson ${lesson.key} document schemaVersion invalid`);
    if (doc.slug !== lesson.slug) fail(`Lesson ${lesson.key} manifest/doc slug mismatch`);
    if (!doc.html || doc.html.length < 200) fail(`Lesson ${lesson.key} HTML is empty or too short`);
    if (/<script\b/i.test(doc.html)) fail(`Lesson ${lesson.key} HTML contains a script tag`);
    if (/\son[a-z]+\s*=/i.test(doc.html)) fail(`Lesson ${lesson.key} HTML contains inline event handlers`);
    if (!Array.isArray(doc.headings) || !doc.headings.length) {
      fail(`Lesson ${lesson.key} has no TOC headings`);
    }
    for (const heading of doc.headings ?? []) {
      if (heading.id.startsWith("practice-")) {
        fail(`Lesson ${lesson.key} uses reserved heading prefix: ${heading.id}`);
      }
      if (!doc.html.includes(`id="${heading.id}"`)) {
        fail(`Lesson ${lesson.key} TOC id ${heading.id} not found in HTML`);
      }
    }
    if (new Set(doc.headings.map((heading) => heading.id)).size !== doc.headings.length) {
      fail(`Lesson ${lesson.key} has duplicate heading ids`);
    }
    if (!Number.isFinite(doc.readTimeMinutes) || doc.readTimeMinutes < 1) {
      fail(`Lesson ${lesson.key} doc has invalid readTimeMinutes`);
    }
    if (!Array.isArray(doc.diagrams)) fail(`Lesson ${lesson.key} diagrams must be an array`);

    for (const diagram of doc.diagrams ?? []) {
      if (!diagram.id || !diagram.code) {
        fail(`Lesson ${lesson.key} has an empty diagram`);
        continue;
      }
      if (!doc.html.includes(`data-mermaid-id="${diagram.id}"`)) {
        fail(`Lesson ${lesson.key} diagram ${diagram.id} missing from HTML`);
      }
    }
    if (doc.diagrams?.length && /class="language-mermaid"/.test(doc.html)) {
      fail(`Lesson ${lesson.key} still contains an unprocessed Mermaid code block`);
    }

    const loaders = fs.existsSync(path.join(LESSON_DIR, "loaders.ts"))
      ? fs.readFileSync(path.join(LESSON_DIR, "loaders.ts"), "utf8")
      : "";
    if (!loaders.includes(JSON.stringify(lesson.key))) {
      fail(`Lesson loader missing entry for ${lesson.key}`);
    }
  }

  const questions = questionManifest.entries ?? [];
  const questionIds = new Set();
  const questionSlugs = new Set();
  const counts = {};

  for (const question of questions) {
    if (!question.id?.startsWith("q:")) {
      fail(`Authored question ${question.slug} id must start with q:`);
    }
    if (questionIds.has(question.id)) fail(`Duplicate authored question id ${question.id}`);
    questionIds.add(question.id);

    if (questionSlugs.has(question.slug)) {
      fail(`Duplicate authored question URL slug ${question.slug}`);
    }
    questionSlugs.add(question.slug);

    const isCatalog = question.scope === "catalog";
    if (isCatalog) {
      if (!question.topicSlug || !topicSlugs.has(question.topicSlug)) {
        fail(
          `Catalog question ${question.id} references unknown canonical topic ${question.topicSlug}`
        );
      }
      if (!question.lessonKey?.startsWith("catalog/")) {
        fail(`Catalog question ${question.id} has an invalid lessonKey ${question.lessonKey}`);
      }
    } else if (!lessonSlugs.has(question.lessonKey)) {
      fail(`Authored question ${question.id} references unknown lesson ${question.lessonKey}`);
    }
    if (!question.title) fail(`Authored question ${question.slug} has no title`);
    if (!["beginner", "intermediate", "advanced"].includes(question.difficulty)) {
      fail(`Authored question ${question.slug} has invalid difficulty`);
    }
    if (!question.sourceFile || !hasFile(path.join(ROOT, question.sourceFile))) {
      fail(`Authored question ${question.slug} source file missing`);
    }

    const docPath = path.join(
      QUESTION_DIR,
      question.lessonKey,
      `${question.slug}.json`
    );
    const doc = readJson(docPath);
    if (!doc) {
      fail(`Authored question document missing for ${question.slug}`);
      continue;
    }
    if (doc.id !== question.id) fail(`Authored question ${question.slug} id mismatch`);
    if (!doc.shortAnswerHtml?.trim()) {
      fail(`Authored question ${question.slug} has no short answer`);
    }
    if (!doc.detailedAnswerHtml?.trim()) {
      fail(`Authored question ${question.slug} has no detailed answer`);
    }
    if (!Array.isArray(doc.options) || doc.options.length < 2) {
      fail(`Authored question ${question.slug} needs at least two MCQ options`);
    } else if (
      !Number.isInteger(doc.correctOption) ||
      doc.correctOption < 0 ||
      doc.correctOption >= doc.options.length
    ) {
      fail(`Authored question ${question.slug} has an invalid correct option index`);
    }
    if (/<script\b/i.test(doc.shortAnswerHtml + doc.detailedAnswerHtml)) {
      fail(`Authored question ${question.slug} contains a script tag`);
    }
    for (const diagram of doc.diagrams ?? []) {
      if (!doc.shortAnswerHtml.includes(`data-mermaid-id="${diagram.id}"`)) {
        fail(`Authored question ${question.slug} diagram ${diagram.id} missing from answers`);
      }
    }

    counts[question.lessonKey] = (counts[question.lessonKey] ?? 0) + 1;
    const loaders = fs.existsSync(path.join(QUESTION_DIR, "loaders.ts"))
      ? fs.readFileSync(path.join(QUESTION_DIR, "loaders.ts"), "utf8")
      : "";
    if (!loaders.includes(JSON.stringify(question.slug))) {
      fail(`Question loader missing entry for ${question.slug}`);
    }
  }

  for (const [lessonKey, count] of Object.entries(questionManifest.countsByLesson ?? {})) {
    if ((counts[lessonKey] ?? 0) !== count) {
      fail(`Question count mismatch for ${lessonKey}: ${count} vs ${counts[lessonKey] ?? 0}`);
    }
  }

  const searchIds = new Set();
  for (const entry of search ?? []) {
    if (!entry.id || !entry.type || !entry.title) {
      fail(`Search entry missing required fields: ${JSON.stringify(entry)}`);
      continue;
    }
    if (searchIds.has(entry.id)) fail(`Duplicate search entry id ${entry.id}`);
    searchIds.add(entry.id);
    if (typeof entry.href !== "string" || !entry.href.startsWith("/")) {
      fail(`Search entry ${entry.id} has invalid href`);
    }
  }

  for (const { lesson } of lessons) {
    if (!searchIds.has(`lesson:${lesson.key}`)) {
      fail(`Search index missing lesson entry for ${lesson.key}`);
    }
  }
  for (const question of questions) {
    if (!searchIds.has(`question:${question.id}`)) {
      fail(`Search index missing authored question entry for ${question.id}`);
    }
  }

  if (!failures.length) {
    note(
      `${lessons.length} lessons, ${questions.length} authored questions, ${lessonTopics.size} canonical topics covered`
    );
  }

  finish();
}

function finish() {
  console.log("Interview Stack lesson validation");
  console.log("---------------------------------");
  for (const message of notes) console.log(`  ${message}`);
  if (failures.length) {
    console.log(`\nFAILED (${failures.length})`);
    for (const message of failures) console.log(`  ✗ ${message}`);
    process.exit(1);
  }
  console.log("\nAll lesson checks passed.");
}

main();
