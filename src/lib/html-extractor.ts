import DOMPurify from "dompurify";
import type {
  DocumentFigure,
  DocumentParagraph,
  DocumentSection,
  DocumentTable,
  ScientificDocument,
} from "./document-schema";
import type { Publication } from "./research";
import { mathmlToTex } from "./narration/mathml";

const cleanText = (value: string) =>
  value.replace(/\u00ad/g, "").replace(/\s+/g, " ").replace(/- (?=\w)/g, "").trim();

function stableId(prefix: string, index: number) {
  return `${prefix}-${index + 1}`;
}

function htmlParagraph(element: Element, id: string, sourceElement?: string): DocumentParagraph {
  const text = cleanText(element.textContent ?? "");
  const clone = element.cloneNode(true) as Element;
  const formulas = [...clone.querySelectorAll("math")];
  for (const math of formulas) {
    const tex = mathmlToTex(math) ?? "\\unsupported";
    math.replaceWith(clone.ownerDocument.createTextNode(`\\(${tex}\\)`));
  }
  return {
    id,
    text,
    ...(formulas.length ? { narrationText: cleanText(clone.textContent ?? "") } : {}),
    ...(sourceElement ? { sourceElement } : {}),
  };
}

function conclusionStructure(parsed: Document): DocumentSection[] {
  const selector = "section.ltx_section, section.ltx_subsection, section.ltx_subsubsection, section.ltx_appendix, section.ltx_acknowledgements, section.ltx_bibliography";
  return [...parsed.querySelectorAll(selector)].flatMap((element, index) => {
    const heading = element.querySelector(":scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6");
    const title = element.classList.contains("ltx_appendix") ? "Appendix"
      : element.classList.contains("ltx_acknowledgements") ? "Acknowledgments"
        : element.classList.contains("ltx_bibliography") ? "References"
          : cleanText(heading?.textContent ?? "");
    if (!title) return [];
    let depth = 1;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches(selector)) depth += 1;
    }
    return [{
      id: `conclusion-section-${index}`,
      title,
      level: depth,
      paragraphs: [...element.querySelectorAll(":scope > .ltx_para, :scope > .ltx_equation, :scope > .ltx_equationgroup")]
        .map((paragraph, paragraphIndex) => htmlParagraph(paragraph, `conclusion-paragraph-${index}-${paragraphIndex}`))
        .filter((paragraph) => paragraph.text || paragraph.narrationText),
      subsections: [],
    }];
  });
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
  const firstAuthor = parsed.querySelector(".ltx_authors .ltx_creator.ltx_role_author");
  const affiliation = firstAuthor?.querySelector(".ltx_contact.ltx_role_affiliation");
  const label = cleanText(affiliation?.querySelector(".ltx_contact_name")?.textContent ?? "");
  const affiliationText = cleanText(affiliation?.textContent ?? "");
  const firstAuthorAffiliation = (label && affiliationText.startsWith(label)
    ? affiliationText.slice(label.length).trim()
    : affiliationText) || publication.firstAuthorAffiliation;

  const sections: DocumentSection[] = [];
  const appendixSections: DocumentSection[] = [];
  let sectionIndex = 0;

  parsed.querySelectorAll("section.ltx_section, section.ltx_subsection, section.ltx_subsubsection").forEach((sectionElement) => {
    const heading = sectionElement.querySelector(":scope > h1, :scope > h2, :scope > h3, :scope > h4");
    const title = cleanText(heading?.textContent ?? "");
    if (!title) return;
    const level = heading?.tagName.match(/H([1-4])/)?.[1] ? Number(heading?.tagName.match(/H([1-4])/)?.[1]) : 2;
    const paragraphs: DocumentParagraph[] = [...sectionElement.querySelectorAll(":scope > .ltx_para, :scope > .ltx_equation, :scope > .ltx_equationgroup")]
      .map((paragraph, index) => htmlParagraph(paragraph, `paragraph-${sectionIndex}-${index}`, `section-${stableId("section", sectionIndex)}`))
      .filter((paragraph) => paragraph.text || paragraph.narrationText);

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
      firstAuthorAffiliation,
      abstract: publication.abstract,
    },
    originalSource: publication.absUrl,
    sections,
    conclusionSections: conclusionStructure(parsed),
    mathMarkupVersion: 2,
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
