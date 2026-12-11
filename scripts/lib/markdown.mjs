import { createHighlighter } from "shiki";
import { toString as hastToString } from "hast-util-to-string";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { slugify, uniqueSlug } from "./slug.mjs";

const THEMES = { light: "github-light", dark: "github-dark" };
const LANGS = [
  "javascript",
  "typescript",
  "jsx",
  "tsx",
  "json",
  "bash",
  "http",
  "sql",
  "lua",
  "yaml",
  "diff",
  "css",
  "html",
  "markdown",
];

const LANG_ALIASES = {
  js: "javascript",
  ts: "typescript",
  sh: "bash",
  shell: "bash",
  console: "bash",
  yml: "yaml",
  md: "markdown",
};

let highlighterPromise;

function getHighlighter() {
  highlighterPromise ??= createHighlighter({ themes: Object.values(THEMES), langs: LANGS });
  return highlighterPromise;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/"/g, "&quot;");
}

function parseFenceTitle(meta) {
  if (!meta) return undefined;
  const match = String(meta).match(/title\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

function remarkMermaid(state) {
  return () => (tree) => {
    visit(tree, "code", (node) => {
      if (String(node.lang ?? "").toLowerCase() !== "mermaid") return;
      state.counter += 1;
      const id = `${state.diagramPrefix}m-${state.counter}`;
      const caption = parseFenceTitle(node.meta);
      state.diagrams.push({ id, code: node.value, ...(caption ? { caption } : {}) });
      node.data = {
        ...(node.data ?? {}),
        hProperties: {
          ...(node.data?.hProperties ?? {}),
          "data-mermaid-id": id,
        },
      };
    });
  };
}

function rehypeMermaid(state) {
  return () => (tree) => {
    visit(tree, "element", (node, index, parent) => {
      if (!parent || index === undefined) return;
      if (node.tagName !== "pre") return;

      const code = node.children.find(
        (child) => child.type === "element" && child.tagName === "code"
      );
      const id =
        code?.properties?.["data-mermaid-id"] ??
        code?.properties?.dataMermaidId ??
        undefined;
      if (!id) return;

      const diagram = state.diagrams.find((entry) => entry.id === id);
      if (!diagram) return;

      const children = [
        {
          type: "element",
          tagName: "div",
          properties: { className: ["mermaid-render"] },
          children: [
            {
              type: "element",
              tagName: "pre",
              properties: { className: ["mermaid-fallback"] },
              children: [{ type: "text", value: diagram.code }],
            },
          ],
        },
      ];

      if (diagram.caption) {
        children.push({
          type: "element",
          tagName: "figcaption",
          properties: {},
          children: [{ type: "text", value: diagram.caption }],
        });
      }

      parent.children[index] = {
        type: "element",
        tagName: "figure",
        properties: {
          className: ["mermaid-block"],
          "data-mermaid-id": id,
          ariaLabel: diagram.caption ?? "Diagram",
        },
        children,
      };
    });
  };
}

function rehypeHeadings(state) {
  return () => (tree) => {
    const used = new Set();
    visit(tree, "element", (node) => {
      if (!/^h[2-6]$/.test(node.tagName)) return;
      const text = hastToString(node).replace(/\s+/g, " ").trim();
      if (!text) return;

      const id = uniqueSlug(slugify(text), used);
      node.properties = { ...(node.properties ?? {}), id };

      if (node.tagName === "h2" || node.tagName === "h3") {
        state.headings.push({ id, text, depth: Number(node.tagName[1]) });
      }

      node.children.push({
        type: "element",
        tagName: "a",
        properties: {
          href: `#${id}`,
          className: ["heading-anchor"],
          ariaHidden: true,
          tabIndex: -1,
        },
        children: [{ type: "text", value: "#" }],
      });
    });
  };
}

function rehypeCodeBlocks(state) {
  return () => (tree) => {
    visit(tree, "element", (node, index, parent) => {
      if (!parent || index === undefined) return;
      if (node.tagName !== "pre") return;

      const codeNode = node.children.find(
        (child) => child.type === "element" && child.tagName === "code"
      );
      if (!codeNode) return;
      if (
        codeNode.properties?.["data-mermaid-id"] ||
        codeNode.properties?.dataMermaidId
      ) {
        return;
      }

      const className = codeNode.properties?.className;
      const classes = Array.isArray(className) ? className.map(String) : [];
      const languageClass = classes.find((name) => name.startsWith("language-"));
      const rawLanguage = languageClass ? languageClass.slice("language-".length) : "text";
      const language = LANG_ALIASES[rawLanguage] ?? rawLanguage;
      const code = hastToString(codeNode);

      let highlighted;
      const loaded = state.highlighter.getLoadedLanguages();
      const resolvedLanguage = loaded.includes(language) ? language : undefined;
      try {
        highlighted = resolvedLanguage
          ? state.highlighter.codeToHtml(code, {
              lang: resolvedLanguage,
              themes: THEMES,
              defaultColor: false,
            })
          : `<pre class="shiki plain"><code>${escapeHtml(code)}</code></pre>`;
      } catch {
        highlighted = `<pre class="shiki plain"><code>${escapeHtml(code)}</code></pre>`;
      }

      parent.children[index] = {
        type: "raw",
        value: `<div class="code-block" data-language="${escapeAttribute(rawLanguage)}">${highlighted}<button type="button" class="code-copy" aria-label="Copy code">Copy</button></div>`,
      };
    });
  };
}

async function renderTree(tree, options = {}) {
  const state = {
    headings: [],
    diagrams: [],
    counter: 0,
    diagramPrefix: options.diagramPrefix ?? "",
    highlighter: await getHighlighter(),
  };

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMermaid(state))
    .use(remarkRehype)
    .use(rehypeMermaid(state))
    .use(rehypeHeadings(state))
    .use(rehypeCodeBlocks(state))
    .use(rehypeStringify, { allowDangerousHtml: true });

  const hast = await processor.run(tree);
  const html = processor.stringify(hast);
  const plainText = hastToString(hast).replace(/\s+/g, " ").trim();

  return {
    html,
    headings: state.headings,
    diagrams: state.diagrams,
    plainText,
  };
}

export async function renderMarkdown(markdown, options = {}) {
  const processor = unified().use(remarkParse).use(remarkGfm);
  const tree = processor.parse(String(markdown ?? ""));
  return renderTree(tree, options);
}

export async function renderNodes(nodes, options = {}) {
  return renderTree({ type: "root", children: nodes ?? [] }, options);
}
