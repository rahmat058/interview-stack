export const SITE = {
  name: "Interview Stack",
  shortName: "Interview Stack",
  tagline: "Learn. Practise. Design. Get Interview Ready.",
  title: "Interview Stack — Engineering Interview Prep",
  description:
    "A content-first engineering interview workspace: structured tracks, topic study sheets, a question bank, system design canvases, and command cheatsheets.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  locale: "en_US",
} as const;

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  description: string;
  match?: string;
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Workspace",
    items: [
      {
        href: "/",
        label: "Overview",
        icon: "Gauge",
        description: "Your interview workspace at a glance.",
        match: "exact",
      },
      {
        href: "/topics",
        label: "Topics",
        icon: "BookOpen",
        description: "Guided lessons and every canonical topic.",
      },
      {
        href: "/questions",
        label: "Questions",
        icon: "MessageSquare",
        description: "Interview questions and senior challenges.",
      },
      {
        href: "/system-design",
        label: "System Design",
        icon: "Network",
        description: "Complete LLD/HLD and production-scenario solutions.",
      },
      {
        href: "/vibecoding",
        label: "Vibe Coding",
        icon: "Sparkles",
        description: "15 copy-ready prompts for spec-driven AI builds.",
      },
      {
        href: "/commands",
        label: "Commands",
        icon: "Terminal",
        description: "Git and Linux cheatsheets.",
      },
    ],
  },
  {
    label: "Personal",
    items: [
      {
        href: "/progress",
        label: "Progress",
        icon: "BarChart3",
        description: "Local progress, notes, and bookmarks.",
      },
      {
        href: "/roadmap",
        label: "Roadmap",
        icon: "Map",
        description: "Content status and what comes next.",
      },
    ],
  },
];

export const NAV_ITEMS = NAV_SECTIONS.flatMap((section) => section.items);

export function isNavActive(pathname: string, item: NavItem): boolean {
  if (item.match === "exact") return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function absoluteUrl(path: string): string {
  const base = SITE.url.replace(/\/$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
