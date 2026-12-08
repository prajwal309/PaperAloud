import type { SectionKind } from "./types";

const CANONICAL_HEADINGS: Readonly<Record<string, string>> = {
  abstract: "Abstract",
  introduction: "Introduction",
  background: "Background",
  "observations-data": "Observations and Data",
  methodology: "Methodology",
  results: "Results",
  discussion: "Discussion",
  conclusions: "Conclusions",
  acknowledgments: "Acknowledgments",
  appendices: "Appendices",
  references: "References",
  "figure-captions": "Figure captions",
  "table-captions": "Table captions",
};

function stripMarkup(title: string): string {
  return title
    .replace(/\\(?:section|subsection|subsubsection|paragraph)\*?\s*\{([^{}]*)\}/gi, "$1")
    .replace(/\\(?:textbf|textit|emph|textrm|mathrm)\s*\{([^{}]*)\}/gi, "$1")
    .replace(/\\label\s*\{[^{}]*\}/gi, "")
    .replace(/\\&/g, " and ")
    .replace(/\\[A-Za-z]+\*?/g, " ")
    .replace(/[${}]/g, " ")
    .replace(/[\\*_#]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSectionHeading(title: string): string {
  return stripMarkup(title)
    .replace(/^\s*(?:(?:\d+(?:\.\d+)*[.:]?)|(?:[IVXLCDM]+(?:[.):]|\s+)))\s*/i, "")
    .replace(/[:.]+\s*$/, "")
    .trim();
}

const appendixHeading = /^(?:appendix|appendices)\b/i;
const referenceHeading = /^(?:references?|bibliograph(?:y|ies))$/i;

export function isAppendixOrReferences(title: string): boolean {
  const heading = normalizeSectionHeading(title);
  return appendixHeading.test(heading) || referenceHeading.test(heading);
}

export function isClosingBackMatter(title: string): boolean {
  const heading = normalizeSectionHeading(title).replace(/&/g, "and").replace(/\s+/g, " ");
  return isAppendixOrReferences(title) ||
    /^(?:acknowledg(?:e)?ments?|(?:data|code)(?:\s+and\s+(?:data|code))?\s+availability(?:\s+statements?)?|authors?[’']?\s+contributions?(?:\s+statements?)?|funding(?:\s+statements?)?|(?:declaration of )?conflicts?\s+of\s+interest(?:\s+statements?)?|(?:declaration of )?competing\s+interests?|supplement(?:al|ary)(?:\s+(?:information|materials?))?)$/i.test(heading);
}

export function isConclusionHeading(title: string): boolean {
  const heading = normalizeSectionHeading(title);
  return /^(?:conclusions?|summary\s*(?:and|&)\s*conclusions?|discussion\s*(?:and|&)\s*conclusions?|concluding remarks?|conclusions?\s*(?:and|&)\s*(?:future work|outlook))$/i.test(heading);
}

function romanToArabic(value: string): number | undefined {
  const numerals: Readonly<Record<string, number>> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1_000 };
  const normalized = value.toUpperCase();
  let total = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    const current = numerals[normalized[index]];
    if (!current) return undefined;
    const next = numerals[normalized[index + 1]] ?? 0;
    total += current < next ? -current : current;
  }
  return total;
}

export function spokenSectionHeading(title: string, kind: SectionKind): string {
  const cleaned = stripMarkup(title);
  const numbered = cleaned.match(/^\s*(\d+(?:\.\d+)*\.?|[IVXLCDM]+(?:[.)]|(?=\s)))\s*(.*?)\s*$/i);
  const body = numbered ? numbered[2].replace(/^:\s*/, "") : cleaned;
  const meaningfulBody = body.replace(/[:.]+\s*$/, "").trim();
  const fallback = CANONICAL_HEADINGS[kind] ?? "Section";
  const heading = meaningfulBody || fallback;
  if (!numbered) return heading;

  const number = numbered[1].replace(/[.)]$/, "");
  const spokenNumber = /^\d/.test(number)
    ? number.replace(/\./g, " point ")
    : String(romanToArabic(number) ?? number);
  return `Section ${spokenNumber}: ${heading}`;
}
