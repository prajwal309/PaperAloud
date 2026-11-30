export type ExtractionAdapter = "arxiv-html" | "pdfjs" | "manual-pdf";

export type DocumentWarning = {
  code:
    | "html-unavailable"
    | "ocr-not-supported"
    | "ambiguous-reading-order"
    | "corrupted-pdf"
    | "network-error"
    | "partial-extraction";
  message: string;
};

export type DocumentParagraph = {
  id: string;
  text: string;
  sourcePage?: number;
  sourceElement?: string;
};

export type DocumentSection = {
  id: string;
  title: string;
  level: number;
  paragraphs: DocumentParagraph[];
  subsections: DocumentSection[];
  sourcePage?: number;
};

export type DocumentFigure = {
  id: string;
  label?: string;
  caption: string;
  sourcePage?: number;
  sourceElement?: string;
};

export type DocumentTable = {
  id: string;
  label?: string;
  caption: string;
  sourcePage?: number;
  sourceElement?: string;
};

export type DocumentMetadata = {
  identifier: string;
  version?: string;
  title: string;
  authors: string[];
  affiliations: string[];
  abstract: string;
};

export type ScientificDocument = {
  id: string;
  adapter: ExtractionAdapter;
  metadata: DocumentMetadata;
  originalSource: string;
  sections: DocumentSection[];
  figures: DocumentFigure[];
  tables: DocumentTable[];
  references: DocumentParagraph[];
  citations: string[];
  appendices: DocumentSection[];
  footnotes: DocumentParagraph[];
  mathExpressions: string[];
  warnings: DocumentWarning[];
  extractedAt: string;
  quality: "high" | "medium" | "low";
};
