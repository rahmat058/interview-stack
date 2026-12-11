"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { translatePlainText } from "@/lib/i18n/content-translate";

export function ContentText({ text }: { text: string }) {
  const { i18n } = useTranslation();
  const [entry, setEntry] = useState<{ text: string; value: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (i18n.resolvedLanguage !== "bn") return;

    void translatePlainText(text)
      .then((value) => {
        if (!cancelled) setEntry({ text, value });
      })
      .catch(() => {
        // Leave the English text in place if translation fails.
      });

    return () => {
      cancelled = true;
    };
  }, [i18n, text]);

  const value =
    i18n.resolvedLanguage === "bn" && entry?.text === text ? entry.value : text;

  return <>{value}</>;
}
