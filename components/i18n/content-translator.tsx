"use client";

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { translateContent } from "@/lib/i18n/content-translate";
import { useDomReady } from "@/lib/i18n/use-dom-ready";

function findContentRoot(node: Node): HTMLElement | null {
  if (!(node instanceof HTMLElement)) return null;
  if (node.matches("[data-content-translate]")) return node;
  return node.closest<HTMLElement>("[data-content-translate]");
}

export function ContentTranslator() {
  const { i18n } = useTranslation();
  const ready = useDomReady();
  const language = i18n.resolvedLanguage === "bn" ? "bn" : "en";

  useEffect(() => {
    if (!ready) return;

    const controller = new AbortController();
    const activeRoots = new WeakSet<HTMLElement>();

    const translateRoot = async (root: HTMLElement) => {
      if (activeRoots.has(root) || controller.signal.aborted) return;
      activeRoots.add(root);
      try {
        await translateContent(root, language, controller.signal);
      } finally {
        activeRoots.delete(root);
      }
    };

    const roots = Array.from(
      document.querySelectorAll<HTMLElement>("[data-content-translate]")
    );
    void (async () => {
      for (const root of roots) {
        if (controller.signal.aborted) return;
        await translateRoot(root);
      }
    })();

    if (language !== "bn") {
      return () => controller.abort();
    }

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of Array.from(mutation.addedNodes)) {
          const root = findContentRoot(node);
          if (root) void translateRoot(root);
        }
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      controller.abort();
      observer.disconnect();
    };
  }, [ready, i18n, language]);

  return null;
}
