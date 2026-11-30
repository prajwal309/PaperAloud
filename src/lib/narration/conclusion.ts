import type { DocumentSection, ScientificDocument } from "../document-schema";
import type { NarrationDocument, NarrationSection } from "./types";
import { isConclusionHeading, normalizeSectionHeading } from "./headings";
import { prepareNarration } from "./prepare";

export type ConclusionSource = "conclusion" | "abstract" | "unavailable";

export type ConclusionNarration = {
  narration: NarrationDocument;
  source: ConclusionSource;
};

function isExcludedContainer(title: string): boolean {
  const heading = normalizeSectionHeading(title).toLowerCase();
  return /^(?:appendix|appendices|references?|bibliography|acknowledg(?:e)?ments?|supplement(?:al|ary)?(?:\b|$))/.test(heading);
}

function sectionIds(sections: DocumentSection[]): { eligible: Set<string>; conclusion: Set<string> } {
  const eligible = new Set<string>();
  const conclusion = new Set<string>();
  const stack: { level: number; excluded: boolean; inConclusion: boolean }[] = [];
  const visit = (section: DocumentSection) => {
    while (stack.length && stack[stack.length - 1].level >= section.level) stack.pop();
    const parent = stack.at(-1);
    const excluded = (parent?.excluded ?? false) || isExcludedContainer(section.title);
    const inConclusion = !excluded && ((parent?.inConclusion ?? false) || isConclusionHeading(section.title));
    if (!excluded) eligible.add(section.id);
    if (inConclusion) conclusion.add(section.id);
    stack.push({ level: section.level, excluded, inConclusion });
    section.subsections.forEach(visit);
  };
  sections.forEach(visit);
  return { eligible, conclusion };
}

function hasNarratableText(section: NarrationSection): boolean {
  return section.segments.some((segment) => segment.narrationText.trim().length > 0);
}

function conclusionSections(
  prepared: NarrationDocument,
  conclusionIds: ReadonlySet<string>,
): NarrationSection[] {
  return prepared.sections
    .filter((section) => conclusionIds.has(section.id) && hasNarratableText(section))
    .map((section) => ({
      ...section,
      kind: isConclusionHeading(section.title) ? "conclusions" : section.kind,
      speakHeading: true,
    }));
}

function abstractFallback(
  document: ScientificDocument,
  prepared: NarrationDocument,
  allowedIds: ReadonlySet<string>,
): NarrationSection | undefined {
  const existing = prepared.sections.find((section) =>
    section.kind === "abstract" &&
    (allowedIds.has(section.id) || section.id === `${document.id}-abstract`) &&
    hasNarratableText(section),
  );
  if (existing) return { ...existing, speakHeading: true };

  if (!document.metadata.abstract.trim()) return undefined;
  const abstractOnly = prepareNarration(
    { ...document, sections: [], appendices: [], figures: [], tables: [], references: [] },
    {
      includeReferences: false,
      includeAcknowledgments: false,
      includeFigureCaptions: false,
      includeTableCaptions: false,
      includeTableRows: false,
    },
  );
  return abstractOnly.sections.find((section) => section.kind === "abstract" && hasNarratableText(section));
}

export function extractConclusionNarration(
  document: ScientificDocument,
  prepared: NarrationDocument,
): ConclusionNarration {
  const ids = sectionIds(document.sections);
  const conclusions = conclusionSections(prepared, ids.conclusion);
  const sections = conclusions.length
    ? conclusions
    : [abstractFallback(document, prepared, ids.eligible)].filter(
        (section): section is NarrationSection => section !== undefined,
      );
  const source: ConclusionSource = conclusions.length
    ? "conclusion"
    : sections.length
      ? "abstract"
      : "unavailable";
  const fallbackWarning = source === "abstract"
    ? [{
        code: "extraction-warning" as const,
        message: "No conclusion section was found; playing the abstract instead.",
      }]
    : [];
  return {
    source,
    narration: {
      documentId: `${document.id}:conclusion`,
      sections,
      warnings: [...prepared.warnings, ...fallbackWarning],
    },
  };
}
