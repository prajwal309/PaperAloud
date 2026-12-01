import type { DocumentParagraph, DocumentSection, ScientificDocument } from "../document-schema";
import { canRepairBrokenWord, normalizeScientificText } from "./normalize";
import { normalizeSectionHeading } from "./headings";
import type { NarrationDocument, NarrationOptions, NarrationSection, SectionKind } from "./types";

export function classifySection(title: string, parent: SectionKind = "other"): SectionKind {
  const heading = normalizeSectionHeading(title).toLowerCase();
  if (/^abstract\b/.test(heading)) return "abstract";
  if (/^(?:introduction|motivation|related work)\b/.test(heading)) return "introduction";
  if (/^background\b/.test(heading)) return "background";
  if (/^(?:observations?\s*(?:and|&)\s*data|data\s*(?:and|&)\s*observations?|observational data)\b/.test(heading)) return "observations-data";
  if (/^(?:methods?|methodology|materials\s*(?:and|&)\s*methods|experimental methods?|observational methods?|data and methods|data acquisition)\b/.test(heading)) return "methodology";
  if (/^observations?\b/.test(heading)) return "observations-data";
  if (/^results?(?:\s+and\s+discussion)?\b/.test(heading)) return "results";
  if (/^(?:conclusions?(?:\s*(?:and|&)\s*(?:future work|outlook))?|summary(?:\s*(?:and|&)\s*conclusions?)?|discussion\s*(?:and|&)\s*conclusions?|concluding remarks?)\b/.test(heading)) return "conclusions";
  if (/^discussion\b/.test(heading)) return "discussion";
  if (/^(?:references|bibliography)\b/.test(heading)) return "references";
  if (/^acknowledg(?:e)?ments?\b/.test(heading)) return "acknowledgments";
  if (/^(?:appendix|appendices)\b/.test(heading)) return "appendices";
  return parent;
}

function shouldOmitSection(title: string): boolean {
  const heading = normalizeSectionHeading(title).toLowerCase();
  return /^(?:table of contents|contents|list of (?:figures|tables)|author information|author affiliations|affiliations|author contributions|conflicts? of interest|competing interests|supplementary (?:information|materials?))\b/.test(heading);
}

function isMetadataArtifact(text: string): boolean {
  const value = text.trim();
  return !value ||
    /^\d{1,4}$/.test(value) ||
    /^[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}$/.test(value) ||
    /^(?:https?:\/\/|www\.|doi:\s*10\.)/i.test(value) ||
    /^(?:department of|school of|faculty of|institute of|laboratory of|corresponding author|email:|e-mail:|affiliation:|orcid\b)/i.test(value);
}

function isLikelyTableRow(text: string): boolean {
  const value = text.trim();
  if (!value || /[.!?]$/.test(value)) return false;
  const numericCells = value.match(/(?:^|\s)[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?=\s|$)/g) ?? [];
  const words = value.match(/[\p{L}]+/gu) ?? [];
  return (/\t|\s{2,}/.test(value) && numericCells.length >= 2) ||
    (numericCells.length >= 4 && words.length <= 3 && value.length < 180);
}

function pageTextKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase().replace(/\d+/g, "#");
}

function mathRanges(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  const delimiters = /\$\$[\s\S]*?\$\$|\$[^$]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g;
  for (const match of text.matchAll(delimiters)) {
    if (match.index !== undefined) ranges.push({ start: match.index, end: match.index + match[0].length });
  }
  return ranges;
}

function splitParagraph(text: string, limit = 600): string[] {
  if (text.length <= limit) return [text];
  const result: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    const part = rest.slice(0, limit);
    const sentence = [...part.matchAll(/[.!?]["'”’)]*\s+(?=[A-Z0-9"“‘(])/g)]
      .filter((match) => !/(?:\b(?:e\.g|i\.e|vs|et al|fig|eq)\.)["'”’)]*\s*$/i.test(part.slice(0, match.index)))
      .at(-1);
    const clause = [...part.matchAll(/[,;:]\s+/g)].filter((match) => (match.index ?? 0) > limit * 0.45).at(-1);
    const whitespace = part.search(/\s+\S*$/);
    let end = sentence
      ? sentence.index! + sentence[0].trimEnd().length
      : clause
        ? clause.index! + clause[0].trimEnd().length
        : whitespace;
    if (end <= 0) break;
    const range = mathRanges(rest).find((candidate) => candidate.start < end && candidate.end > end);
    if (range) end = range.end <= limit + 300 ? range.end : range.start;
    if (end <= 0) {
      const nextMath = mathRanges(rest).find((candidate) => candidate.start === 0);
      if (nextMath) end = nextMath.end;
    }
    if (end <= 0) break;
    result.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  if (rest) result.push(rest);
  return result;
}

export function prepareNarration(document: ScientificDocument, options: NarrationOptions): NarrationDocument {
  const sections: NarrationSection[] = [];
  const sourceSections: { section: DocumentSection; kind: SectionKind; level: number; chapter: { id: string; title: string; kind: SectionKind } }[] = [];
  const seenSections = new Set<string>();
  const hierarchy: { level: number; chapter: { id: string; title: string; kind: SectionKind } }[] = [];
  const addSection = (section: DocumentSection, parent: SectionKind = "other", parentLevel?: number) => {
    if (seenSections.has(section.id)) return;
    seenSections.add(section.id);
    if (shouldOmitSection(section.title)) return;
    const kind = classifySection(section.title, parent);
    const level = parentLevel === undefined ? section.level : Math.max(section.level, parentLevel + 1);
    while (hierarchy.length && hierarchy[hierarchy.length - 1].level >= level) hierarchy.pop();
    const chapter = hierarchy[0]?.chapter ?? { id: section.id, title: section.title, kind };
    hierarchy.push({ level, chapter });
    sourceSections.push({ section, kind, level, chapter });
    section.subsections.forEach((child) => addSection(child, kind, level));
  };
  document.sections.forEach((section) => addSection(section));
  document.appendices.forEach((section) => addSection(section));

  const paragraphs = sourceSections.flatMap(({ section }) => section.paragraphs);
  const pageBoundaries = new Set<string>();
  const byPage = new Map<number, DocumentParagraph[]>();
  for (const paragraph of paragraphs) {
    if (paragraph.sourcePage !== undefined) {
      const page = byPage.get(paragraph.sourcePage) ?? [];
      page.push(paragraph);
      byPage.set(paragraph.sourcePage, page);
    }
  }
  const boundaryOccurrences = new Map<string, Set<number>>();
  for (const [pageNumber, page] of byPage) {
    for (const paragraph of [page[0], page[page.length - 1]]) {
      const value = paragraph.text.trim();
      if (value === String(pageNumber)) {
        pageBoundaries.add(paragraph.id);
      } else if (value.length >= 5 && value.length <= 100 && !/[.!?]$/.test(value) && value.split(/\s+/).length <= 12) {
        const key = pageTextKey(value);
        const pages = boundaryOccurrences.get(key) ?? new Set<number>();
        pages.add(pageNumber);
        boundaryOccurrences.set(key, pages);
      }
    }
  }
  for (const page of byPage.values()) {
    for (const paragraph of [page[0], page[page.length - 1]]) {
      if ((boundaryOccurrences.get(pageTextKey(paragraph.text))?.size ?? 0) >= 2) {
        pageBoundaries.add(paragraph.id);
      }
    }
  }

  const figureCaptions = new Set(document.figures.map((figure) => figure.caption.trim()).filter(Boolean));
  const tableCaptions = new Set(document.tables.map((table) => table.caption.trim()).filter(Boolean));
  const tablePages = new Set(document.tables.map((table) => table.sourcePage).filter((page): page is number => page !== undefined));
  const seenContent = new Set<string>();
  const contentPages = new Map<string, Set<number>>();
  const removedArtifacts = new Map<string, DocumentParagraph>();
  const makeSegments = (items: DocumentParagraph[], removeCitations = true) => {
    const joined: (DocumentParagraph & { sourceIds: string[] })[] = [];
    for (const paragraph of items) {
      const previous = joined.at(-1);
      if (previous && previous.sourcePage !== undefined && previous.sourcePage === paragraph.sourcePage &&
          !previous.narrationText && !paragraph.narrationText &&
          !pageBoundaries.has(paragraph.id) && canRepairBrokenWord(previous.text, paragraph.text)) {
        previous.text += `\n${paragraph.text}`;
        previous.sourceIds.push(paragraph.id);
      } else {
        joined.push({ ...paragraph, sourceIds: [paragraph.id] });
      }
    }
    return joined.flatMap((paragraph) => {
    const trimmed = paragraph.text.trim() || paragraph.narrationText?.trim() || "";
    const contentKey = trimmed.replace(/\s+/g, " ").toLowerCase();
    const tableRow = paragraph.sourcePage !== undefined &&
      tablePages.has(paragraph.sourcePage) && isLikelyTableRow(trimmed);
    if (pageBoundaries.has(paragraph.id) || isMetadataArtifact(trimmed) || (tableRow && !options.includeTableRows)) {
      removedArtifacts.set(paragraph.id, paragraph);
      return [];
    }
    if ((!options.includeFigureCaptions && (
      figureCaptions.has(trimmed) || /^(?:fig(?:ure)?\.?\s*\d+)\s*[:.]/i.test(trimmed)
    )) || (!options.includeTableCaptions && (
      tableCaptions.has(trimmed) || /^table\s+\d+\s*[:.]/i.test(trimmed)
    ))) return [];
    const pages = contentPages.get(contentKey) ?? new Set<number>();
    if (paragraph.sourcePage !== undefined && [...pages].some((page) => page !== paragraph.sourcePage)) {
      removedArtifacts.set(paragraph.id, paragraph);
      return [];
    }
    if (paragraph.sourcePage !== undefined) pages.add(paragraph.sourcePage);
    contentPages.set(contentKey, pages);
    seenContent.add(trimmed);
    return splitParagraph(paragraph.narrationText ?? paragraph.text).map((text, index) => {
      const normalized = normalizeScientificText(text, removeCitations ? document.citations : [], paragraph.id);
      return {
        id: `${paragraph.id}-segment-${index + 1}`,
        sourceId: paragraph.id,
        sourceIds: paragraph.sourceIds,
        sourcePage: paragraph.sourcePage,
        originalText: paragraph.narrationText ? paragraph.text : text,
        narrationText: normalized.text,
        warnings: normalized.warnings,
      };
    }).filter((segment) => segment.narrationText);
    });
  };

  if (document.metadata.abstract && !sourceSections.some(({ kind }) => kind === "abstract")) {
    sections.push({
      id: `${document.id}-abstract`,
      title: "Abstract",
      kind: "abstract",
      segments: makeSegments([{ id: `${document.id}-abstract`, text: document.metadata.abstract }]),
    });
  }

  for (const [index, { section, kind, level, chapter }] of sourceSections.entries()) {
    if ((kind === "references" && !options.includeReferences) ||
        (kind === "acknowledgments" && !options.includeAcknowledgments)) continue;
    const segments = makeSegments(section.paragraphs, kind !== "references");
    if (segments.length || (sourceSections[index + 1]?.level ?? 0) > level) {
      sections.push({ id: section.id, title: section.title, kind, chapter, segments });
    }
  }

  if (options.includeReferences) {
    const segments = makeSegments(document.references.filter((reference) => !seenContent.has(reference.text.trim())), false);
    if (segments.length) sections.push({ id: `${document.id}-references`, title: "References", kind: "references", segments });
  }
  if (options.includeFigureCaptions) {
    const captions = document.figures
      .filter((figure) => figure.caption.trim() && !seenContent.has(figure.caption.trim()))
      .map((figure) => ({ id: figure.id, text: figure.caption, sourcePage: figure.sourcePage }));
    const segments = makeSegments(captions);
    if (segments.length) sections.push({ id: `${document.id}-figures`, title: "Figure captions", kind: "figure-captions", segments });
  }
  if (options.includeTableCaptions) {
    const captions = document.tables
      .filter((table) => table.caption.trim() && !seenContent.has(table.caption.trim()))
      .map((table) => ({ id: table.id, text: table.caption, sourcePage: table.sourcePage }));
    const segments = makeSegments(captions);
    if (segments.length) sections.push({ id: `${document.id}-tables`, title: "Table captions", kind: "table-captions", segments });
  }

  const warnings: NarrationDocument["warnings"] = document.warnings
    .map((warning) => ({
      code: warning.code === "ambiguous-reading-order" ? "reading-order" as const : "extraction-warning" as const,
      message: warning.message,
    }));
  for (const paragraph of removedArtifacts.values()) {
    if (pageBoundaries.has(paragraph.id) || isMetadataArtifact(paragraph.text) ||
        (!options.includeTableRows && isLikelyTableRow(paragraph.text))) {
      warnings.push({
        code: "removed-artifact",
        message: `Omitted a page artifact, metadata line, or table row${paragraph.sourcePage ? ` on page ${paragraph.sourcePage}` : ""}. Review it against the original if this was meaningful prose.`,
        sourceId: paragraph.id,
        expression: paragraph.text,
      });
    }
  }

  const sourceText = paragraphs.map((paragraph) => `${paragraph.text}\n${paragraph.narrationText ?? ""}`).join("\n");
  const unplaced = document.mathExpressions
    .map((expression, index) => ({ id: `${document.id}-expression-${index + 1}`, text: expression.trim() }))
    .filter((expression) => expression.text && !sourceText.includes(expression.text));
  if (unplaced.length) {
    warnings.push({
      code: "unplaced-expression",
      message: "Some extracted equations could not be located in the text. Review their placement in the original document.",
    });
    const previous = sections.at(-1);
    sections.push({
      id: `${document.id}-unplaced-expressions`,
      title: "Equations requiring review",
      kind: "other",
      chapter: previous?.chapter ?? (previous && { id: previous.id, title: previous.title, kind: previous.kind }),
      segments: makeSegments(unplaced, false).map((segment) => ({
        ...segment,
        warnings: [...segment.warnings, {
          code: "unplaced-expression",
          message: "The original position and context of this equation are unavailable.",
          sourceId: segment.sourceId,
        }],
      })),
    });
  }
  return { documentId: document.id, sections, warnings };
}

export function hasAccessibleFullText(document: NarrationDocument): boolean {
  const nonBodyKinds: SectionKind[] = [
    "abstract",
    "references",
    "acknowledgments",
    "figure-captions",
    "table-captions",
  ];
  return document.sections.some((section) =>
    !nonBodyKinds.includes(section.kind) &&
    section.segments.some((segment) => segment.narrationText.trim().length > 0),
  );
}
