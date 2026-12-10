"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { NAV_SECTIONS, isNavActive } from "@/lib/site";
import { cn } from "@/lib/utils/cn";

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Primary" className="space-y-6">
      {NAV_SECTIONS.map((section) => (
        <div key={section.label}>
          <p className="px-2.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
            {section.label}
          </p>
          <ul className="mt-2 space-y-0.5">
            {section.items.map((item) => {
              const active = isNavActive(pathname, item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={item.description}
                    className={cn(
                      "group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
                      active
                        ? "bg-accent/10 text-foreground"
                        : "text-muted-strong hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    <Icon
                      name={item.icon}
                      className={cn(
                        "size-4 shrink-0",
                        active ? "text-accent" : "text-muted group-hover:text-muted-strong"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                    {active ? (
                      <span className="ml-auto size-1.5 shrink-0 rounded-full bg-accent" />
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
