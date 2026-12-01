export type SectionKind =
  | "abstract"
  | "introduction"
  | "background"
  | "observations-data"
  | "methodology"
  | "results"
  | "discussion"
  | "conclusions"
  | "references"
  | "acknowledgments"
  | "appendices"
  | "figure-captions"
  | "table-captions"
  | "other";

export type NarrationMode = "full" | "abstract" | "conclusion";

export type NarrationOptions = {
  includeReferences: boolean;
  includeAcknowledgments: boolean;
  includeFigureCaptions: boolean;
  includeTableCaptions: boolean;
  includeTableRows: boolean;
};

export type NarrationWarning = {
  code: "unsupported-expression" | "uncertain-word-break" | "reading-order" | "unplaced-expression" | "extraction-warning" | "removed-artifact";
  message: string;
  sourceId?: string;
  expression?: string;
};

export type NarrationSegment = {
  id: string;
  sourceId: string;
  sourceIds: string[];
  sourcePage?: number;
  originalText: string;
  narrationText: string;
  warnings: NarrationWarning[];
};

export type NarrationSection = {
  id: string;
  title: string;
  kind: SectionKind;
  chapter?: { id: string; title: string; kind: SectionKind };
  speakHeading?: boolean;
  segments: NarrationSegment[];
};

export type NarrationDocument = {
  documentId: string;
  sections: NarrationSection[];
  warnings: NarrationWarning[];
};
