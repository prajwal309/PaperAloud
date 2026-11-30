import type { NarrationDocument } from "../narration/types";

export type SpeechSegment = {
  id: string;
  sourceId: string;
  sectionId: string;
  sectionTitle: string;
  text: string;
  warnings: string[];
};

function spokenSectionTitle(kind: string, title: string): string {
  const canonical: Readonly<Record<string, string>> = {
    abstract: "Abstract",
    introduction: "Introduction",
    methodology: "Methods",
    results: "Results",
    discussion: "Discussion",
    conclusions: "Conclusion",
    references: "References",
    acknowledgments: "Acknowledgments",
    "figure-captions": "Figure captions",
    "table-captions": "Table captions",
  };
  if (canonical[kind]) return canonical[kind];
  return title.replace(/^\s*(?:(?:\d+(?:\.\d+)*\.?)|(?:[IVX]+[.)]))\s*/i, "").trim();
}

export function speechSegments(
  document: NarrationDocument,
  limit = 2400,
  options: { includeSectionHeadings?: boolean } = {},
): SpeechSegment[] {
  return document.sections.flatMap((section) => {
    const groups: typeof section.segments[] = [];
    let group: typeof section.segments = [];
    let length = 0;
    for (const segment of section.segments) {
      const text = segment.narrationText.trim();
      if (!text) continue;
      if (group.length && length + text.length + 2 > limit) {
        groups.push(group);
        group = [];
        length = 0;
      }
      group.push(segment);
      length += text.length + (group.length > 1 ? 2 : 0);
    }
    if (group.length) groups.push(group);

    const title = section.speakHeading === false || options.includeSectionHeadings === false
      ? ""
      : spokenSectionTitle(section.kind, section.title);
    return groups.map((items, index) => ({
      id: `${section.id}-${index + 1}`,
      sourceId: items[0].sourceId,
      sectionId: section.id,
      sectionTitle: title || section.title,
      text: `${index === 0 && title ? `${title}. ` : ""}${items.map((item) => item.narrationText.trim()).join("\n\n")}`,
      warnings: [...new Set(items.flatMap((item) => item.warnings.map((warning) => warning.message)))],
    }));
  });
}
