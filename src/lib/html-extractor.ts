import DOMPurify from "dompurify";
import type {
  DocumentFigure,
  DocumentParagraph,
  DocumentSection,
  DocumentTable,
  ScientificDocument,
} from "./document-schema";
import type { Publication } from "./research";

const cleanText = (value: string) =>
  value.replace(/\u00ad/g, "").replace(/\s+/g, " ").replace(/- (?=\w)/g, "").trim();

function stableId(prefix: string, index: number) {
  return `${prefix}-${index + 1}`;
}

export function extractArxivHtml(html: string, publication: Publication): ScientificDocument {
  const sanitized = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, mathMl: true, svg: false },
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "button", "nav"],
  });
  const parser = new DOMParser();
  const parsed = parser.parseFromString(sanitized, "text/html");

  parsed.querySelectorAll("header, footer, aside, nav, form, button, .ltx_page_navbar").forEach((node) => node.remove());

  const affiliations = [...parsed.querySelectorAll(".ltx_person, .ltx_author")].map((node) => cleanText(node.textContent ?? "")).filter(Boolean);

  const sections: DocumentSection[] = [];
  const appendixSections: DocumentSection[] = [];
  let sectionIndex = 0;

  parsed.querySelectorAll("section.ltx_section, section.ltx_subsection, section.ltx_subsubsection").forEach((sectionElement) => {
    const heading = sectionElement.querySelector(":scope > h1, :scope > h2, :scope > h3, :scope > h4");
    const title = cleanText(heading?.textContent ?? "");
    if (!title) return;
    const level = heading?.tagName.match(/H([1-4])/)?.[1] ? Number(heading?.tagName.match(/H([1-4])/)?.[1]) : 2;
    const paragraphs: DocumentParagraph[] = [...sectionElement.querySelectorAll(":scope > .ltx_para")].map((paragraph, index) => ({
      id: `paragraph-${sectionIndex}-${index}`,
      text: cleanText(paragraph.textContent ?? ""),
      sourceElement: `section-${stableId("section", sectionIndex)}`,
    })).filter((paragraph) => paragraph.text);

    const section: DocumentSection = {
      id: stableId("section", sectionIndex),
      title,
      level,
      paragraphs,
      subsections: [],
    };
    sectionIndex += 1;
    if (/appendix/i.test(title)) appendixSections.push(section);
    else sections.push(section);
  });

  if (sections.length === 0) {
    const textParagraphs = [...parsed.querySelectorAll("main p, article p, .ltx_para")]
      .filter((node) => !node.closest("table, figure"));
    const paragraphs: DocumentParagraph[] = textParagraphs
      .map((node, index) => ({
        id: `paragraph-0-${index}`,
        text: cleanText(node.textContent ?? ""),
        sourceElement: "article",
      }))
      .filter((paragraph) => paragraph.text);
    sections.push({
      id: "section-1",
      title: "Document",
      level: 1,
      paragraphs,
      subsections: [],
    });
  }

  const figures: DocumentFigure[] = [...parsed.querySelectorAll("figure")].map((figure, index) => ({
    id: stableId("figure", index),
    label: cleanText(figure.querySelector("figcaption .ltx_tag, figcaption")?.textContent ?? "") || undefined,
    caption: cleanText(figure.querySelector("figcaption")?.textContent ?? ""),
    sourceElement: `figure-${index + 1}`,
  }));

  const tables: DocumentTable[] = [...parsed.querySelectorAll("table")].map((table, index) => ({
    id: stableId("table", index),
    label: cleanText(table.closest("figure")?.querySelector("figcaption")?.textContent ?? "") || undefined,
    caption: cleanText(table.closest("figure")?.querySelector("figcaption")?.textContent ?? ""),
    sourceElement: `table-${index + 1}`,
  }));

  const references: DocumentParagraph[] = [...parsed.querySelectorAll(".ltx_bibliography .ltx_item, .ltx_bibitem")]
    .map((node, index) => ({
      id: `reference-${index + 1}`,
      text: cleanText(node.textContent ?? ""),
      sourceElement: "references",
    }))
    .filter((reference) => reference.text);

  const footnotes: DocumentParagraph[] = [...parsed.querySelectorAll(".ltx_note, .footnote")]
    .map((node, index) => ({
      id: `footnote-${index + 1}`,
      text: cleanText(node.textContent ?? ""),
      sourceElement: "footnotes",
    }))
    .filter((footnote) => footnote.text);

  const citations = [...parsed.querySelectorAll(".ltx_cite")].map((node) => cleanText(node.textContent ?? "")).filter(Boolean);
  const mathExpressions = [...parsed.querySelectorAll("math")]
    .map((node) => node.getAttribute("alttext") || node.textContent || "")
    .map(cleanText)
    .filter(Boolean);

  return {
    id: publication.id,
    adapter: "arxiv-html",
    metadata: {
      identifier: publication.arxivId,
      title: publication.title,
      authors: publication.authors,
      affiliations,
      abstract: publication.abstract,
    },
    originalSource: publication.absUrl,
    sections,
    figures,
    tables,
    references,
    citations,
    appendices: appendixSections,
    footnotes,
    mathExpressions,
    warnings: [],
    extractedAt: new Date().toISOString(),
    quality: sections.length > 1 ? "high" : "medium",
  };
}
