"use client";

import { useEffect } from "react";
import { I18nextProvider } from "react-i18next";
import i18n from "@/lib/i18n/client";
import { ContentTranslator } from "./content-translator";
import { DomTranslator } from "./dom-translator";

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem("language");
    } catch {
      // localStorage can be unavailable; default to English.
    }

    const params = new URLSearchParams(window.location.search);
    const queryLanguage = params.get("lang");
    const language =
      queryLanguage === "bn" || queryLanguage === "en"
        ? queryLanguage
        : stored === "bn"
          ? "bn"
          : "en";

    if (queryLanguage === "bn" || queryLanguage === "en") {
      try {
        window.localStorage.setItem("language", queryLanguage);
      } catch {
        // The query override still applies for this page.
      }
    }

    if (i18n.resolvedLanguage !== language) {
      void i18n.changeLanguage(language);
    }
    document.documentElement.setAttribute("lang", language);
    document.documentElement.setAttribute("data-language", language);
  }, []);

  return (
    <I18nextProvider i18n={i18n}>
      <DomTranslator />
      <ContentTranslator />
      {children}
    </I18nextProvider>
  );
}
