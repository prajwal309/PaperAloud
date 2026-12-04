/**
 * Type definitions and interfaces for the modular parser architecture.
 * Supports multiple journal-specific and generic parsing strategies.
 */

export interface ParsedSection {
  id: string;
  title: string;
  level: number; // 1=top-level section, 2=subsection, 3=subsubsection
  content: string;
  startPage: number;
  endPage?: number;
  subsections: ParsedSection[];
  isAppendix?: boolean;
  metadata?: Record<string, unknown>;
}

export interface DocumentStructure {
  title: string;
  abstract?: string;
  sections: ParsedSection[];
  appendices: ParsedSection[];
  references: string[];
  confidence: "high" | "medium" | "low";
  parserUsed: string;
  warnings: Array<{
    code: string;
    message: string;
    severity: "info" | "warning" | "error";
  }>;
}

export interface ParserInput {
  pdfData?: ArrayBuffer;
  pdfUrl?: string;
  htmlContent?: string;
  latexSource?: string;
  documentMetadata?: {
    title?: string;
    authors?: string[];
    journal?: string;
    arxivId?: string;
    pdfUrl?: string;
  };
}

export interface ParserOutput {
  success: boolean;
  structure?: DocumentStructure;
  error?: string;
  parserUsed: string;
  parseTime: number;
}

export interface JournalDetectionResult {
  journal?: string;
  confidence: number; // 0-1
  evidence: string[];
}

export interface ParserStrategy {
  name: string;
  priority: number; // Higher = tried first
  canHandle(input: ParserInput): Promise<boolean>;
  parse(input: ParserInput): Promise<ParserOutput>;
  detect(input: ParserInput): Promise<JournalDetectionResult>;
}
