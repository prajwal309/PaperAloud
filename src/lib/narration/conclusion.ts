import type { DocumentSection, ScientificDocument } from "../document-schema";
import type { NarrationDocument } from "./types";
import { isAppendixOrReferences, isClosingBackMatter, normalizeSectionHeading } from "./headings";
import { prepareNarration } from "./prepare";

export type ConclusionNarration = {
  narration: NarrationDocument;
  source: "conclusion" | "unavailable";
};

function isFrontMatter(title: string): boolean {
  return /^(?:abstract|document|(?:table of )?contents|list of (?:figures|tables)|keywords?|author information|author affiliations|affiliations)$/i
    .test(normalizeSectionHeading(title));
}

function sectionGroups(document: ScientificDocument): DocumentSection[][] {
  const fromPdf = document.adapter === "pdfjs" || document.adapter === "manual-pdf";
  // HTML retains DOM ancestry. Older PDF caches also have conclusionSections, but
  // those came from a keyword-based second pass. Use the PDF's main outline.
  const sections = document.adapter === "arxiv-html" ? document.conclusionSections ?? document.sections : document.sections;
  const appendixIds = new Set(document.appendices.map(({ id }) => id));
  const groups: DocumentSection[][] = [];
  const stack: { level: number; excluded: boolean }[] = [];
  let terminal = false;
  let group: DocumentSection[] = [];

  function visit(section: DocumentSection, parentLevel?: number) {
    if (terminal) return;
    const level = parentLevel === undefined ? section.level : Math.max(section.level, parentLevel + 1);
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    if (!stack.length) {
      group = [];
      groups.push(group);
      // PDF bibliographies and appendices can contain lines that look like new
      // headings. The flat outline has no closing marker for either region.
      if (fromPdf && (appendixIds.has(section.id) || isAppendixOrReferences(section.title))) {
        terminal = true;
        return;
      }
    }

    const excluded = (stack.at(-1)?.excluded ?? false) || appendixIds.has(section.id) ||
      isFrontMatter(section.title) || isClosingBackMatter(section.title);
    // PDF outlines can store unnumbered back-matter headings as body lines.
    const boundary = fromPdf && !excluded ? section.paragraphs.findIndex(({ text }) => {
      const heading = text.split(":", 1)[0];
      return isClosingBackMatter(heading) && !/^appendix\s/i.test(normalizeSectionHeading(heading));
    }) : -1;
    if (!excluded) group.push({
      ...section,
      level,
      paragraphs: boundary < 0 ? section.paragraphs : section.paragraphs.slice(0, boundary),
      subsections: [],
    });
    stack.push({ level, excluded: excluded || boundary >= 0 });
    section.subsections.forEach((child) => visit(child, level));
  }

  sections.forEach((section) => visit(section));
  return groups;
}

export function extractConclusionNarration(document: ScientificDocument): ConclusionNarration {
  const prepare = (sections: DocumentSection[]) => prepareNarration(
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

  // A heading without any playable text in its subtree is not substantive.
  for (const sections of sectionGroups(document).reverse()) {
    if (!sections.length) continue;
    const prepared = prepare(sections);
    if (prepared.sections.some((section) => section.segments.length)) {
      return {
        source: "conclusion",
        narration: {
          ...prepared,
          documentId: `${document.id}:conclusion`,
          sections: prepared.sections.map((section) => ({ ...section, speakHeading: true })),
        },
      };
    }
  }
  return {
    source: "unavailable",
    narration: { ...prepare([]), documentId: `${document.id}:conclusion` },
  };
}
