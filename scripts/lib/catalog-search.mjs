function allSections(track) {
  const result = [];
  for (const section of track.sections) {
    result.push(section);
    if (section.children?.length) result.push(...section.children);
  }
  return result;
}

function flattenItems(section) {
  const result = [];
  const walk = (items) => {
    for (const item of items) {
      result.push(item);
      if (item.children?.length) walk(item.children);
    }
  };
  walk(section.items ?? []);
  return result;
}

export function buildCatalogSearchEntries(curriculum) {
  const entries = [];
  const seen = new Set();
  const push = (entry) => {
    if (seen.has(entry.id)) return;
    seen.add(entry.id);
    entries.push(entry);
  };

  for (const track of curriculum.tracks) {
    push({
      id: `track:${track.slug}`,
      type: "track",
      title: track.title,
      subtitle: track.description,
      href: `/tracks/${track.slug}`,
      keywords: `${track.title} ${track.description}`.toLowerCase(),
    });

    for (const section of allSections(track)) {
      push({
        id: `section:${section.id}`,
        type: "section",
        title: section.title,
        subtitle: track.title,
        href: `/tracks/${track.slug}#${section.anchor}`,
        keywords: `${section.title} ${track.title} ${section.kind}`.toLowerCase(),
      });

      for (const item of flattenItems(section)) {
        if (item.kind === "question" || item.kind === "challenge") {
          push({
            id: `question:${item.id}`,
            type: "question",
            title: item.label,
            subtitle: `${track.title} · ${section.title}`,
            href: `/questions/library#${item.anchor}`,
            keywords: `${item.label} ${item.prompt ?? ""} ${track.title} ${section.title}`.toLowerCase(),
          });
        }
        if (item.kind === "design" || item.kind === "scenario") {
          push({
            id: `design:${item.designSlug}`,
            type: "design",
            title: item.label,
            subtitle: `${item.kind === "design" ? item.designType?.toUpperCase() : "Scenario"} · ${track.title}`,
            href: `/system-design/${item.designSlug}`,
            keywords: `${item.label} ${item.fix ?? ""} ${track.title} ${section.title}`.toLowerCase(),
          });
        }
        if (item.kind === "command") {
          push({
            id: `command:${item.id}`,
            type: "command",
            title: item.command,
            subtitle: `${section.title} · ${track.title}`,
            href: `/commands#${item.anchor}`,
            keywords: `${item.command} ${section.title} ${track.title}`.toLowerCase(),
          });
        }
      }
    }
  }

  for (const topic of curriculum.topics) {
    push({
      id: `topic:${topic.slug}`,
      type: "topic",
      title: topic.title,
      subtitle: topic.appearsIn[0]?.context ?? "",
      href: `/topics/${topic.slug}`,
      keywords: topic.keywords,
    });
  }

  return entries;
}
