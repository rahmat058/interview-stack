"use client";

import { useEffect } from "react";
import type { LessonDiagram } from "@/lib/content/lesson-types";

let mermaidPromise: Promise<typeof import("mermaid").default> | null = null;

function loadMermaid() {
  mermaidPromise ??= import("mermaid").then((module) => module.default);
  return mermaidPromise;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Headless browsers and unfocused documents can reject the async API.
    }
  }

  const area = document.createElement("textarea");
  area.value = value;
  area.style.position = "fixed";
  area.style.opacity = "0";
  area.style.pointerEvents = "none";
  document.body.appendChild(area);
  area.focus();
  area.select();
  const copied = document.execCommand("copy");
  area.remove();
  if (!copied) throw new Error("copy failed");
}

function themeVariables() {
  const styles = getComputedStyle(document.documentElement);
  const value = (name: string, fallback: string) =>
    styles.getPropertyValue(name).trim() || fallback;

  return {
    background: value("--surface", "#0e1117"),
    primaryColor: value("--surface-2", "#141922"),
    primaryTextColor: value("--foreground", "#e8ecf4"),
    primaryBorderColor: value("--border-strong", "#2f3a4d"),
    lineColor: value("--muted", "#8f9bb0"),
    secondaryColor: value("--surface-2", "#141922"),
    tertiaryColor: value("--surface-3", "#1b2230"),
    fontFamily: value("--font-geist-sans", "sans-serif"),
  };
}

export function LessonInteractions({
  articleId,
  diagrams,
}: {
  articleId: string;
  diagrams: LessonDiagram[];
}) {
  useEffect(() => {
    const article = document.getElementById(articleId);
    if (!article) return;

    let timer: number | undefined;

    const onClick = async (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const button = target?.closest<HTMLButtonElement>(".code-copy");
      if (!button || !article.contains(button)) return;

      const block = button.closest(".code-block");
      const pre = block?.querySelector("pre");
      if (!pre) return;

      try {
        await copyText(pre.textContent ?? "");
        const previous = button.textContent ?? "Copy";
        button.textContent = "Copied";
        button.dataset.copied = "true";
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          button.textContent = previous;
          delete button.dataset.copied;
        }, 1600);
      } catch {
        button.textContent = "Copy failed";
      }
    };

    article.addEventListener("click", onClick);
    return () => {
      article.removeEventListener("click", onClick);
      window.clearTimeout(timer);
    };
  }, [articleId]);

  useEffect(() => {
    const article = document.getElementById(articleId);
    if (!article) return;

    const activate = (tab: HTMLElement) => {
      const tablist = tab.closest<HTMLElement>('[role="tablist"]');
      const container = tablist?.parentElement;
      if (!tablist || !container) return;

      const tabs = [...tablist.querySelectorAll<HTMLElement>('[role="tab"]')];
      const panels = [
        ...container.querySelectorAll<HTMLElement>('[role="tabpanel"]'),
      ];
      const activeIndex = tabs.indexOf(tab);
      if (activeIndex === -1) return;

      tabs.forEach((item, index) => {
        item.setAttribute(
          "aria-selected",
          index === activeIndex ? "true" : "false"
        );
        item.tabIndex = index === activeIndex ? 0 : -1;
      });

      panels.forEach((panel, index) => {
        if (index === activeIndex) panel.removeAttribute("hidden");
        else panel.setAttribute("hidden", "");
      });
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const tab = target?.closest<HTMLElement>('[role="tab"]');
      if (!tab || !article.contains(tab)) return;
      activate(tab);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const tab = target?.closest<HTMLElement>('[role="tab"]');
      if (!tab || !article.contains(tab)) return;

      const tablist = tab.closest<HTMLElement>('[role="tablist"]');
      if (!tablist) return;

      const tabs = [...tablist.querySelectorAll<HTMLElement>('[role="tab"]')];
      const current = tabs.indexOf(tab);
      if (current === -1) return;

      event.preventDefault();
      const next =
        event.key === "ArrowRight"
          ? (current + 1) % tabs.length
          : event.key === "ArrowLeft"
            ? (current - 1 + tabs.length) % tabs.length
            : event.key === "Home"
              ? 0
              : tabs.length - 1;

      tabs[next]?.focus();
      if (tabs[next]) activate(tabs[next]);
    };

    article.addEventListener("click", onClick);
    article.addEventListener("keydown", onKeyDown);
    return () => {
      article.removeEventListener("click", onClick);
      article.removeEventListener("keydown", onKeyDown);
    };
  }, [articleId]);

  useEffect(() => {
    if (!diagrams.length) return;
    const article = document.getElementById(articleId);
    if (!article) return;

    let cancelled = false;
    let renderCount = 0;
    let chain = Promise.resolve();
    let scheduled = false;

    const renderAll = async () => {
      const mermaid = await loadMermaid();
      if (cancelled) return;

      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        themeVariables: themeVariables(),
        flowchart: { nodeSpacing: 24, rankSpacing: 34, curve: "basis" },
      });

      renderCount += 1;

      for (const diagram of diagrams) {
        if (cancelled) return;
        const figure = article.querySelector<HTMLElement>(
          `[data-mermaid-id="${diagram.id}"]`
        );
        const target = figure?.querySelector<HTMLElement>(".mermaid-render");
        if (!figure || !target) continue;

        const details = figure.closest("details");
        if (details && !details.open) continue;

        try {
          const { svg } = await mermaid.render(
            `mermaid-${diagram.id.replace(/[^a-zA-Z0-9_-]/g, "-")}-${renderCount}`,
            diagram.code
          );
          if (cancelled) return;
          target.innerHTML = svg;
          target.querySelector("svg")?.setAttribute("role", "img");
          figure.dataset.rendered = "true";
          delete figure.dataset.error;
        } catch {
          target.innerHTML = `<pre class="mermaid-fallback">${escapeHtml(diagram.code)}</pre>`;
          figure.dataset.error = "true";
          delete figure.dataset.rendered;
        }
      }
    };

    const scheduleRender = () => {
      if (scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(() => {
        scheduled = false;
        chain = chain.then(renderAll).catch(() => {});
      });
    };

    scheduleRender();

    const disclosureSet = new Set<HTMLDetailsElement>(
      article.querySelectorAll("details")
    );
    article.querySelectorAll<HTMLElement>("[data-mermaid-id]").forEach((figure) => {
      const details = figure.closest("details");
      if (details) disclosureSet.add(details);
    });
    const disclosures = [...disclosureSet];
    const onToggle = () => scheduleRender();
    disclosures.forEach((details) => details.addEventListener("toggle", onToggle));

    const observer = new MutationObserver((mutations) => {
      if (
        mutations.some(
          (mutation) =>
            mutation.type === "attributes" && mutation.attributeName === "data-theme"
        )
      ) {
        scheduleRender();
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      cancelled = true;
      observer.disconnect();
      disclosures.forEach((details) =>
        details.removeEventListener("toggle", onToggle)
      );
    };
  }, [articleId, diagrams]);

  return null;
}
