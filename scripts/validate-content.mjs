import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const CURRICULUM_PATH = path.join(ROOT, "content", "curriculum.json");
const SEARCH_PATH = path.join(ROOT, "public", "search-index.json");

const failures = [];
const notes = [];

function fail(message) {
  failures.push(message);
}

function note(message) {
  notes.push(message);
}

function allSections(track) {
  const result = [];
  for (const section of track.sections) {
    result.push(section);
    if (section.children?.length) result.push(...section.children);
  }
  return result;
}

function flattenItems(section) {
  const result = [];
  const walk = (items) => {
    for (const item of items) {
      result.push(item);
      if (item.children?.length) walk(item.children);
    }
  };
  walk(section.items);
  return result;
}

function allItems(track) {
  return allSections(track).flatMap((section) => flattenItems(section));
}

function main() {
  if (!fs.existsSync(CURRICULUM_PATH)) {
    console.error("Missing content/curriculum.json. Run: node scripts/build-content.mjs");
    process.exit(1);
  }
  if (!fs.existsSync(SEARCH_PATH)) {
    console.error("Missing public/search-index.json. Run: node scripts/build-content.mjs");
    process.exit(1);
  }

  const curriculum = JSON.parse(fs.readFileSync(CURRICULUM_PATH, "utf8"));
  const searchIndex = JSON.parse(fs.readFileSync(SEARCH_PATH, "utf8"));

  if (curriculum.version !== 1) fail(`Unexpected curriculum version: ${curriculum.version}`);

  if (curriculum.tracks.length !== 7) {
    fail(`Expected 7 tracks, found ${curriculum.tracks.length}`);
  }

  const trackSlugs = new Set();
  const sectionIds = new Set();
  const topicSlugs = new Set();
  const designSlugs = new Set();
  const itemIds = new Set();
  const kinds = new Set(["concept", "question", "command", "design", "scenario", "challenge"]);
  const sectionKinds = new Set([
    "outline",
    "questions",
    "design",
    "scenarios",
    "commands",
    "checklist",
  ]);

  for (const track of curriculum.tracks) {
    if (trackSlugs.has(track.slug)) fail(`Duplicate track slug: ${track.slug}`);
    trackSlugs.add(track.slug);

    if (!track.title) fail(`Track ${track.slug} has no title`);
    if (!track.description) fail(`Track ${track.slug} has no description`);
    if (!track.icon) fail(`Track ${track.slug} has no icon`);
    if (!track.accent) fail(`Track ${track.slug} has no accent`);

    const sourcePath = path.join(ROOT, "content", "catalog", track.sourceFile);
    if (!fs.existsSync(sourcePath)) {
      fail(`Track ${track.slug} source file missing: ${track.sourceFile}`);
    }

    if (!track.sections.length) fail(`Track ${track.slug} has no sections`);

    for (const section of allSections(track)) {
      if (sectionIds.has(section.id)) fail(`Duplicate section id: ${section.id}`);
      sectionIds.add(section.id);
      if (!section.title) fail(`Section ${section.id} has no title`);
      if (!sectionKinds.has(section.kind)) {
        fail(`Section ${section.id} has invalid kind: ${section.kind}`);
      }
      if (!section.anchor) fail(`Section ${section.id} has no anchor`);

      const items = flattenItems(section);
      if (!items.length && !(section.children?.length)) {
        fail(`Section ${section.id} is empty`);
      }

      for (const item of items) {
        if (itemIds.has(item.id)) fail(`Duplicate item id: ${item.id}`);
        itemIds.add(item.id);
        if (!item.label) fail(`Item ${item.id} has no label`);
        if (!item.topicSlug) fail(`Item ${item.id} has no topicSlug`);
        if (!kinds.has(item.kind)) fail(`Item ${item.id} has invalid kind: ${item.kind}`);
        if (!item.source?.file || !item.source?.line) {
          fail(`Item ${item.id} has no source reference`);
        }
        if (item.source?.file !== track.sourceFile) {
          fail(
            `Item ${item.id} source file ${item.source?.file} does not match track ${track.sourceFile}`
          );
        }
        if (/`|\*\*|\\\./.test(item.label)) {
          fail(`Item ${item.id} has unparsed markdown in label: ${item.label}`);
        }
        if (item.kind === "command" && !item.command) {
          fail(`Command item ${item.id} has no command text`);
        }
        if (item.kind === "question" || item.kind === "challenge") {
          if (!Array.isArray(item.options) || item.options.length < 2) {
            fail(`Outline question ${item.id} has no MCQ options`);
          } else if (
            !Number.isInteger(item.correctOption) ||
            item.correctOption < 0 ||
            item.correctOption >= item.options.length
          ) {
            fail(`Outline question ${item.id} has an invalid correct option`);
          }
          if (!item.answer) fail(`Outline question ${item.id} has no answer`);
        }
        if (item.kind === "design" && !item.designType) {
          fail(`Design item ${item.id} has no designType`);
        }
        if (
          (item.kind === "design" || item.kind === "scenario") &&
          !item.designSlug
        ) {
          fail(`Design/scenario item ${item.id} has no designSlug`);
        }
        if (item.designSlug) {
          if (designSlugs.has(item.designSlug)) {
            fail(`Duplicate design slug: ${item.designSlug}`);
          }
          designSlugs.add(item.designSlug);
        }
      }
    }
  }

  const trackStats = curriculum.tracks.map((track) => {
    const items = allItems(track);
    return {
      title: track.title,
      sections: allSections(track).length,
      items: items.length,
      questions: items.filter((item) => item.kind === "question").length,
      challenges: items.filter((item) => item.kind === "challenge").length,
      designs: items.filter((item) => item.kind === "design").length,
      scenarios: items.filter((item) => item.kind === "scenario").length,
      commands: items.filter((item) => item.kind === "command").length,
    };
  });

  const totals = trackStats.reduce(
    (total, track) => ({
      sections: total.sections + track.sections,
      items: total.items + track.items,
      questions: total.questions + track.questions,
      challenges: total.challenges + track.challenges,
      designs: total.designs + track.designs,
      scenarios: total.scenarios + track.scenarios,
      commands: total.commands + track.commands,
    }),
    { sections: 0, items: 0, questions: 0, challenges: 0, designs: 0, scenarios: 0, commands: 0 }
  );

  if (totals.sections < 25) fail(`Expected at least 25 sections, found ${totals.sections}`);
  if (totals.items < 500) fail(`Expected at least 500 items, found ${totals.items}`);
  if (totals.questions < 80) fail(`Expected at least 80 questions, found ${totals.questions}`);
  if (totals.designs < 20) fail(`Expected at least 20 designs, found ${totals.designs}`);
  if (totals.scenarios < 20) fail(`Expected at least 20 scenarios, found ${totals.scenarios}`);
  if (totals.commands < 55) fail(`Expected at least 55 commands, found ${totals.commands}`);
  if (curriculum.topics.length < 400) {
    fail(`Expected at least 400 topics, found ${curriculum.topics.length}`);
  }

  for (const topic of curriculum.topics) {
    if (topicSlugs.has(topic.slug)) fail(`Duplicate topic slug: ${topic.slug}`);
    topicSlugs.add(topic.slug);
    if (!topic.title) fail(`Topic ${topic.slug} has no title`);
    if (!topic.appearsIn?.length) fail(`Topic ${topic.slug} has no appearances`);
    if (!topic.prompts?.length) fail(`Topic ${topic.slug} has no study prompts`);
    if (topic.related?.some((slug) => slug === topic.slug)) {
      fail(`Topic ${topic.slug} is related to itself`);
    }
    if (/`|\*\*|\\\./.test(topic.title)) {
      fail(`Topic ${topic.slug} has unparsed markdown in title: ${topic.title}`);
    }
    for (const occurrence of topic.appearsIn ?? []) {
      if (!sectionIds.has(occurrence.sectionId)) {
        fail(`Topic ${topic.slug} references unknown section ${occurrence.sectionId}`);
      }
      if (!itemIds.has(occurrence.itemId)) {
        fail(`Topic ${topic.slug} references unknown item ${occurrence.itemId}`);
      }
    }
    for (const related of topic.related ?? []) {
      if (!curriculum.topics.some((candidate) => candidate.slug === related)) {
        fail(`Topic ${topic.slug} references unknown related topic ${related}`);
      }
    }
  }

  if (!Array.isArray(searchIndex) || searchIndex.length < 700) {
    fail(`Search index looks too small: ${Array.isArray(searchIndex) ? searchIndex.length : "not an array"}`);
  }
  const searchIds = new Set();
  for (const entry of searchIndex) {
    if (!entry.id) fail("Search entry without id");
    if (!entry.type) fail(`Search entry ${entry.id} has no type`);
    if (!entry.title) fail(`Search entry ${entry.id} has no title`);
    if (!entry.href?.startsWith("/")) fail(`Search entry ${entry.id} has invalid href`);
    if (searchIds.has(entry.id)) fail(`Duplicate search entry id: ${entry.id}`);
    searchIds.add(entry.id);
  }

  for (const warning of curriculum.warnings ?? []) {
    note(`Content warning: ${warning.file}:${warning.line} — ${warning.message}`);
  }

  console.log("Interview Stack content validation");
  console.log("----------------------------------");
  console.log(
    "Track".padEnd(30) +
      "Sections".padStart(9) +
      "Items".padStart(7) +
      "Q".padStart(4) +
      "Ch".padStart(4) +
      "LLD/HLD".padStart(9) +
      "Scen".padStart(6) +
      "Cmds".padStart(6)
  );
  for (const track of trackStats) {
    console.log(
      track.title.padEnd(30) +
        String(track.sections).padStart(9) +
        String(track.items).padStart(7) +
        String(track.questions).padStart(4) +
        String(track.challenges).padStart(4) +
        String(track.designs).padStart(9) +
        String(track.scenarios).padStart(6) +
        String(track.commands).padStart(6)
    );
  }
  console.log(
    "TOTAL".padEnd(30) +
      String(totals.sections).padStart(9) +
      String(totals.items).padStart(7) +
      String(totals.questions).padStart(4) +
      String(totals.challenges).padStart(4) +
      String(totals.designs).padStart(9) +
      String(totals.scenarios).padStart(6) +
      String(totals.commands).padStart(6)
  );
  console.log(
    `\nTopics: ${curriculum.topics.length} canonical · Search entries: ${searchIndex.length} · Design routes: ${designSlugs.size}`
  );

  if (notes.length) {
    console.log(`\nNotes (${notes.length}):`);
    for (const message of notes) console.log(`  ${message}`);
  }

  if (failures.length) {
    console.error(`\nFAILED (${failures.length}):`);
    for (const message of failures) console.error(`  - ${message}`);
    process.exit(1);
  }

  console.log("\nAll content checks passed.");
}

main();
