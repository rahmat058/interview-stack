import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { renderNodes } from "./markdown.mjs";
import { slugify, stripInlineMarkdown, uniqueSlug } from "./slug.mjs";

const OPTION_COUNT = 4;
const MAX_OPTION_LENGTH = 180;
const FORBIDDEN_OPTION_PATTERNS = [
  /^all of the above\b/i,
  /^none of the above\b/i,
  /^both [a-d] and [a-d]\b/i,
];

function nodeText(node) {
  if (!node) return "";
  if (typeof node.value === "string") return node.value;
  if (Array.isArray(node.children)) return node.children.map(nodeText).join("");
  return "";
}

function labelFromParagraph(node) {
  if (node.type !== "paragraph") return null;
  const first = node.children[0];
  if (first.type !== "strong") return null;

  const label = nodeText(first).trim().replace(/:$/, "").toLowerCase();
  let key = null;
  if (label === "short answer") key = "short";
  else if (label === "detailed answer") key = "detailed";
  else if (label === "follow-up questions" || label === "followup questions") {
    key = "followUps";
  } else if (label === "options" || label === "choices") key = "options";
  else if (label === "common mistakes") key = "mistakes";
  if (!key) return null;

  const rest = node.children.slice(1).map((child) => ({ ...child }));
  while (rest.length && rest[0].type === "break") rest.shift();
  if (rest.length && rest[0].type === "text") {
    rest[0] = { ...rest[0], value: rest[0].value.replace(/^\s+/, "") };
    if (!rest[0].value) rest.shift();
  }

  return {
    key,
    rest: rest.length ? [{ type: "paragraph", children: rest }] : [],
  };
}

function metadataFromParagraph(node) {
  if (node.type !== "paragraph" || !node.children.length) return [];
  const entries = [];

  node.children.forEach((child, index) => {
    if (child.type !== "strong") return;
    const head = nodeText(child).trim().toLowerCase();
    const key =
      head === "difficulty:"
        ? "difficulty"
        : head === "tags:"
          ? "tags"
          : head === "topic:"
            ? "topic"
            : null;
    if (!key) return;

    let value = "";
    for (let next = index + 1; next < node.children.length; next += 1) {
      const candidate = node.children[next];
      if (candidate.type === "strong") break;
      const text = nodeText(candidate).trim();
      if (text) value += `${value ? " " : ""}${text}`;
    }
    entries.push({ key, value });
  });

  return entries;
}

function collectOptions(nodes) {
  const options = [];
  for (const node of nodes) {
    if (node.type !== "list") continue;
    for (const item of node.children) {
      const text = stripInlineMarkdown(nodeText(item)).trim();
      if (!text) continue;
      options.push({ text, correct: item.checked === true });
    }
  }
  return options;
}

function splitQuestions(markdown) {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(String(markdown ?? ""));
  const blocks = [];
  let current = null;

  for (const node of tree.children) {
    if (node.type === "heading" && node.depth === 2) {
      if (current) blocks.push(current);
      current = {
        title: nodeText(node).replace(/\s+/g, " ").trim(),
        line: node.position?.start?.line ?? 0,
        nodes: [],
      };
      continue;
    }
    if (current) current.nodes.push(node);
  }

  if (current) blocks.push(current);
  return blocks;
}

export async function parseQuestionFile(markdown) {
  const questions = [];

  for (const block of splitQuestions(markdown)) {
    const title = stripInlineMarkdown(block.title);
    if (!title) continue;

    const labels = [];
    let promptNodes = [];
    const metadata = {};
    let currentLabel = null;
    const sections = {
      options: [],
      short: [],
      detailed: [],
      followUps: [],
      mistakes: [],
    };

    for (const node of block.nodes) {
      const label = labelFromParagraph(node);
      if (label) {
        currentLabel = label.key;
        labels.push(label.key);
        if (label.rest.length) sections[label.key].push(...label.rest);
        continue;
      }

      const meta = metadataFromParagraph(node);
      if (meta.length && !currentLabel) {
        for (const entry of meta) metadata[entry.key] = entry.value;
        continue;
      }

      if (currentLabel) {
        sections[currentLabel].push(node);
      } else {
        promptNodes.push(node);
      }
    }

    const difficultySource = String(metadata.difficulty ?? "");
    const difficultyMatch = difficultySource
      .toLowerCase()
      .match(/\b(beginner|intermediate|advanced)\b/);
    if (!difficultyMatch) {
      throw new Error(
        `Question "${title}" needs a difficulty of beginner, intermediate, or advanced`
      );
    }

    const tags = String(metadata.tags ?? "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    if (!tags.length) {
      throw new Error(`Question "${title}" needs at least one tag`);
    }

    const topicSlug = String(metadata.topic ?? "").trim() || null;

    const optionEntries = collectOptions(sections.options);
    if (optionEntries.length !== OPTION_COUNT) {
      throw new Error(
        `Question "${title}" needs exactly ${OPTION_COUNT} options (found ${optionEntries.length})`
      );
    }
    const correctCount = optionEntries.filter((option) => option.correct).length;
    if (correctCount !== 1) {
      throw new Error(
        `Question "${title}" must mark exactly one option with [x] (found ${correctCount})`
      );
    }
    const normalizedOptions = optionEntries.map((option) =>
      option.text.replace(/\s+/g, " ").trim().toLowerCase()
    );
    if (new Set(normalizedOptions).size !== normalizedOptions.length) {
      throw new Error(`Question "${title}" has duplicate option text`);
    }
    for (const option of optionEntries) {
      if (option.text.length > MAX_OPTION_LENGTH) {
        throw new Error(
          `Question "${title}" has an option longer than ${MAX_OPTION_LENGTH} characters`
        );
      }
      if (FORBIDDEN_OPTION_PATTERNS.some((pattern) => pattern.test(option.text))) {
        throw new Error(
          `Question "${title}" uses a forbidden option ("All/None of the above")`
        );
      }
    }

    const prefix = `${slugify(title) || "question"}-${questions.length + 1}`;
    const rendered = {
      prompt: promptNodes.length
        ? await renderNodes(promptNodes, { diagramPrefix: `${prefix}-prompt-` })
        : null,
      short: await renderNodes(sections.short, { diagramPrefix: `${prefix}-short-` }),
      detailed: await renderNodes(sections.detailed, {
        diagramPrefix: `${prefix}-detail-`,
      }),
      followUps: await renderNodes(sections.followUps, {
        diagramPrefix: `${prefix}-follow-`,
      }),
      mistakes: await renderNodes(sections.mistakes, {
        diagramPrefix: `${prefix}-mistake-`,
      }),
    };

    if (!rendered.short.html.trim()) {
      throw new Error(`Question "${title}" needs a Short answer section`);
    }
    if (!rendered.detailed.html.trim()) {
      throw new Error(`Question "${title}" needs a Detailed answer section`);
    }
    if (!rendered.followUps.html.trim()) {
      throw new Error(`Question "${title}" needs a Follow-up questions section`);
    }
    if (!rendered.mistakes.html.trim()) {
      throw new Error(`Question "${title}" needs a Common mistakes section`);
    }

    questions.push({
      title,
      slugBase: slugify(title) || "question",
      line: block.line,
      topicSlug,
      difficulty: difficultyMatch[1],
      tags,
      options: optionEntries.map((option) => option.text),
      correctOption: optionEntries.findIndex((option) => option.correct),
      hasShortAnswer: true,
      hasDetailedAnswer: true,
      answerText: rendered.short.plainText,
      detailedText: rendered.detailed.plainText,
      promptHtml: rendered.prompt?.html ?? "",
      shortAnswerHtml: rendered.short.html,
      detailedAnswerHtml: rendered.detailed.html,
      followUpHtml: rendered.followUps.html,
      mistakesHtml: rendered.mistakes.html,
      diagrams: [
        ...(rendered.prompt?.diagrams ?? []),
        ...rendered.short.diagrams,
        ...rendered.detailed.diagrams,
        ...rendered.followUps.diagrams,
        ...rendered.mistakes.diagrams,
      ],
    });
  }

  const used = new Set();
  for (const question of questions) {
    question.slug = uniqueSlug(question.slugBase, used);
  }

  return questions;
}
