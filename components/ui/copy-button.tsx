"use client";

import { useState } from "react";
import { cn } from "@/lib/utils/cn";
import { Icon } from "./icon";

export interface CopyButtonProps {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
  compact?: boolean;
  variant?: "secondary" | "primary";
}

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  className,
  compact = false,
  variant = "secondary",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = value;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        textarea.remove();
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
        variant === "primary"
          ? "border-accent bg-accent text-accent-contrast hover:bg-accent-strong"
          : "border-border bg-surface-2 text-muted-strong hover:border-border-strong hover:text-foreground",
        compact ? "h-7 px-2" : "h-8 px-2.5",
        className
      )}
      aria-label={copied ? copiedLabel : label}
    >
      <Icon name={copied ? "Check" : "Copy"} className="size-3.5" />
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}
