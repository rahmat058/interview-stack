"use client";

import { useTranslation } from "react-i18next";
import { useHydrated } from "@/lib/progress/hooks";
import { cn } from "@/lib/utils/cn";

export function LanguageToggle({ className }: { className?: string }) {
  const { i18n } = useTranslation();
  const hydrated = useHydrated();
  const current = hydrated && i18n.resolvedLanguage === "bn" ? "bn" : "en";

  function changeLanguage(language: "en" | "bn") {
    void i18n.changeLanguage(language);
    try {
      window.localStorage.setItem("language", language);
    } catch {
      // Language still applies for this session.
    }
    document.documentElement.setAttribute("lang", language);
    document.documentElement.setAttribute("data-language", language);

    const url = new URL(window.location.href);
    if (url.searchParams.has("lang")) {
      url.searchParams.set("lang", language);
      window.history.replaceState(null, "", url.toString());
    }
  }

  return (
    <div
      role="group"
      aria-label="Language"
      data-no-translate
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5",
        className
      )}
    >
      {(["en", "bn"] as const).map((language) => (
        <button
          key={language}
          type="button"
          onClick={() => changeLanguage(language)}
          aria-pressed={current === language}
          className={cn(
            "rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
            current === language
              ? "bg-accent/10 text-foreground"
              : "text-muted hover:bg-surface-2 hover:text-foreground"
          )}
        >
          {language === "en" ? "EN" : "বাংলা"}
        </button>
      ))}
    </div>
  );
}
