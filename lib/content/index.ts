import curriculumJson from "@/content/curriculum.json";
import type {
  CommandEntry,
  Curriculum,
  DesignEntry,
  Item,
  ItemContext,
  QuestionEntry,
  Section,
  Topic,
  TopicNeighbor,
  TopicSummary,
  Track,
} from "./types";

const curriculumData = curriculumJson as unknown as Curriculum;

export const curriculum: Curriculum = curriculumData;

export const tracks: Track[] = curriculumData.tracks;
export const topics: Topic[] = curriculumData.topics;

const trackBySlug = new Map(tracks.map((track) => [track.slug, track]));
const topicBySlug = new Map(topics.map((topic) => [topic.slug, topic]));

const sectionById = new Map<string, Section>();
const trackBySectionId = new Map<string, Track>();
const itemById = new Map<string, Item>();
const sectionByItemId = new Map<string, Section>();
const trackByItemId = new Map<string, Track>();

const questionEntries: QuestionEntry[] = [];
const designEntries: DesignEntry[] = [];
const commandEntries: CommandEntry[] = [];
const designBySlug = new Map<string, DesignEntry>();

for (const track of tracks) {
  const walkSection = (section: Section) => {
    sectionById.set(section.id, section);
    trackBySectionId.set(section.id, track);

    const walkItem = (item: Item) => {
      itemById.set(item.id, item);
      sectionByItemId.set(item.id, section);
      trackByItemId.set(item.id, track);

      if (item.kind === "question" || item.kind === "challenge") {
        questionEntries.push({ item, track, section });
      }
      if ((item.kind === "design" || item.kind === "scenario") && item.designSlug) {
        const entry: DesignEntry = { item, track, section, slug: item.designSlug };
        designEntries.push(entry);
        designBySlug.set(item.designSlug, entry);
      }
      if (item.kind === "command") {
        commandEntries.push({ item, track, section });
      }

      for (const child of item.children) walkItem(child);
    };

    for (const item of section.items) walkItem(item);
    for (const child of section.children ?? []) walkSection(child);
  };

  for (const section of track.sections) walkSection(section);
}

export function getTracks(): Track[] {
  return tracks;
}

export function getTrack(slug: string): Track | undefined {
  return trackBySlug.get(slug);
}

export function getTopic(slug: string): Topic | undefined {
  return topicBySlug.get(slug);
}

export function getTopics(): Topic[] {
  return topics;
}

export function getStats() {
  return curriculumData.stats;
}

export function getSources() {
  return curriculumData.sources;
}

export function getWarnings() {
  return curriculumData.warnings;
}

export function flattenSectionItems(section: Section): Item[] {
  const items: Item[] = [];
  const walk = (list: Item[]) => {
    for (const item of list) {
      items.push(item);
      if (item.children.length) walk(item.children);
    }
  };
  walk(section.items);
  return items;
}

export function getTrackSections(track: Track): Section[] {
  const sections: Section[] = [];
  const walk = (list: Section[]) => {
    for (const section of list) {
      sections.push(section);
      if (section.children?.length) walk(section.children);
    }
  };
  walk(track.sections);
  return sections;
}

let topicSummaries: TopicSummary[] | null = null;

export function getTopicSummaries(): TopicSummary[] {
  if (topicSummaries) return topicSummaries;

  topicSummaries = topics.map((topic) => {
    const trackSlugs = [...new Set(topic.appearsIn.map((appearance) => appearance.trackSlug))];
    return {
      slug: topic.slug,
      title: topic.title,
      kinds: topic.kinds,
      authored: topic.authored,
      trackSlugs,
      trackTitles: trackSlugs.map((slug) => trackBySlug.get(slug)?.title ?? slug),
      contextTitles: [...new Set(topic.appearsIn.map((appearance) => appearance.context))],
    };
  });

  return topicSummaries;
}

export function getQuestions(): QuestionEntry[] {
  return questionEntries;
}

export function getDesigns(): DesignEntry[] {
  return designEntries.filter((entry) => entry.item.kind === "design");
}

export function getScenarios(): DesignEntry[] {
  return designEntries.filter((entry) => entry.item.kind === "scenario");
}

export function getDesignEntries(): DesignEntry[] {
  return designEntries;
}

export function getDesignBySlug(slug: string): DesignEntry | undefined {
  return designBySlug.get(slug);
}

export function getCommands(): CommandEntry[] {
  return commandEntries;
}

export function getSectionContext(sectionId: string): {
  track: Track;
  section: Section;
} | undefined {
  const section = sectionById.get(sectionId);
  const track = trackBySectionId.get(sectionId);
  return section && track ? { track, section } : undefined;
}

export function getItemContext(itemId: string): ItemContext | undefined {
  const item = itemById.get(itemId);
  const section = sectionByItemId.get(itemId);
  const track = trackByItemId.get(itemId);
  return item && section && track ? { item, section, track } : undefined;
}

export function getTopicOccurrences(topic: Topic): ItemContext[] {
  const result: ItemContext[] = [];
  for (const appearance of topic.appearsIn) {
    const context = getItemContext(appearance.itemId);
    if (context) result.push(context);
  }
  return result;
}

export function getRelatedTopics(topic: Topic): Topic[] {
  const result: Topic[] = [];
  for (const slug of topic.related) {
    const related = topicBySlug.get(slug);
    if (related) result.push(related);
  }
  return result;
}

export function getTopicNeighbors(topic: Topic): {
  prev?: TopicNeighbor;
  next?: TopicNeighbor;
} {
  const first = topic.appearsIn[0];
  if (!first) return {};

  const section = sectionById.get(first.sectionId);
  if (!section) return {};

  const items = flattenSectionItems(section);
  const index = items.findIndex((item) => item.id === first.itemId);
  if (index === -1) return {};

  const prevItem = index > 0 ? items[index - 1] : undefined;
  const nextItem = index < items.length - 1 ? items[index + 1] : undefined;

  return {
    prev: prevItem ? { slug: prevItem.topicSlug, title: prevItem.label } : undefined,
    next: nextItem ? { slug: nextItem.topicSlug, title: nextItem.label } : undefined,
  };
}

export function getTrackTopics(track: Track): string[] {
  const seen = new Set<string>();
  for (const section of getTrackSections(track)) {
    for (const item of flattenSectionItems(section)) {
      seen.add(item.topicSlug);
    }
  }
  return [...seen];
}

export function getTrackItemCount(track: Track): number {
  return track.stats.items;
}

export function getTopicHref(slug: string): string {
  return `/topics/${slug}`;
}

export function getItemHref(item: Item): string {
  if (item.kind === "design" || item.kind === "scenario") {
    return `/system-design/${item.designSlug ?? item.topicSlug}`;
  }
  if (item.kind === "command") {
    return `/commands#${item.anchor}`;
  }
  if (item.kind === "question" || item.kind === "challenge") {
    return `/questions/library#${item.anchor}`;
  }
  return getTopicHref(item.topicSlug);
}

export function getSectionHref(trackSlug: string, anchor: string): string {
  return `/topics/track/${trackSlug}#${anchor}`;
}
