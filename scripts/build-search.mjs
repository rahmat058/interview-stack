import fs from "node:fs";
import path from "node:path";
import { buildCatalogSearchEntries } from "./lib/catalog-search.mjs";
import { readJson, writeIfChanged } from "./lib/fs.mjs";

const ROOT = process.cwd();
const CURRICULUM_PATH = path.join(ROOT, "content", "curriculum.json");
const LESSON_MANIFEST = path.join(ROOT, "content", "generated", "lessons", "manifest.json");
const QUESTION_MANIFEST = path.join(ROOT, "content", "generated", "questions", "manifest.json");
const SEARCH_PATH = path.join(ROOT, "public", "search-index.json");

function main() {
  if (!fs.existsSync(CURRICULUM_PATH)) {
    throw new Error("content/curriculum.json missing. Run node scripts/build-content.mjs first.");
  }

  const curriculum = JSON.parse(fs.readFileSync(CURRICULUM_PATH, "utf8"));
  const entries = buildCatalogSearchEntries(curriculum);
  const seen = new Set(entries.map((entry) => entry.id));
  const push = (entry) => {
    if (seen.has(entry.id)) return;
    seen.add(entry.id);
    entries.push(entry);
  };

  const lessonManifest = readJson(LESSON_MANIFEST, { schemaVersion: 1, tracks: [] });
  let lessonCount = 0;
  for (const track of lessonManifest.tracks ?? []) {
    for (const subject of track.subjects ?? []) {
      for (const lesson of subject.lessons ?? []) {
        lessonCount += 1;
        push({
          id: `lesson:${lesson.key}`,
          type: "lesson",
          title: lesson.title,
          subtitle: `${track.title} · ${subject.title}`,
          href: `/topics/${lesson.slug}`,
          keywords: `${lesson.title} ${lesson.summary} ${(lesson.tags ?? []).join(" ")} ${track.title} ${subject.title}`.toLowerCase(),
        });
      }
    }
  }

  const questionManifest = readJson(QUESTION_MANIFEST, { schemaVersion: 1, entries: [] });
  for (const question of questionManifest.entries ?? []) {
    push({
      id: `question:${question.id}`,
      type: "question",
      title: question.title,
      subtitle: `${question.lessonTitle} · ${question.trackTitle}`,
      href: `/questions/${question.slug}`,
      keywords: `${question.title} ${(question.tags ?? []).join(" ")} ${question.lessonTitle} ${question.trackTitle} ${question.subjectTitle}`.toLowerCase(),
    });
  }

  const wrote = writeIfChanged(SEARCH_PATH, JSON.stringify(entries));
  console.log("Interview Stack search index");
  console.log("----------------------------");
  const authoredCount = questionManifest.entries?.length ?? 0;
  console.log(
    `TOTAL: ${entries.length} entries (${entries.length - lessonCount - authoredCount} catalog + ${lessonCount} lessons + ${authoredCount} authored questions)`
  );
  console.log(`${wrote ? "Wrote" : "Unchanged"} public/search-index.json`);
  console.log("");
}

main();
