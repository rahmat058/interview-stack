import fs from "node:fs";
import path from "node:path";
import {
  ITEM_TITLE_FIXES,
  SECTION_TITLE_FIXES,
  STOP_WORDS,
  TRACKS,
} from "./content-config.mjs";

const ROOT = process.cwd();
const TOPICS_DIR = path.join(ROOT, "topics");
const CONTENT_DIR = path.join(ROOT, "content");
const PUBLIC_DIR = path.join(ROOT, "public");
const ANSWERS_DIR = path.join(CONTENT_DIR, "answers");

const KIND_PRIORITY = [
  "design",
  "scenario",
  "challenge",
  "question",
  "command",
  "concept",
];

function slugify(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function normalizeTitle(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/\b(?:the|a|an)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripInline(value) {
  return String(value ?? "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\\\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanHeading(value) {
  return stripInline(
    String(value ?? "")
      .replace(/\(`image_[^`]+`\)/g, "")
      .replace(/\(image_[^)]+\)/g, "")
      .replace(/\s*\(spelled[^)]*\)/gi, "")
  );
}

function cleanLabel(value) {
  return stripInline(
    String(value ?? "")
      .replace(/\s*\*\(spelled[^)]*\)\*\s*$/gi, "")
      .replace(/\\\./g, ".")
      .trim()
  );
}

function applyWordFixes(value) {
  return String(value ?? "")
    .replace(/\bYoutube\b/g, "YouTube")
    .replace(/\bWhatsapp\b/g, "WhatsApp");
}

function applyItemFix(value) {
  const trimmed = String(value ?? "").trim();
  const exact = ITEM_TITLE_FIXES[trimmed];
  return applyWordFixes(exact ?? trimmed);
}

function splitOnce(value, separator) {
  const index = value.indexOf(separator);
  if (index === -1) return [value, ""];
  return [value.slice(0, index), value.slice(index + separator.length)];
}

function uniqueSlug(base, used) {
  const root = base || "section";
  let slug = root;
  let n = 2;
  while (used.has(slug)) {
    slug = `${root}-${n}`;
    n += 1;
  }
  used.add(slug);
  return slug;
}

function parseHeading(rawTitle, level) {
  let text = String(rawTitle ?? "").trim();
  let tag;

  const tagMatch = text.match(/\(`([^`]+)`\)\s*$/);
  if (tagMatch) {
    const candidate = tagMatch[1].trim();
    if (!candidate.startsWith("image_")) {
      tag = candidate;
      text = text.slice(0, tagMatch.index).trim();
    }
  }

  text = text.replace(/\\\./g, ".").trim();

  let ordinal;
  const ordinalMatch = text.match(/^(\d+)\\?\.\s*(.*)$/);
  if (ordinalMatch) {
    ordinal = Number(ordinalMatch[1]);
    text = ordinalMatch[2].trim();
  }

  text = cleanHeading(text);
  const fixed = SECTION_TITLE_FIXES[text] ?? text;
  return {
    title: fixed || `Section ${level}`,
    tag,
    ordinal,
    slug: slugify(fixed) || `section-${level}`,
  };
}

function inferSectionKind(title, track) {
  const text = title.toLowerCase();
  if (text.includes("command")) return "commands";
  if (text.includes("lld") || text.includes("low-level")) return "design";
  if (text.includes("hld") || text.includes("high-level")) return "design";
  if (text.includes("production scenario") || text.includes("systems design problems"))
    return "scenarios";
  if (text.includes("question")) return "questions";
  if (track.slug === "must-know-checklist") return "checklist";
  return "outline";
}

function createItem(fields) {
  return {
    kind: fields.kind,
    label: fields.label,
    rawLabel: fields.rawLabel,
    ...(fields.prompt ? { prompt: fields.prompt } : {}),
    ...(fields.command ? { command: fields.command } : {}),
    ...(fields.symptom ? { symptom: fields.symptom } : {}),
    ...(fields.fix ? { fix: fields.fix } : {}),
    ...(fields.designType ? { designType: fields.designType } : {}),
    ...(fields.counter ? { counter: fields.counter } : {}),
    children: [],
    source: { file: fields.file, line: fields.line },
  };
}

function parseItem(content, context) {
  const { track, section, file, line } = context;
  const rawLabel = content.trim();
  let text = rawLabel
    .replace(/\s*\*\(spelled[^)]*\)\*\s*$/gi, "")
    .replace(/\\\./g, ".")
    .trim();

  const termMatch = text.match(/^\*\*(.+?)\*\*\s*\*\((.+?)\)\*\s*$/);
  if (termMatch) {
    const rawTerm = cleanLabel(termMatch[1]).replace(/:\s*$/, "").trim();
    const note = termMatch[2].trim();
    const noteCounter = note.match(/^(\d+)\s+of\s+(\d+)$/i);
    const noteCorrection = note.match(/^(.+?)\s+[—–-]\s+(\d+)\s+of\s+(\d+)$/);
    if (noteCounter) {
      return createItem({
        kind: "concept",
        label: applyItemFix(rawTerm),
        rawLabel,
        counter: `${noteCounter[1]} of ${noteCounter[2]}`,
        file,
        line,
      });
    }
    if (noteCorrection) {
      return createItem({
        kind: "concept",
        label: applyItemFix(cleanLabel(noteCorrection[1]) || rawTerm),
        rawLabel,
        counter: `${noteCorrection[2]} of ${noteCorrection[3]}`,
        file,
        line,
      });
    }
    return createItem({
      kind: "concept",
      label: applyItemFix(cleanLabel(note) || rawTerm),
      rawLabel,
      file,
      line,
    });
  }

  const boldMatch = text.match(/^\*\*(.+?)\*\*:?\s*([\s\S]*)$/);
  if (boldMatch) {
    const boldLabel = cleanLabel(boldMatch[1]).replace(/:\s*$/, "").trim();
    const after = boldMatch[2].trim();
    if (after && !after.startsWith("*(")) {
      return createItem({
        kind: "challenge",
        label: applyItemFix(boldLabel),
        rawLabel,
        prompt: cleanLabel(after),
        file,
        line,
      });
    }
  }

  let correctedLabel;
  const correctionMatch = text.match(/^(.+?)\s*\*\((.+?)\)\*\s*$/);
  if (correctionMatch) {
    const note = correctionMatch[2].trim();
    if (!/\d+\s+of\s+\d+/i.test(note)) {
      const base = cleanLabel(correctionMatch[1]).replace(/:\s*$/, "").trim();
      const corrected = cleanLabel(note);
      correctedLabel = applyItemFix(corrected || base);
    }
  }

  const plain = cleanLabel(text);
  const fixedPlain = applyItemFix(plain);

  if (section.kind === "scenarios" && fixedPlain.includes(" - ")) {
    const [symptom, fix] = splitOnce(fixedPlain, " - ");
    return createItem({
      kind: "scenario",
      label: applyItemFix(symptom.trim()),
      rawLabel,
      symptom: applyItemFix(symptom.trim()),
      fix: fix.trim(),
      file,
      line,
    });
  }

  if (
    section.kind === "design" ||
    (track.slug === "backend-system-design" && /^design\b/i.test(fixedPlain))
  ) {
    return createItem({
      kind: "design",
      label: fixedPlain,
      rawLabel,
      designType: /lld|low-level/i.test(section.title) ? "lld" : "hld",
      file,
      line,
    });
  }

  if (section.kind === "commands") {
    const codeMatch = text.match(/^`([^`]+)`$/);
    const command = codeMatch ? codeMatch[1].trim() : fixedPlain;
    return createItem({
      kind: "command",
      label: command,
      rawLabel,
      command,
      file,
      line,
    });
  }

  if (correctedLabel) {
    return createItem({
      kind: "concept",
      label: correctedLabel,
      rawLabel,
      file,
      line,
    });
  }

  if (
    /\?\s*$/.test(fixedPlain) ||
    /^(what|how|why|when|where|which|who|is|are|can|should|do|does|explain|describe|compare)\b/i.test(
      fixedPlain
    )
  ) {
    return createItem({
      kind: "question",
      label: fixedPlain,
      rawLabel,
      file,
      line,
    });
  }

  return createItem({
    kind: "concept",
    label: fixedPlain,
    rawLabel,
    file,
    line,
  });
}

function parseFile(config, warnings) {
  const filePath = path.join(TOPICS_DIR, config.file);
  const raw = fs
    .readFileSync(filePath, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const lines = raw.split("\n");

  const sections = [];
  let currentTop = null;
  let currentSub = null;
  let currentItem = null;
  let documentTitle = "";

  const pushSection = (rawTitle, level, lineNumber, parent) => {
    const parsed = parseHeading(rawTitle, level);
    const section = {
      id: "",
      slug: parsed.slug,
      anchor: parsed.slug,
      title: parsed.title,
      rawTitle,
      kind: inferSectionKind(parsed.title, config),
      ordinal: parsed.ordinal,
      tag: parsed.tag,
      items: [],
    };
    if (parent) {
      parent.children = parent.children ?? [];
      parent.children.push(section);
      return section;
    }
    sections.push(section);
    return section;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    const lineNumber = index + 1;
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim()) continue;
    if (/^---+$/.test(line.trim())) continue;

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      if (level === 1) {
        if (config.h1AsSections) {
          currentTop = pushSection(text, 1, lineNumber, null);
          currentSub = null;
          currentItem = null;
        } else if (!documentTitle) {
          documentTitle = text;
        } else {
          currentTop = pushSection(text, 1, lineNumber, null);
          currentSub = null;
          currentItem = null;
        }
      } else if (level === 2) {
        currentTop = pushSection(text, 2, lineNumber, null);
        currentSub = null;
        currentItem = null;
      } else if (level === 3) {
        if (!currentTop) {
          currentTop = pushSection(text, 3, lineNumber, null);
        } else {
          currentSub = pushSection(text, 3, lineNumber, currentTop);
        }
        currentItem = null;
      } else {
        warnings.push({
          file: config.file,
          line: lineNumber,
          message: `Unsupported heading level ${level}`,
        });
      }
      continue;
    }

    const list = line.match(/^(\s*)(\d+\.|[*+-])\s+(.*)$/);
    if (list) {
      const indent = list[1].length;
      const target = currentSub ?? currentTop;
      if (!target) {
        warnings.push({
          file: config.file,
          line: lineNumber,
          message: "List item outside a section",
        });
        continue;
      }
      const item = parseItem(list[3], {
        track: config,
        section: target,
        file: config.file,
        line: lineNumber,
      });
      if (indent >= 2 && currentItem) {
        currentItem.children.push(item);
      } else {
        target.items.push(item);
        currentItem = item;
      }
      continue;
    }

    warnings.push({
      file: config.file,
      line: lineNumber,
      message: `Unrecognized line: ${line.slice(0, 100)}`,
    });
  }

  for (const section of sections) {
    if (section.items.length === 0 && (!section.children || section.children.length === 0)) {
      warnings.push({
        file: config.file,
        line: 1,
        message: `Section "${section.title}" has no items`,
      });
    }
  }

  return {
    rawTitle: documentTitle || config.title,
    sections,
  };
}

function expandListChildren(item) {
  if (item.children.length === 1 && item.children[0].children.length === 0) {
    const child = item.children[0];
    const parts = child.label.split(/,\s+/).map((part) => part.trim()).filter(Boolean);
    if (
      parts.length >= 2 &&
      parts.every((part) => part.length <= 42) &&
      !/[;:?]|\.\s|\.$/.test(child.label)
    ) {
      item.children = parts.map((part) =>
        createItem({
          kind: "concept",
          label: applyItemFix(part),
          rawLabel: part,
          file: child.source.file,
          line: child.source.line,
        })
      );
    }
  }
  for (const child of item.children) expandListChildren(child);
}

function createTopicRegistry() {
  const byKey = new Map();
  const usedSlugs = new Set();
  const occurrences = new Map();

  return {
    slugFor(label) {
      const key = normalizeTitle(label) || slugify(label) || "topic";
      if (!byKey.has(key)) {
        const base = slugify(applyItemFix(label)) || `topic-${byKey.size + 1}`;
        let slug = base;
        let n = 2;
        while (usedSlugs.has(slug)) {
          slug = `${base}-${n}`;
          n += 1;
        }
        usedSlugs.add(slug);
        byKey.set(key, slug);
      }
      return byKey.get(key);
    },
    addOccurrence(item, track, section) {
      const key = normalizeTitle(item.label) || slugify(item.label) || "topic";
      if (!occurrences.has(key)) occurrences.set(key, []);
      occurrences.get(key).push({ item, track, section });
    },
    entries() {
      return [...occurrences.entries()];
    },
  };
}

function createDesignRegistry() {
  const used = new Set();
  return {
    slugFor(label) {
      const base = slugify(label) || "design";
      let slug = base;
      let n = 2;
      while (used.has(slug)) {
        slug = `${base}-${n}`;
        n += 1;
      }
      used.add(slug);
      return slug;
    },
  };
}

function finalizeItems(owner, track, topicRegistry, designRegistry) {
  owner.items.forEach((item, index) => {
    expandListChildren(item);
    assignItem(item, `${owner.id}/${index + 1}`, owner, track, topicRegistry, designRegistry);
  });
}

function assignItem(item, id, owner, track, topicRegistry, designRegistry) {
  item.id = id;
  item.anchor = slugify(id);
  item.topicSlug = topicRegistry.slugFor(item.label);
  if (item.kind === "design" || item.kind === "scenario") {
    item.designSlug = designRegistry.slugFor(item.label);
  }
  topicRegistry.addOccurrence(item, track, owner);
  item.children.forEach((child, index) => {
    assignItem(
      child,
      `${id}/${index + 1}`,
      owner,
      track,
      topicRegistry,
      designRegistry
    );
  });
}

function finalizeTrack(track, topicRegistry, designRegistry) {
  const usedSectionSlugs = new Set();
  for (const section of track.sections) {
    section.slug = uniqueSlug(section.slug, usedSectionSlugs);
    section.id = `${track.slug}/${section.slug}`;
    section.anchor = section.slug;
    if (section.children?.length) {
      for (const child of section.children) {
        child.slug = uniqueSlug(child.slug, usedSectionSlugs);
        child.id = `${track.slug}/${child.slug}`;
        child.anchor = child.slug;
        finalizeItems(child, track, topicRegistry, designRegistry);
      }
    }
    finalizeItems(section, track, topicRegistry, designRegistry);
  }
}

function flattenItems(section) {
  const result = [];
  for (const item of section.items) {
    result.push(item);
    result.push(...flattenChildren(item.children));
  }
  return result;
}

function flattenChildren(children) {
  const result = [];
  for (const item of children ?? []) {
    result.push(item);
    result.push(...flattenChildren(item.children));
  }
  return result;
}

function allSections(track) {
  const result = [];
  for (const section of track.sections) {
    result.push(section);
    if (section.children?.length) result.push(...section.children);
  }
  return result;
}

function allItems(track) {
  const result = [];
  for (const section of allSections(track)) {
    result.push(...flattenItems(section));
  }
  return result;
}

function tokensFor(text) {
  return normalizeTitle(text)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function promptsFor(topic) {
  const kind = KIND_PRIORITY.find((candidate) => topic.kinds.includes(candidate)) ?? "concept";
  const title = topic.title;

  if (kind === "command") {
    return [
      { id: "does", label: `What does ${title} do?` },
      { id: "flags", label: "Which flags or arguments matter most, and what are their risks?" },
      { id: "safe", label: "Show a safe example and explain exactly what it changes." },
      { id: "incident", label: "When would you reach for this during an incident?" },
    ];
  }

  if (kind === "design") {
    return [
      { id: "requirements", label: "Clarify functional and non-functional requirements." },
      { id: "estimates", label: "Estimate scale, storage, bandwidth, and latency targets." },
      { id: "api", label: "Define the core APIs, data model, and ownership boundaries." },
      { id: "architecture", label: "Sketch the high-level architecture and data flow." },
      { id: "bottlenecks", label: "Identify bottlenecks, failure modes, and scaling limits." },
      { id: "tradeoffs", label: "State the trade-offs and the alternatives you rejected." },
    ];
  }

  if (kind === "scenario") {
    return [
      { id: "diagnose", label: "How would you diagnose this symptom?" },
      { id: "evidence", label: "Which metrics, logs, or traces would confirm the cause?" },
      { id: "fix", label: "What is the immediate fix, and what is the durable fix?" },
      { id: "prevent", label: "How would you prevent it from happening again?" },
    ];
  }

  if (kind === "question" || kind === "challenge") {
    return [
      { id: "prompt", label: topic.summary || title },
      { id: "short", label: "Give the short interview answer." },
      { id: "deep", label: "Explain the internals and the trade-offs." },
      { id: "production", label: "Describe a production example or failure mode." },
      { id: "followups", label: "What follow-up questions would an interviewer ask?" },
    ];
  }

  return [
    { id: "define", label: `What is ${title}, in one or two sentences?` },
    { id: "why", label: `Why does ${title} exist? What problem does it solve?` },
    { id: "internals", label: `How does ${title} work internally?` },
    { id: "use", label: `When would you use ${title}, and when would you avoid it?` },
    { id: "tradeoffs", label: `What trade-offs does ${title} introduce in production?` },
    { id: "mistakes", label: `What are common mistakes or misconceptions about ${title}?` },
    { id: "scenario", label: `Describe a production scenario involving ${title} and how you would handle it.` },
  ];
}

function buildKeywords(topic) {
  return [
    topic.title,
    topic.summary ?? "",
    ...topic.kinds,
    ...topic.appearsIn.map((occurrence) => occurrence.context),
    ...topic.appearsIn.map((occurrence) => occurrence.trackSlug.replace(/-/g, " ")),
  ]
    .join(" ")
    .toLowerCase();
}

function computeRelated(topics, tracks) {
  const sectionItems = new Map();
  for (const track of tracks) {
    for (const section of allSections(track)) {
      sectionItems.set(
        section.id,
        flattenItems(section)
          .map((item) => item.topicSlug)
          .filter(Boolean)
      );
    }
  }

  const tokenIndex = new Map();
  for (const topic of topics) {
    for (const token of tokensFor(topic.title)) {
      if (!tokenIndex.has(token)) tokenIndex.set(token, new Set());
      tokenIndex.get(token).add(topic.slug);
    }
  }

  for (const topic of topics) {
    const scores = new Map();
    const first = topic.appearsIn[0];
    if (first) {
      for (const slug of sectionItems.get(first.sectionId) ?? []) {
        if (slug !== topic.slug) scores.set(slug, (scores.get(slug) ?? 0) + 4);
      }
    }
    for (const token of tokensFor(topic.title)) {
      for (const slug of tokenIndex.get(token) ?? []) {
        if (slug === topic.slug) continue;
        scores.set(slug, (scores.get(slug) ?? 0) + 1);
      }
    }
    topic.related = [...scores.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([slug]) => slug);
  }
}

function buildTopics(topicRegistry, tracks) {
  const topics = [];
  for (const [, occurrences] of topicRegistry.entries()) {
    const first = occurrences[0];
    const kinds = KIND_PRIORITY.filter((kind) =>
      occurrences.some((occurrence) => occurrence.item.kind === kind)
    );
    const summary =
      first.item.kind === "challenge"
        ? first.item.prompt
        : first.item.kind === "question"
          ? first.item.label
          : first.item.kind === "scenario"
            ? first.item.fix
            : undefined;

    const topic = {
      slug: first.item.topicSlug,
      title: first.item.label,
      kinds,
      prompts: promptsFor({ title: first.item.label, kinds, summary }),
      appearsIn: occurrences.map((occurrence) => ({
        trackSlug: occurrence.track.slug,
        sectionId: occurrence.section.id,
        itemId: occurrence.item.id,
        context: occurrence.section.title,
        href: `/tracks/${occurrence.track.slug}#${occurrence.section.anchor}`,
      })),
      related: [],
      authored: fs.existsSync(path.join(ANSWERS_DIR, `${first.item.topicSlug}.md`)),
      keywords: "",
      summary,
    };
    topic.keywords = buildKeywords(topic);
    topics.push(topic);
  }
  computeRelated(topics, tracks);
  return topics;
}

function buildSearchIndex(curriculum) {
  const entries = [];
  const seen = new Set();
  const push = (entry) => {
    if (seen.has(entry.id)) return;
    seen.add(entry.id);
    entries.push(entry);
  };

  for (const track of curriculum.tracks) {
    push({
      id: `track:${track.slug}`,
      type: "track",
      title: track.title,
      subtitle: track.description,
      href: `/tracks/${track.slug}`,
      keywords: `${track.title} ${track.description}`.toLowerCase(),
    });

    for (const section of allSections(track)) {
      push({
        id: `section:${section.id}`,
        type: "section",
        title: section.title,
        subtitle: track.title,
        href: `/tracks/${track.slug}#${section.anchor}`,
        keywords: `${section.title} ${track.title} ${section.kind}`.toLowerCase(),
      });

      for (const item of flattenItems(section)) {
        if (item.kind === "question" || item.kind === "challenge") {
          push({
            id: `question:${item.id}`,
            type: "question",
            title: item.label,
            subtitle: `${track.title} · ${section.title}`,
            href: `/questions#${item.anchor}`,
            keywords: `${item.label} ${item.prompt ?? ""} ${track.title} ${section.title}`.toLowerCase(),
          });
        }
        if (item.kind === "design" || item.kind === "scenario") {
          push({
            id: `design:${item.designSlug}`,
            type: "design",
            title: item.label,
            subtitle: `${item.kind === "design" ? item.designType?.toUpperCase() : "Scenario"} · ${track.title}`,
            href: `/system-design/${item.designSlug}`,
            keywords: `${item.label} ${item.fix ?? ""} ${track.title} ${section.title}`.toLowerCase(),
          });
        }
        if (item.kind === "command") {
          push({
            id: `command:${item.id}`,
            type: "command",
            title: item.command,
            subtitle: `${section.title} · ${track.title}`,
            href: `/commands#${item.anchor}`,
            keywords: `${item.command} ${section.title} ${track.title}`.toLowerCase(),
          });
        }
      }
    }
  }

  for (const topic of curriculum.topics) {
    push({
      id: `topic:${topic.slug}`,
      type: "topic",
      title: topic.title,
      subtitle: topic.appearsIn[0]?.context ?? "",
      href: `/topics/${topic.slug}`,
      keywords: topic.keywords,
    });
  }

  return entries;
}

function writeIfChanged(filePath, content) {
  if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === content) {
    return false;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  return true;
}

function main() {
  if (!fs.existsSync(TOPICS_DIR)) {
    throw new Error(`Topics directory not found: ${TOPICS_DIR}`);
  }

  const warnings = [];
  const topicRegistry = createTopicRegistry();
  const designRegistry = createDesignRegistry();

  const tracks = TRACKS.map((config) => {
    const parsed = parseFile(config, warnings);
    return {
      slug: config.slug,
      title: config.title,
      rawTitle: parsed.rawTitle,
      description: config.description,
      icon: config.icon,
      accent: config.accent,
      order: config.order,
      sourceFile: config.file,
      sections: parsed.sections,
    };
  }).sort((a, b) => a.order - b.order);

  for (const track of tracks) {
    finalizeTrack(track, topicRegistry, designRegistry);
  }

  for (const track of tracks) {
    for (const section of allSections(track)) {
      if (section.kind !== "outline") continue;
      const items = flattenItems(section);
      if (!items.length) continue;
      const questionCount = items.filter(
        (item) => item.kind === "question" || item.kind === "challenge"
      ).length;
      if (questionCount / items.length >= 0.6) {
        section.kind = "questions";
      }
    }
  }

  const topics = buildTopics(topicRegistry, tracks);

  for (const track of tracks) {
    const items = allItems(track);
    track.stats = {
      sections: allSections(track).length,
      items: items.length,
      questions: items.filter((item) => item.kind === "question" || item.kind === "challenge").length,
      designs: items.filter((item) => item.kind === "design").length,
      commands: items.filter((item) => item.kind === "command").length,
      scenarios: items.filter((item) => item.kind === "scenario").length,
      challenges: items.filter((item) => item.kind === "challenge").length,
    };
  }

  const allItemsFlat = tracks.flatMap((track) => allItems(track));
  const stats = {
    tracks: tracks.length,
    sections: tracks.reduce((total, track) => total + track.stats.sections, 0),
    items: allItemsFlat.length,
    topics: topics.length,
    questions: allItemsFlat.filter((item) => item.kind === "question").length,
    designs: allItemsFlat.filter((item) => item.kind === "design").length,
    commands: allItemsFlat.filter((item) => item.kind === "command").length,
    scenarios: allItemsFlat.filter((item) => item.kind === "scenario").length,
    challenges: allItemsFlat.filter((item) => item.kind === "challenge").length,
  };

  const curriculum = {
    version: 1,
    generatedAt: new Date(
      Math.max(
        ...TRACKS.map((config) =>
          fs.statSync(path.join(TOPICS_DIR, config.file)).mtimeMs
        )
      )
    ).toISOString(),
    tracks,
    topics,
    warnings,
    stats,
    sources: tracks.map((track) => ({
      file: track.sourceFile,
      trackSlug: track.slug,
      sections: track.stats.sections,
      items: track.stats.items,
    })),
  };

  const curriculumPath = path.join(CONTENT_DIR, "curriculum.json");
  const searchPath = path.join(PUBLIC_DIR, "search-index.json");
  const searchIndex = buildSearchIndex(curriculum);

  const wroteCurriculum = writeIfChanged(curriculumPath, JSON.stringify(curriculum));
  const wroteSearch = writeIfChanged(searchPath, JSON.stringify(searchIndex));

  console.log("Interview Stack content build");
  console.log("-----------------------------");
  for (const track of tracks) {
    console.log(
      `${track.title.padEnd(32)} ${String(track.stats.sections).padStart(3)} sections  ${String(track.stats.items).padStart(4)} items`
    );
  }
  console.log(
    `\nTOTAL: ${stats.tracks} tracks, ${stats.sections} sections, ${stats.items} items, ${stats.topics} topics`
  );
  console.log(
    `Kinds: ${stats.questions} questions, ${stats.challenges} challenges, ${stats.designs} designs, ${stats.scenarios} scenarios, ${stats.commands} commands`
  );
  console.log(
    `\n${wroteCurriculum ? "Wrote" : "Unchanged"} ${path.relative(ROOT, curriculumPath)}`
  );
  console.log(
    `${wroteSearch ? "Wrote" : "Unchanged"} ${path.relative(ROOT, searchPath)} (${searchIndex.length} entries)`
  );
  if (warnings.length) {
    console.log(`\nWarnings (${warnings.length}):`);
    for (const warning of warnings.slice(0, 30)) {
      console.log(`  ${warning.file}:${warning.line} — ${warning.message}`);
    }
    if (warnings.length > 30) {
      console.log(`  ... and ${warnings.length - 30} more`);
    }
  }
  console.log("");
}

main();
