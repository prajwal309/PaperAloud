/**
 * Front-matter extraction orchestrator
 * Routes to journal-specific extractors based on document type
 */

import type { ScientificDocument } from "../document-schema";
import type { FrontMatter, JournalType, FrontMatterOptions, FrontMatterExtractionResult } from "./types";
import { extractAAFrontMatter } from "./aa-frontmatter";

/**
 * Default extraction options
 */
const DEFAULT_OPTIONS: FrontMatterOptions = {
  includeAffiliations: true,
  simplifyAffiliations: true,
  maxAuthorsToExtract: 10,
  parseAbstractComponents: true,
  detectJournalMetadata: true,
};

/**
 * Extract front-matter from a scientific document
 * Automatically routes to appropriate journal-specific extractor
 */
export function extractFrontMatter(
  document: ScientificDocument,
  options: Partial<FrontMatterOptions> = {}
): FrontMatterExtractionResult {
  const startTime = performance.now();
  const opts = { ...DEFAULT_OPTIONS, ...options };

  try {
    // If metadata is already populated, use it
    if (document.metadata.title && document.metadata.authors.length > 0) {
      const frontmatter: FrontMatter = {
        title: {
          raw: document.metadata.title,
          cleaned: document.metadata.title,
          confidence: "high",
          warnings: [],
        },
        authors: document.metadata.authors.map((name) => ({
          name,
          affiliations: document.metadata.affiliations
            .filter((aff) => aff !== "")
            .map((aff) => ({
              raw: aff,
              institution: aff,
            })),
        })),
        journalType: detectJournal(document) as JournalType,
        abstract: {
          raw: document.metadata.abstract || "",
          components: [],
          hasStructuredFormat: false,
          keywords: [],
          confidence: document.metadata.abstract ? "high" : "low",
        },
        confidence: "high",
        warnings: [],
      };

      return {
        success: true,
        frontmatter,
        diagnostics: {
          sourceType: "metadata",
          processingTime: performance.now() - startTime,
          pagesExamined: 1,
        },
      };
    }

    // Otherwise, extract from document content
    const journal = detectJournal(document);

    let extracted: FrontMatter | null = null;

    if (journal === "aa") {
      // Extract text from first few sections
      const extractedText = extractTextFromDocument(document, 2);
      extracted = extractAAFrontMatter(extractedText, opts);
    } else {
      // Fall back to generic extraction using existing metadata
      extracted = extractGenericFrontMatter(document, opts);
    }

    if (!extracted) {
      return {
        success: false,
        error: `Could not extract front-matter for journal type: ${journal}`,
      };
    }

    return {
      success: true,
      frontmatter: extracted,
      diagnostics: {
        sourceType: "text",
        processingTime: performance.now() - startTime,
        pagesExamined: 1,
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error during front-matter extraction",
    };
  }
}

/**
 * Detect journal type from document metadata and content
 */
function detectJournal(document: ScientificDocument): JournalType {
  // Check for A&A indicators in metadata
  if (document.metadata.title) {
    // Could add more sophisticated journal detection here
  }

  // Check for A&A identifiers in sections
  for (const section of document.sections.slice(0, 5)) {
    if (/Astronomy\s*&\s*Astrophysics|A&A proofs|Manuscript no\./.test(section.title)) {
      return "aa";
    }
  }

  // Check for arXiv
  if (document.metadata.identifier?.includes("arxiv")) {
    return "arxiv";
  }

  return "unknown";
}

/**
 * Extract text from first N pages of document
 */
function extractTextFromDocument(document: ScientificDocument, maxPages: number): string {
  const lines: string[] = [];

  // Add sections from first few pages
  for (const section of document.sections.slice(0, Math.min(5, maxPages * 2))) {
    lines.push(section.title);

    // Add first few paragraphs to get enough context
    for (const para of section.paragraphs.slice(0, 3)) {
      if (para.text) {
        lines.push(para.text);
      }
    }
  }

  return lines.join("\n");
}

/**
 * Generic front-matter extraction fallback
 */
function extractGenericFrontMatter(document: ScientificDocument, options: FrontMatterOptions): FrontMatter {
  return {
    title: {
      raw: document.metadata.title,
      cleaned: document.metadata.title,
      confidence: "high",
      warnings: [],
    },
    authors: document.metadata.authors.map((name) => ({
      name,
      affiliations: document.metadata.affiliations
        .filter((aff) => aff !== "")
        .slice(0, 1)
        .map((aff) => ({
          raw: aff,
          institution: aff,
        })),
    })),
    journalType: detectJournal(document) as JournalType,
    abstract: {
      raw: document.metadata.abstract || "",
      components: [],
      hasStructuredFormat: false,
      keywords: [],
      confidence: document.metadata.abstract ? "high" : "low",
    },
    confidence: "medium",
    warnings: ["Using generic front-matter extraction"],
  };
}

/**
 * Update document metadata with extracted front-matter
 */
export function applyFrontMatterToDocument(
  document: ScientificDocument,
  frontmatter: FrontMatter
): ScientificDocument {
  return {
    ...document,
    metadata: {
      ...document.metadata,
      title: frontmatter.title.cleaned,
      authors: frontmatter.authors.map((a) => a.name),
      affiliations: frontmatter.authors
        .flatMap((a) => a.affiliations.map((aff) => aff.institution || aff.raw))
        .filter((v, i, a) => a.indexOf(v) === i), // Deduplicate
      firstAuthorAffiliation:
        frontmatter.authors.length > 0 && frontmatter.authors[0].affiliations.length > 0
          ? frontmatter.authors[0].affiliations[0].institution || frontmatter.authors[0].affiliations[0].raw
          : undefined,
    },
  };
}
