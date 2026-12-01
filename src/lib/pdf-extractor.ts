import type {
  DocumentParagraph,
  DocumentSection,
  DocumentFigure,
  DocumentTable,
  ScientificDocument,
} from "./document-schema";
import type { Publication } from "./research";
import { isConclusionHeading, isConclusionStopHeading, normalizeSectionHeading } from "./narration/headings";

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
      const stop = isConclusionStopHeading(line) &&
        (!/^appendix\b/i.test(normalizeSectionHeading(line)) ||
          /^appendix(?:\s+[a-z0-9]+)?(?:\s*[:—–.-]\s*\S.*)?$/i.test(normalizeSectionHeading(line)) ||
          /^appendix\s+[A-Z0-9]+\s+[A-Z][^.!?]*$/.test(normalizeSectionHeading(line)));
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
  return isConclusionHeading(line) ||
    /^(?:abstract|references|bibliography|acknowledg(?:e)?ments?|appendix(?:\s+[a-z0-9]+)?|appendices|supplement(?:al|ary)(?:\s+(?:information|materials?))?)$/i.test(normalizeSectionHeading(line)) || (
    /^(?:[A-Z][A-Z0-9 .,&-]{3,80}|(?:\d+(?:\.\d+)*\.?)\s+[A-Z][A-Za-z])/u.test(line) &&
    line.length < 120 &&
    !/[.!?]$/.test(line)
  );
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

  for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const text = await page.getTextContent();
    const items = text.items as TextItem[];
    conclusionPages.push(conclusionLines(items, page.getViewport({ scale: 1 }).width));
    const lineGroups = new Map<string, string[]>();

    for (const item of items) {
      if (!item.str?.trim()) continue;
      const y = item.transform ? Math.round(item.transform[5]) : 0;
      const key = String(y);
      if (!lineGroups.has(key)) lineGroups.set(key, []);
      lineGroups.get(key)?.push(item.str);
    }

    const lines = [...lineGroups.entries()]
      .sort((a, b) => Number(b[0]) - Number(a[0]))
      .map(([, values]) => values.join(" ").replace(/\u00ad/g, "").replace(/\s+/g, " ").trim())
      .filter(Boolean);

    if (lines.length === 0) scannedPages += 1;

    let currentSection: DocumentSection = sections.at(-1) ?? {
      id: "section-1",
      title: "Document",
      level: 1,
      paragraphs: [],
      subsections: [],
    };
    if (sections.length === 0) sections.push(currentSection);

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const inlineAbstract = line.match(/^abstract\s*(?:[—–:]|[.-]\s+)\s*(\S.*)$/i);
      const heading = Boolean(inlineAbstract) || isPdfSectionHeading(line);
      if (heading) {
        const sectionNumber = line.match(/^\d+(?:\.\d+)*/)?.[0];
        currentSection = {
          id: `section-${sections.length + 1}`,
          title: inlineAbstract ? "Abstract" : line,
          level: sectionNumber ? sectionNumber.split(".").length : 1,
          paragraphs: [],
          subsections: [],
          sourcePage: pageNumber,
        };
        sections.push(currentSection);
        if (inlineAbstract) {
          currentSection.paragraphs.push({
            id: `p-${pageNumber}-${index + 1}`,
            text: inlineAbstract[1],
            sourcePage: pageNumber,
          });
        }
      } else {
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

  const referencesIndex = sections.findIndex((section) => /references|bibliography/i.test(section.title));

  return {
    id: publication.id,
    adapter: "pdfjs",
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
    appendices: sections.filter((section) => /appendix/i.test(section.title)),
    footnotes: [],
    mathExpressions: [],
    warnings,
    extractedAt: new Date().toISOString(),
    quality: warnings.length === 0 ? "medium" : "low",
  };
}
