"use client";

import { useEffect, useState } from "react";
import { ContentText } from "@/components/i18n/content-text";
import type { LessonHeading } from "@/lib/content/lesson-types";
import { cn } from "@/lib/utils/cn";

export function LessonToc({
  headings,
  className,
}: {
  headings: LessonHeading[];
  className?: string;
}) {
  const [activeId, setActiveId] = useState(headings[0]?.id ?? "");

  useEffect(() => {
    const elements = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((element): element is HTMLElement => Boolean(element));

    if (!elements.length) return;

    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }

        if (visible.size) {
          const top = headings
            .filter((heading) => visible.has(heading.id) && document.getElementById(heading.id))
            .map((heading) => ({
              heading,
              top: document.getElementById(heading.id)!.getBoundingClientRect().top,
            }))
            .sort((a, b) => a.top - b.top)[0];
          if (top) setActiveId(top.heading.id);
          return;
        }

        const above = headings.filter((heading) => {
          const element = document.getElementById(heading.id);
          return element ? element.getBoundingClientRect().top < 120 : false;
        });
        if (above.length) setActiveId(above[above.length - 1].id);
      },
      { rootMargin: "-96px 0px -66% 0px", threshold: 0 }
    );

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [headings]);

  if (!headings.length) return null;

  return (
    <nav aria-label="On this page" className={cn("text-sm", className)}>
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
        On this page
      </p>
      <ul className="mt-3 space-y-0.5">
        {headings.map((heading) => {
          const active = heading.id === activeId;

          return (
            <li key={heading.id}>
              <a
                href={`#${heading.id}`}
                aria-current={active ? "location" : undefined}
                className={cn(
                  "block border-l py-1 pl-3 text-[13px] leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                  heading.depth === 3 && "pl-5",
                  active
                    ? "border-accent-strong font-medium text-accent-strong"
                    : "border-border text-muted hover:border-border-strong hover:text-foreground"
                )}
              >
                <ContentText text={heading.text} />
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
