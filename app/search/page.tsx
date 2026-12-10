import type { Metadata } from "next";
import { SearchPage } from "@/components/search/search-page";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "Search",
  description:
    "Search every topic, question, design canvas, command, track, and section in Interview Stack.",
  alternates: { canonical: "/search" },
};

export default function SearchRoutePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Find"
        title="Search"
        description="Search the full curriculum index. The same index powers the ⌘K palette."
      />
      <SearchPage />
    </div>
  );
}
