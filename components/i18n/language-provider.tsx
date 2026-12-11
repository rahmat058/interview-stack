"use client";

import { useEffect } from "react";
import { I18nextProvider } from "react-i18next";
import i18n from "@/lib/i18n/client";
import { DomTranslator } from "./dom-translator";

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem("language");
    } catch {
      // localStorage can be unavailable; default to English.
    }

    const language = stored === "bn" ? "bn" : "en";

    if (i18n.resolvedLanguage !== language) {
      void i18n.changeLanguage(language);
    }
    document.documentElement.setAttribute("lang", language);
    document.documentElement.setAttribute("data-language", language);
  }, []);

  return (
    <I18nextProvider i18n={i18n}>
      <DomTranslator />
      {children}
    </I18nextProvider>
  );
}
