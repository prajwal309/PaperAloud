import type {
  DocumentParagraph,
  DocumentSection,
  DocumentFigure,
  DocumentTable,
  ScientificDocument,
} from "./document-schema";
import type { Publication } from "./research";
import { isConclusionHeading, normalizeSectionHeading } from "./narration/headings";

type TextItem = { str: string; hasEOL?: boolean; transform?: number[] };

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
  let ambiguous = false;
  let scannedPages = 0;

  for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const text = await page.getTextContent();
    const items = text.items as TextItem[];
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
      const heading = isPdfSectionHeading(line);
      if (heading) {
        const sectionNumber = line.match(/^\d+(?:\.\d+)*/)?.[0];
        currentSection = {
          id: `section-${sections.length + 1}`,
          title: line,
          level: sectionNumber ? sectionNumber.split(".").length : 1,
          paragraphs: [],
          subsections: [],
          sourcePage: pageNumber,
        };
        sections.push(currentSection);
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
      abstract: publication.abstract,
    },
    originalSource: publication.pdfUrl,
    sections,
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
