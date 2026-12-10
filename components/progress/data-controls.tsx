"use client";

import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { exportProgress, importProgress, resetProgress } from "@/lib/progress/store";
import { cn } from "@/lib/utils/cn";

export function DataControls() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<"info" | "success" | "danger">("info");

  function handleExport() {
    const blob = new Blob([exportProgress()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `interview-stack-progress-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setTone("success");
    setMessage("Progress exported.");
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const result = importProgress(text);
      if (result.ok) {
        setTone("success");
        setMessage("Progress imported.");
      } else {
        setTone("danger");
        setMessage(result.error ?? "Import failed.");
      }
    } catch {
      setTone("danger");
      setMessage("Could not read that file.");
    } finally {
      event.target.value = "";
    }
  }

  function handleReset() {
    if (
      window.confirm(
        "Reset all local progress? This clears bookmarks, notes, confidence, question attempts, and design canvases."
      )
    ) {
      resetProgress();
      setTone("success");
      setMessage("All local progress has been reset.");
    }
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Your data</h2>
          <p className="mt-0.5 text-xs leading-5 text-muted">
            Progress lives in this browser. Export it before clearing site data or switching
            machines.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={handleExport}>
            <Icon name="Download" className="size-3.5" />
            Export JSON
          </Button>
          <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
            <Icon name="Upload" className="size-3.5" />
            Import
          </Button>
          <Button variant="danger" size="sm" onClick={handleReset}>
            <Icon name="Trash2" className="size-3.5" />
            Reset
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={handleImport}
            aria-label="Import progress JSON"
          />
        </div>
      </div>

      {message ? (
        <p
          className={cn(
            "mt-3 text-xs",
            tone === "success"
              ? "text-success"
              : tone === "danger"
                ? "text-danger"
                : "text-muted"
          )}
        >
          {message}
        </p>
      ) : null}
    </section>
  );
}
