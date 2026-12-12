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

const CALLOUTS = {
  note: { style: "note", label: "Note" },
  info: { style: "info", label: "Info" },
  tip: { style: "tip", label: "Tip" },
  hint: { style: "tip", label: "Hint" },
  important: { style: "important", label: "Important" },
  warning: { style: "warning", label: "Warning" },
  caution: { style: "danger", label: "Caution" },
  danger: { style: "danger", label: "Danger" },
  error: { style: "danger", label: "Error" },
};

const CALLOUT_ICONS = {
  note: '<path d="M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9Z"/><path d="M15 3v6h6"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  tip: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2Z"/>',
  important:
    '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  warning:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  danger:
    '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
};

function calloutIcon(style) {
  return `<span class="callout-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CALLOUT_ICONS[style]}</svg></span>`;
}

function parseCallout(paragraph) {
  const text = hastToString(paragraph).trimStart();
  const alert = text.match(/^\[!([A-Za-z]+)\]\s*/);
  const shorthand = text.match(
    /^(Hint|Note|Info|Tip|Warning|Caution|Danger|Error|Important)\s*:\s*/i
  );
  const candidate = alert
    ? { meta: CALLOUTS[alert[1].toLowerCase()], length: alert[0].length }
    : shorthand
      ? { meta: CALLOUTS[shorthand[1].toLowerCase()], length: shorthand[0].length }
      : null;
  return candidate?.meta ? candidate : null;
}

function stripLeadingText(node, count) {
  let remaining = count;
  while (remaining > 0 && node.children.length) {
    const child = node.children[0];
    if (child.type === "text") {
      if (child.value.length <= remaining) {
        remaining -= child.value.length;
        node.children.shift();
      } else {
        child.value = child.value.slice(remaining);
        remaining = 0;
      }
      continue;
    }
    if (child.type === "element") {
      const length = hastToString(child).length;
      if (length <= remaining) {
        remaining -= length;
        node.children.shift();
        continue;
      }
      stripLeadingText(child, remaining);
      remaining = 0;
      continue;
    }
    break;
  }

  if (node.children[0]?.type === "text") {
    node.children[0].value = node.children[0].value.replace(/^\s+/, "");
  }
  node.children = node.children.filter(
    (child) => !(child.type === "text" && child.value.length === 0)
  );
}

function rehypeCallouts() {
  return () => (tree) => {
    visit(tree, "element", (node, index, parent) => {
      if (!parent || index === undefined) return;
      if (node.tagName !== "blockquote") return;

      const first = node.children.find(
        (child) => child.type === "element" && child.tagName === "p"
      );
      if (!first) return;

      const callout = parseCallout(first);
      if (!callout) return;

      stripLeadingText(first, callout.length);
      const firstIndex = node.children.indexOf(first);
      const body = node.children.slice(
        first.children.length ? firstIndex : firstIndex + 1
      );
      const style = callout.meta.style;

      parent.children[index] = {
        type: "element",
        tagName: "aside",
        properties: {
          className: ["callout", `callout-${style}`],
          role: "note",
          ariaLabel: callout.meta.label,
        },
        children: [
          { type: "raw", value: calloutIcon(style) },
          {
            type: "element",
            tagName: "div",
            properties: { className: ["callout-body"] },
            children: [
              {
                type: "element",
                tagName: "p",
                properties: { className: ["callout-title"] },
                children: [{ type: "text", value: callout.meta.label }],
              },
              ...body,
            ],
          },
        ],
      };
    });
  };
}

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

function parseFenceAttribute(meta, name) {
  if (!meta) return undefined;
  const pattern = new RegExp(
    `${name}\\s*=\\s*(?:"([^"]+)"|'([^']+)'|(\\S+))`,
    "i"
  );
  const match = String(meta).match(pattern);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

function parseFenceTitle(meta) {
  return parseFenceAttribute(meta, "title");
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

function remarkCodeTabs() {
  return () => (tree) => {
    visit(tree, "code", (node) => {
      const group = parseFenceAttribute(node.meta, "group");
      if (!group) return;

      const label =
        parseFenceAttribute(node.meta, "tab") ?? node.lang ?? "Code";
      const groupTitle = parseFenceAttribute(node.meta, "groupTitle");

      node.data = {
        ...(node.data ?? {}),
        hProperties: {
          ...(node.data?.hProperties ?? {}),
          "data-code-tab-group": group,
          "data-code-tab-label": label,
          ...(groupTitle ? { "data-code-tab-group-title": groupTitle } : {}),
        },
      };
    });
  };
}

function codeTabMeta(node) {
  if (node?.type !== "element" || node.tagName !== "pre") return null;
  const code = node.children.find(
    (child) => child.type === "element" && child.tagName === "code"
  );
  if (!code) return null;

  const properties = code.properties ?? {};
  const group =
    properties["data-code-tab-group"] ?? properties.dataCodeTabGroup;
  if (!group) return null;

  const label =
    properties["data-code-tab-label"] ?? properties.dataCodeTabLabel ?? "Code";
  const title =
    properties["data-code-tab-group-title"] ??
    properties.dataCodeTabGroupTitle;

  return {
    group: String(group),
    label: String(label),
    title: title ? String(title) : undefined,
  };
}

function makeCodeTabs(preNodes, meta, state) {
  state.codeTabCounter += 1;
  const base = `code-tabs-${state.codeTabCounter}`;
  const title = meta.title ?? "Code examples";

  const tabs = preNodes.map((pre, index) => ({
    pre,
    label: codeTabMeta(pre)?.label ?? "Code",
    id: `${base}-tab-${index}`,
    panelId: `${base}-panel-${index}`,
  }));

  return {
    type: "element",
    tagName: "div",
    properties: { className: ["code-tabs"], "data-code-tabs": "" },
    children: [
      {
        type: "element",
        tagName: "div",
        properties: {
          className: ["code-tabs-list"],
          role: "tablist",
          ariaLabel: title,
        },
        children: tabs.map((tab, index) => ({
          type: "element",
          tagName: "button",
          properties: {
            type: "button",
            role: "tab",
            id: tab.id,
            className: ["code-tabs-tab"],
            ariaControls: tab.panelId,
            ariaSelected: index === 0 ? "true" : "false",
            tabIndex: index === 0 ? 0 : -1,
          },
          children: [{ type: "text", value: tab.label }],
        })),
      },
      ...tabs.map((tab, index) => ({
        type: "element",
        tagName: "div",
        properties: {
          role: "tabpanel",
          id: tab.panelId,
          className: ["code-tabs-panel"],
          ariaLabelledBy: tab.id,
          ...(index === 0 ? {} : { hidden: true }),
        },
        children: [tab.pre],
      })),
    ],
  };
}

function rehypeCodeTabs(state) {
  return () => (tree) => {
    const walk = (parent) => {
      if (!Array.isArray(parent.children)) return;
      const next = [];

      for (let index = 0; index < parent.children.length; index += 1) {
        const child = parent.children[index];
        const meta = codeTabMeta(child);

        if (meta) {
          const group = [child];
          let cursor = index + 1;

          while (cursor < parent.children.length) {
            const candidate = parent.children[cursor];

            if (candidate.type === "text" && !candidate.value.trim()) {
              cursor += 1;
              continue;
            }

            const nextMeta = codeTabMeta(candidate);
            if (!nextMeta || nextMeta.group !== meta.group) break;

            group.push(candidate);
            cursor += 1;
          }

          if (group.length > 1) {
            next.push(makeCodeTabs(group, meta, state));
            index = cursor - 1;
            continue;
          }
        }

        if (child.children) walk(child);
        next.push(child);
      }

      parent.children = next;
    };

    walk(tree);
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

function rehypeTables() {
  return () => (tree) => {
    visit(tree, "element", (node, index, parent) => {
      if (!parent || index === undefined) return;
      if (node.tagName !== "table") return;
      const className = parent.properties?.className;
      if (Array.isArray(className) && className.includes("table-scroll")) return;
      parent.children[index] = {
        type: "element",
        tagName: "div",
        properties: { className: ["table-scroll"] },
        children: [node],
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
    codeTabCounter: 0,
    diagramPrefix: options.diagramPrefix ?? "",
    highlighter: await getHighlighter(),
  };

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMermaid(state))
    .use(remarkCodeTabs())
    .use(remarkRehype)
    .use(rehypeMermaid(state))
    .use(rehypeCodeTabs(state))
    .use(rehypeCallouts())
    .use(rehypeTables())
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

export async function highlightCode(code, language = "text") {
  const highlighter = await getHighlighter();
  const resolvedLanguage = LANG_ALIASES[language] ?? language;
  const loaded = highlighter.getLoadedLanguages();
  let highlighted;
  try {
    highlighted = loaded.includes(resolvedLanguage)
      ? highlighter.codeToHtml(String(code), {
          lang: resolvedLanguage,
          themes: THEMES,
          defaultColor: false,
        })
      : `<pre class="shiki plain"><code>${escapeHtml(code)}</code></pre>`;
  } catch {
    highlighted = `<pre class="shiki plain"><code>${escapeHtml(code)}</code></pre>`;
  }
  return `<div class="code-block" data-language="${escapeAttribute(language)}">${highlighted}<button type="button" class="code-copy" aria-label="Copy code">Copy</button></div>`;
}
