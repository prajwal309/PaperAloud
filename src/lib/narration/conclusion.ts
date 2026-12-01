import type { DocumentSection, ScientificDocument } from "../document-schema";
import type { NarrationDocument } from "./types";
import { isConclusionHeading, isConclusionStopHeading } from "./headings";
import { prepareNarration } from "./prepare";

export type ConclusionNarration = {
  narration: NarrationDocument;
  source: "conclusion" | "unavailable";
};

function selectConclusion(sections: DocumentSection[]): DocumentSection[] {
  const selected: DocumentSection[] = [];
  const stack: { level: number; excluded: boolean }[] = [];
  let conclusionLevel: number | undefined;
  let finished = false;
  const visit = (section: DocumentSection) => {
    while (stack.length && stack[stack.length - 1].level >= section.level) stack.pop();
    const stop = isConclusionStopHeading(section.title);
    const excluded = stop || (stack.at(-1)?.excluded ?? false);
    if (stop && conclusionLevel === undefined) finished = true;
    if (conclusionLevel !== undefined && (stop || section.level <= conclusionLevel)) finished = true;
    if (!finished && conclusionLevel === undefined && !excluded && isConclusionHeading(section.title)) {
      conclusionLevel = section.level;
    }
    if (!finished && conclusionLevel !== undefined && !excluded) {
      selected.push({ ...section, subsections: [] });
    }
    stack.push({ level: section.level, excluded });
    section.subsections.forEach(visit);
  };
  sections.forEach(visit);
  return selected;
}

export function extractConclusionNarration(document: ScientificDocument): ConclusionNarration {
  const sections = selectConclusion(document.conclusionSections ?? []);
  const prepared = prepareNarration(
    {
      ...document,
      metadata: { ...document.metadata, abstract: "" },
      sections,
      appendices: [],
      figures: [],
      tables: [],
      references: [],
      footnotes: [],
      mathExpressions: [],
    },
    {
      includeReferences: false,
      includeAcknowledgments: false,
      includeFigureCaptions: false,
      includeTableCaptions: false,
      includeTableRows: false,
    },
  );
  const narration = {
    ...prepared,
    documentId: `${document.id}:conclusion`,
    sections: prepared.sections.map((section) => ({ ...section, speakHeading: true })),
  };
  return {
    source: narration.sections.some((section) => section.segments.length) ? "conclusion" : "unavailable",
    narration,
  };
}
