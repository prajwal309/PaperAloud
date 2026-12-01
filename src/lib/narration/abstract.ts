import type { DocumentSection, ScientificDocument } from "../document-schema";
import type { Publication } from "../research";
import { normalizeSectionHeading } from "./headings";
import { prepareNarration } from "./prepare";
import { estimateNarrationSeconds } from "./duration";

export function metadataDocument(paper: Publication): ScientificDocument {
  return {
    id: paper.id,
    adapter: "arxiv-metadata",
    metadata: {
      identifier: paper.arxivId,
      version: paper.absUrl.match(/v\d+$/)?.[0],
      title: paper.title,
      authors: paper.authors,
      affiliations: [],
      firstAuthorAffiliation: paper.firstAuthorAffiliation,
      abstract: paper.abstract,
    },
    originalSource: paper.absUrl,
    sections: [],
    figures: [],
    tables: [],
    references: [],
    citations: [],
    appendices: [],
    footnotes: [],
    mathExpressions: [],
    warnings: [],
    extractedAt: "",
    quality: "high",
  };
}

function findAbstract(sections: DocumentSection[]): DocumentSection | undefined {
  for (const section of sections) {
    if (/^abstract$/i.test(normalizeSectionHeading(section.title))) return section;
    const child = findAbstract(section.subsections);
    if (child) return child;
  }
}

export function abstractDocument(document: ScientificDocument): ScientificDocument | null {
  const section = document.metadata.abstract.trim() ? undefined : findAbstract(document.sections);
  if (!document.metadata.abstract.trim() && !section) return null;
  return {
    ...document,
    sections: section ? [section] : [],
    appendices: [],
    figures: [],
    tables: [],
    references: [],
    footnotes: [],
    mathExpressions: [],
  };
}

export function estimateAbstractDuration(document: ScientificDocument): number | undefined {
  const abstract = abstractDocument(document);
  if (!abstract) return undefined;
  const prepared = prepareNarration(abstract, {
    includeReferences: false,
    includeAcknowledgments: false,
    includeFigureCaptions: false,
    includeTableCaptions: false,
    includeTableRows: false,
  });
  return prepared.sections.some((section) => section.segments.length)
    ? estimateNarrationSeconds(prepared)
    : undefined;
}
