/**
 * Journal detection module for identifying A&A and other manuscripts.
 * Uses metadata, running headers, LaTeX document class, and content analysis.
 */

import type { ParserInput, JournalDetectionResult } from "./parser-types";

const AA_PATTERNS = [
  /astronomy\s*&\s*astrophysics/i,
  /A\s*&\s*A(?:\s+proofs)?/i,
  /\bA&A\b/,
  /doi\.org\/10\.1051\/0004-6361/,
  /aa\.org/i,
  /edpsciences/i,
  /\\documentclass\{aa\}/i,
  /\\usepackage\{aa\}/i,
  /aa\.tex/i,
];

const AA_HEADER_PATTERNS = [
  /A\s*&\s*A(?:\s+proofs)?:/,
  /manuscript\s+no\./i,
  /springer/i,
];

export async function detectJournal(input: ParserInput): Promise<JournalDetectionResult> {
  const evidence: string[] = [];
  let aaScore = 0;

  // Check metadata
  if (input.documentMetadata?.journal) {
    if (/A&A|Astronomy.*Astrophysics/i.test(input.documentMetadata.journal)) {
      aaScore += 3;
      evidence.push(`Journal metadata: "${input.documentMetadata.journal}"`);
    }
  }

  // Check arXiv ID pattern (many A&A papers submitted to arXiv)
  if (input.documentMetadata?.arxivId) {
    // A&A papers on arXiv often have specific ID patterns
    if (/astro-ph|physics/.test(input.documentMetadata.arxivId)) {
      aaScore += 1;
      evidence.push(`arXiv ID pattern: ${input.documentMetadata.arxivId}`);
    }
  }

  // Check PDF content for A&A markers
  if (input.htmlContent) {
    const aaMatches = AA_PATTERNS.filter(p => p.test(input.htmlContent!));
    aaScore += aaMatches.length * 1;
    if (aaMatches.length > 0) {
      evidence.push(`Found ${aaMatches.length} A&A patterns in HTML`);
    }

    if (/a\s*&\s*a\s+proofs:\s+manuscript/i.test(input.htmlContent)) {
      aaScore += 2;
      evidence.push("Found A&A proof manuscript header");
    }
  }

  // Check LaTeX source
  if (input.latexSource) {
    if (/\\documentclass\{aa\}/.test(input.latexSource)) {
      aaScore += 3;
      evidence.push("Found A&A LaTeX document class");
    }
    if (/\\usepackage\{aa\}/.test(input.latexSource)) {
      aaScore += 2;
      evidence.push("Found A&A LaTeX package");
    }

    // Check for section commands
    if (/\\section\{/.test(input.latexSource)) {
      evidence.push("Found LaTeX section commands");
    }
  }

  // If we have PDF data, extract some text to check for headers
  if (input.pdfData) {
    // This would require PDF parsing; for now, check if other evidence suggests A&A
    if (aaScore > 0) {
      evidence.push("PDF data available for verification");
    }
  }

  // Normalize score to 0-1 range (3 point scale: 0-9)
  const confidence = Math.min(1, aaScore / 3);

  return {
    journal: confidence > 0.3 ? "A&A" : undefined,
    confidence,
    evidence,
  };
}

/**
 * Heuristic checks for A&A specific formatting
 */
export function isLikelyAAManuscript(input: ParserInput): boolean {
  // Quick checks without deep analysis
  if (input.documentMetadata?.journal?.match(/A&A|Astronomy.*Astrophysics/i)) {
    return true;
  }

  if (input.latexSource?.includes("\\documentclass{aa}")) {
    return true;
  }

  if (input.htmlContent?.match(/a\s*&\s*a\s+proofs:\s+manuscript/i)) {
    return true;
  }

  if (input.pdfUrl?.includes("arxiv.org")) {
    return true; // Most A&A papers are on arXiv
  }

  return false;
}

/**
 * Extract potential running headers from content
 * Used to filter out header/footer text
 */
export function extractPotentialHeaders(text: string[]): Set<string> {
  const potentialHeaders = new Set<string>();

  // Find text that appears at the beginning of multiple lines
  // (common for running headers/footers)
  const textFrequency = new Map<string, number>();

  for (const line of text) {
    const trimmed = line.trim();
    if (trimmed.length > 3 && trimmed.length < 100) {
      textFrequency.set(trimmed, (textFrequency.get(trimmed) || 0) + 1);
    }
  }

  // If a line appears 3+ times, it's likely a repeated header/footer
  for (const [text, count] of textFrequency.entries()) {
    if (count >= 3) {
      potentialHeaders.add(text);
    }
  }

  // Add common A&A header patterns
  for (const pattern of AA_HEADER_PATTERNS) {
    for (const line of text) {
      if (pattern.test(line)) {
        potentialHeaders.add(line.trim());
      }
    }
  }

  return potentialHeaders;
}
