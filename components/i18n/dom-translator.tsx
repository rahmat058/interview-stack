"use client";

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useDomReady } from "@/lib/i18n/use-dom-ready";

const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "CODE",
  "PRE",
  "TEXTAREA",
  "INPUT",
  "SELECT",
  "OPTION",
  "KBD",
  "SVG",
]);

const ATTRIBUTES = ["placeholder", "aria-label", "title", "alt"] as const;

const SKIP_SELECTOR = "[data-no-translate], [data-content-translate]";

const textOriginals = new WeakMap<Text, string>();
const attributeOriginals = new WeakMap<Element, Map<string, string>>();

function normalize(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function DomTranslator() {
  const { i18n } = useTranslation();
  const ready = useDomReady();
  const language = i18n.resolvedLanguage === "bn" ? "bn" : "en";

  useEffect(() => {
    if (!ready) return;

    const translateText = (node: Text) => {
      const parent = node.parentElement;
      if (!parent) return;
      if (SKIP_TAGS.has(parent.tagName) || parent.closest(SKIP_SELECTOR)) {
        return;
      }

      const current = node.nodeValue ?? "";
      const key = normalize(current);
      if (!key) return;

      let original = textOriginals.get(node);
      if (original === undefined) {
        original = current;
        textOriginals.set(node, original);
      }

      const originalKey = normalize(original);
      const translated = language === "bn" ? i18n.t(originalKey) : originalKey;
      const leading = original.match(/^\s*/)?.[0] ?? "";
      const trailing = original.match(/\s*$/)?.[0] ?? "";
      const next =
        translated === originalKey ? original : `${leading}${translated}${trailing}`;

      if (node.nodeValue !== next) node.nodeValue = next;
    };

    const translateAttributes = (element: Element) => {
      if (SKIP_TAGS.has(element.tagName) || element.closest(SKIP_SELECTOR)) {
        return;
      }

      let originals = attributeOriginals.get(element);
      if (!originals) {
        originals = new Map();
        attributeOriginals.set(element, originals);
      }

      for (const attribute of ATTRIBUTES) {
        const current = element.getAttribute(attribute);
        if (current === null) continue;
        if (!originals.has(attribute)) originals.set(attribute, current);

        const original = originals.get(attribute) ?? current;
        const key = normalize(original);
        const translated = language === "bn" ? i18n.t(key) : key;
        const next = translated === key ? original : translated;
        if (element.getAttribute(attribute) !== next) {
          element.setAttribute(attribute, next);
        }
      }
    };

    const translateRoot = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) {
        translateText(root as Text);
        return;
      }
      if (root.nodeType !== Node.ELEMENT_NODE) return;

      const element = root as Element;
      if (SKIP_TAGS.has(element.tagName) || element.closest(SKIP_SELECTOR)) {
        return;
      }

      translateAttributes(element);
      for (const child of Array.from(element.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) translateText(child as Text);
      }
      element.querySelectorAll("*").forEach((child) => {
        if (SKIP_TAGS.has(child.tagName) || child.closest(SKIP_SELECTOR)) {
          return;
        }
        translateAttributes(child);
        for (const node of Array.from(child.childNodes)) {
          if (node.nodeType === Node.TEXT_NODE) translateText(node as Text);
        }
      });
    };

    translateRoot(document.body);

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "childList") {
          mutation.addedNodes.forEach((node) => translateRoot(node));
        } else if (
          mutation.type === "characterData" &&
          mutation.target.nodeType === Node.TEXT_NODE
        ) {
          translateText(mutation.target as Text);
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => observer.disconnect();
  }, [ready, i18n, language]);

  return null;
}
