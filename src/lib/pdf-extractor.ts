import type {
  DocumentParagraph,
  DocumentSection,
  DocumentFigure,
  DocumentTable,
  ScientificDocument,
} from "./document-schema";
import type { Publication } from "./research";
import { isConclusionHeading, isConclusionStopHeading, normalizeSectionHeading } from "./narration/headings";
import { isValidHeadingText } from "./section-heading-detection";
import {
  analyzePageStructure,
  reconstructReadingOrder,
  filterHeadersAndFooters,
} from "./pdf-text-extraction";

export const PDF_EXTRACTION_VERSION = 2;

const inlineAbstractPattern = /^abstract\s*(?:[—–:]|[.-]\s+)\s*(\S.*)$/i;
const inlineAcknowledgmentsPattern = /^acknowledg(?:e)?ments?[.:]\s*(\S.*)$/i;
const abstractHeading = /^abstract$/i;
const appendixHeading = /^Appendix\s+([A-Z])(?:[.:](?:\s|$)|\s|$)/i;
const sectionNumberPattern = /^(\d+(?:\.\d+)*)\.?\s+/;
const appendixSubheading = /^([A-Z])((?:\.\d+)+)\.?\s+(.+)$/;

type TextItem = { str: string; hasEOL?: boolean; transform?: number[]; width?: number };

type PositionedLine = { y: number; items: TextItem[] };

function conclusionLines(items: TextItem[], pageWidth: number): { lines: string[]; reliable: boolean } {
  const textItems = items.filter((item) => item.str?.trim());
  if (!Number.isFinite(pageWidth) || pageWidth <= 0 || textItems.some((item) =>
    !item.transform || !Number.isFinite(item.transform[4]) || !Number.isFinite(item.transform[5]) ||
    item.width === undefined || !Number.isFinite(item.width),
  )) return { lines: [], reliable: false };
  const rows = new Map<number, TextItem[]>();
  for (const item of textItems) {
    const y = Math.round(item.transform![5]);
    const row = rows.get(y) ?? [];
    row.push(item);
    rows.set(y, row);
  }
  const ordered: PositionedLine[] = [...rows].sort(([a], [b]) => b - a)
    .map(([y, row]) => ({ y, items: row.sort((a, b) => a.transform![4] - b.transform![4]) }));
  const middle = pageWidth / 2;
  const paired = ordered.filter(({ items: row }) => {
    const left = row.filter((item) => item.transform![4] < middle);
    const right = row.filter((item) => item.transform![4] >= middle);
    return left.length > 0 && right.length > 0 &&
      Math.max(...left.map((item) => item.transform![4] + item.width!)) + pageWidth * 0.035 <= right[0].transform![4];
  });
  const text = (row: TextItem[]) => row.map((item) => item.str).join(" ").replace(/\u00ad/g, "").replace(/\s+/g, " ").trim();
  if (!paired.length) {
    const rightOnly = ordered.filter(({ items: row }) => row.every((item) => item.transform![4] >= middle)).length;
    const leftOnly = ordered.filter(({ items: row }) => row.every((item) => item.transform![4] + item.width! < middle)).length;
    return { lines: ordered.map(({ items: row }) => text(row)).filter(Boolean), reliable: !(rightOnly >= 2 && leftOnly >= 2) };
  }
  if (paired.length < 2) return { lines: ordered.map(({ items: row }) => text(row)).filter(Boolean), reliable: false };

  const firstPairedY = paired[0].y;
  const header: string[] = [];
  const left: string[] = [];
  const right: string[] = [];
  let reliable = true;
  for (const row of ordered) {
    const spanning = row.items.some((item) => item.transform![4] < middle && item.transform![4] + item.width! > middle);
    if (spanning && row.y > firstPairedY) {
      header.push(text(row.items));
      continue;
    }
    if (spanning) reliable = false;
    const leftText = text(row.items.filter((item) => item.transform![4] < middle));
    const rightText = text(row.items.filter((item) => item.transform![4] >= middle));
    if (leftText) left.push(leftText);
    if (rightText) right.push(rightText);
  }
  return { lines: [...header, ...left, ...right], reliable };
}

function pdfConclusionStructure(pages: { lines: string[]; reliable: boolean }[]): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let current: DocumentSection | undefined;
  let activeLevel: number | undefined;
  let unsafe = false;
  let finished = false;
  let found = false;
  pages.forEach(({ lines, reliable }, pageIndex) => {
    if (!reliable && activeLevel !== undefined) unsafe = true;
    for (const [index, line] of lines.entries()) {
      const stop = inlineAcknowledgmentsPattern.test(line) || (isConclusionStopHeading(line) &&
        (!/^appendix\b/i.test(normalizeSectionHeading(line)) ||
          /^appendix(?:\s+[a-z0-9]+)?(?:\s*[:—–.-]\s*\S.*)?$/i.test(normalizeSectionHeading(line)) ||
          /^appendix\s+[A-Z0-9]+\s+[A-Z][^.!?]*$/.test(normalizeSectionHeading(line))));
      if (isConclusionHeading(line) || stop || isPdfSectionHeading(line)) {
        const sectionNumber = line.match(/^\d+(?:\.\d+)*/)?.[0];
        const level = sectionNumber ? sectionNumber.split(".").length : 1;
        if (activeLevel !== undefined && (stop || level <= activeLevel)) {
          activeLevel = undefined;
          finished = true;
        }
        current = {
          id: `conclusion-pdf-section-${sections.length}`,
          title: line,
          level,
          paragraphs: [],
          subsections: [],
          sourcePage: pageIndex + 1,
        };
        sections.push(current);
        if (!found && isConclusionHeading(line)) {
          activeLevel = level;
          found = true;
        }
      } else if (current) {
        current.paragraphs.push({ id: `conclusion-pdf-p-${pageIndex}-${index}`, text: line, sourcePage: pageIndex + 1 });
      }
      if (activeLevel !== undefined && !reliable) unsafe = true;
    }
    if (!reliable && activeLevel !== undefined) unsafe = true;
  });
  return unsafe || !finished ? [] : sections;
}

export function isPdfSectionHeading(line: string): boolean {
  // First check conclusion headings and special sections
  if (isConclusionHeading(line) ||
    /^(?:abstract|references|bibliography|acknowledg(?:e)?ments?|appendix(?:\s+(?:[a-z]|\d+))?|appendices|supplement(?:al|ary)(?:\s+(?:information|materials?))?)$/i.test(normalizeSectionHeading(line))) {
    return true;
  }

  // Handle appendix-style headings like "Appendix A: Additional Analysis"
  if (appendixHeading.test(line)) {
    return true;
  }

  // Handle single-letter appendix headings like "A. Additional Analysis"
  if (/^[A-Z](?:\.|:)\s+/.test(line) && line.length < 120) {
    // Extract the text after "A."
    const appendixText = line.replace(/^[A-Z](?:\.|:)\s+/, "").trim();
    if (appendixText.length >= 6 && isValidHeadingText(appendixText)) {
      return true;
    }
  }

  // Reject lines ending with ? or !
  if (/[!?]$/.test(line)) {
    return false;
  }

  const sectionNum = line.match(sectionNumberPattern);
  if (sectionNum) {
    const headingText = line.slice(sectionNum[0].length).trim();
    if (/^[a-z]/.test(headingText) || /^[a-z]+\s+(?:the|a|this|that|their|these)\b/i.test(headingText)) {
      return false;
    }
    const hasNumberSeparator = sectionNum[0].trimEnd().endsWith(".");
    const startsWithUnit = /^(hours?|days?|months?|years?|percent|degrees?|meters?|kilometers?|centimeters?|miles?|seconds?|minutes?|fahrenheit|celsius|kelvin|gauss|tesla|joules?|watts?|volts?|amperes?|hertz|pascals?|bars?|atm)\b/i.test(headingText);
    return (hasNumberSeparator || !startsWithUnit) && isValidHeadingText(headingText);
  }

  // Also handle headings without numbers but that look like section titles
  // (e.g., "Introduction", "Methods", "Results", "Discussion")
  if (line.length < 120 && !/[.!?]$/.test(line) && isValidHeadingText(line)) {
    // Known section-like words that often appear as top-level headings
    if (/^(abstract|introduction|methods?|results?|discussion|conclusions?|references|acknowledgments?|appendix)$/i.test(line)) {
      return true;
    }
  }

  return false;
}

function followsNumbering(previous: number[], next: number[]): boolean {
  const depth = next.length - 1;
  return next.slice(0, depth).every((number, index) => number === previous[index]) &&
    next[depth] === (previous[depth] ?? 0) + 1;
}

function splitJoinedHeadings(text: string): string[] {
  if (!sectionNumberPattern.test(text) && !appendixHeading.test(text)) return [text];

  const headings: string[] = [];
  let start = 0;
  const joins = text.matchAll(/(?<=\p{L})\s*(?=(?:\d+\.\s+[A-Z]|Appendix\s+[A-Z][.:]\s+))/gu);
  for (const { index } of joins) {
    const left = text.slice(start, index).trim();
    const right = text.slice(index).trimStart();
    const leftNumber = left.match(sectionNumberPattern)?.[1];
    const rightNumber = right.match(sectionNumberPattern)?.[1];
    const leftAppendix = left.match(appendixHeading)?.[1]?.toUpperCase();
    const rightAppendix = right.match(appendixHeading)?.[1]?.toUpperCase();
    const consecutiveNumbers = leftNumber && rightNumber && !leftNumber.includes(".") &&
      !rightNumber.includes(".") && Number(rightNumber) === Number(leftNumber) + 1;
    const consecutiveAppendices = leftAppendix !== undefined && rightAppendix !== undefined &&
      rightAppendix.charCodeAt(0) === leftAppendix.charCodeAt(0) + 1;
    if ((consecutiveNumbers || consecutiveAppendices) && isPdfSectionHeading(left) && isPdfSectionHeading(right)) {
      headings.push(left);
      start = index;
    }
  }
  headings.push(text.slice(start).trim());
  return headings;
}

export async function extractPdfDocument(pdfData: ArrayBuffer, publication: Publication): Promise<ScientificDocument> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(pdfData),
    stopAtErrors: false,
  });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const sections: DocumentSection[] = [];
  const figures: DocumentFigure[] = [];
  const tables: DocumentTable[] = [];
  const conclusionPages: { lines: string[]; reliable: boolean }[] = [];
  let ambiguous = false;
  let scannedPages = 0;
  let sectionPath: number[] = [];
  let mainHeadingFont: string | undefined;
  let activeAppendix: string | undefined;
  let appendixPath: number[] = [];

  for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const text = await page.getTextContent();
    const items = text.items as TextItem[];

    // Use new column-aware text extraction
    const pageStructure = analyzePageStructure(items, page.getViewport({ scale: 1 }).width);
    let lines = filterHeadersAndFooters(reconstructReadingOrder(pageStructure), pageNumber, numPages)
      .filter(({ text }) => Boolean(text))
      .flatMap(({ text, fontName }) => splitJoinedHeadings(text).map((heading) => ({ text: heading, fontName })));
    if (pageNumber === 1) {
      const abstractIndex = lines.findIndex(({ text }) => abstractHeading.test(text) || inlineAbstractPattern.test(text));
      if (abstractIndex >= 0) lines = lines.slice(abstractIndex);
    }

    // Also pass to conclusionLines for backward compatibility with conclusion section detection
    conclusionPages.push(conclusionLines(items, page.getViewport({ scale: 1 }).width));

    if (lines.length === 0) scannedPages += 1;

    let currentSection: DocumentSection = sections.at(-1) ?? {
      id: "section-1",
      title: "Document",
      level: 1,
      paragraphs: [],
      subsections: [],
    };

    for (let index = 0; index < lines.length; index += 1) {
      const { text: line, fontName } = lines[index];
      const inlineAbstract = line.match(inlineAbstractPattern);
      const inlineAcknowledgments = line.match(inlineAcknowledgmentsPattern);
      const numbered = line.match(sectionNumberPattern)?.[1].split(".").map(Number);
      const appendixChild = line.match(appendixSubheading);
      const appendixNumber = appendixChild?.[2].slice(1).split(".").map(Number);
      const appendix = line.match(appendixHeading)?.[1]?.toUpperCase();
      const main = numbered?.length === 1;
      const similarFont = !mainHeadingFont || !fontName || mainHeadingFont === fontName;
      const plausibleNumber = !numbered || (
        !activeAppendix && followsNumbering(sectionPath, numbered) &&
        (!main || similarFont || /^\d+\.\s/.test(line))
      );
      const heading = appendixChild && appendixNumber
        ? appendixChild[1] === activeAppendix && followsNumbering(appendixPath, appendixNumber) &&
          isValidHeadingText(appendixChild[3])
        : Boolean(inlineAbstract || inlineAcknowledgments) || (plausibleNumber && isPdfSectionHeading(line));
      if (heading) {
        if (numbered) sectionPath = numbered;
        if (main) mainHeadingFont ??= fontName;
        if (appendix) {
          activeAppendix = appendix;
          appendixPath = [];
        }
        if (appendixNumber) appendixPath = appendixNumber;
        const title = inlineAbstract || abstractHeading.test(line) ? "Abstract" : line;
        currentSection = {
          id: `section-${sections.length + 1}`,
          title: inlineAcknowledgments ? "Acknowledgments" : title,
          level: appendixChild ? appendixChild[2].split(".").length : numbered?.length ?? 1,
          paragraphs: [],
          subsections: [],
          sourcePage: pageNumber,
        };
        sections.push(currentSection);
        const inlineBody = inlineAbstract?.[1] ?? inlineAcknowledgments?.[1];
        if (inlineBody) {
          currentSection.paragraphs.push({
            id: `p-${pageNumber}-${index + 1}`,
            text: inlineBody,
            sourcePage: pageNumber,
          });
        }
      } else {
        if (sections.length === 0) sections.push(currentSection);
        const paragraph: DocumentParagraph = {
          id: `p-${pageNumber}-${index + 1}`,
          text: line,
          sourcePage: pageNumber,
        };
        currentSection.paragraphs.push(paragraph);
      }

      if (/^(?:fig(?:ure)?|table)\s*[\d.ivx]+/i.test(line) || /caption/i.test(line)) {
        if (/^table/i.test(line)) {
          tables.push({
            id: `table-${tables.length + 1}`,
            label: line.match(/table\s*[\d.ivx]+/i)?.[0],
            caption: line,
            sourcePage: pageNumber,
          });
        } else {
          figures.push({
            id: `figure-${figures.length + 1}`,
            label: line.match(/fig(?:ure)?\s*[\d.ivx]+/i)?.[0],
            caption: line,
            sourcePage: pageNumber,
          });
        }
      }
    }

    if (text.items.length > 0) ambiguous = ambiguous || pageNumber === 1;
  }

  const warnings: ScientificDocument["warnings"] = [];
  if (scannedPages === numPages) {
    warnings.push({ code: "ocr-not-supported", message: "This document appears to be scanned or image-only. OCR is not currently supported." });
  }
  if (scannedPages > 0 && scannedPages < numPages) {
    warnings.push({ code: "partial-extraction", message: `${scannedPages} page(s) contained no extractable text.` });
  }
  if (ambiguous) {
    warnings.push({ code: "ambiguous-reading-order", message: "Reading order may require review in multi-column or complex layouts." });
  }

  const referencesIndex = sections.findIndex((section) => /^(?:references|bibliography)$/i.test(normalizeSectionHeading(section.title)));

  return {
    id: publication.id,
    adapter: "pdfjs",
    pdfExtractionVersion: PDF_EXTRACTION_VERSION,
    metadata: {
      identifier: publication.arxivId,
      title: publication.title,
      authors: publication.authors,
      affiliations: [],
      firstAuthorAffiliation: publication.firstAuthorAffiliation,
      abstract: publication.abstract,
    },
    originalSource: publication.pdfUrl,
    sections,
    conclusionSections: pdfConclusionStructure(conclusionPages),
    figures,
    tables,
    references: referencesIndex >= 0 ? sections[referencesIndex].paragraphs : [],
    citations: [],
    appendices: sections.filter((section) => appendixHeading.test(section.title) || /^(?:appendix|appendices)$/i.test(section.title)),
    footnotes: [],
    mathExpressions: [],
    warnings,
    extractedAt: new Date().toISOString(),
    quality: warnings.length === 0 ? "medium" : "low",
  };
}
