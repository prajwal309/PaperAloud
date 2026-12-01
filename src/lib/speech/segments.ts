import type { NarrationDocument } from "../narration/types";
import { spokenSectionHeading } from "../narration/headings";

export type SpeechSegment = {
  id: string;
  sourceId: string;
  sectionId: string;
  sectionTitle: string;
  text: string;
  warnings: string[];
  pauseAfterSeconds?: number;
};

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
      : spokenSectionHeading(section.title, section.kind);
    const chapter = section.chapter;
    const chapterTitle = chapter
      ? spokenSectionHeading(chapter.title, chapter.kind)
      : title || section.title;
    if (!groups.length && title) {
      return [{
        id: `${section.id}-heading`,
        sourceId: section.id,
        sectionId: chapter?.id ?? section.id,
        sectionTitle: chapterTitle,
        text: `${title}.`,
        warnings: [],
      }];
    }
    return groups.map((items, index) => ({
      id: `${section.id}-${index + 1}`,
      sourceId: items[0].sourceId,
      sectionId: chapter?.id ?? section.id,
      sectionTitle: chapterTitle,
      text: `${index === 0 && title ? `${title}. ` : ""}${items.map((item) => item.narrationText.trim()).join("\n\n")}`,
      warnings: [...new Set(items.flatMap((item) => item.warnings.map((warning) => warning.message)))],
    }));
  });
}
