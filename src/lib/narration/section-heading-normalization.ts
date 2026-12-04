/**
 * Section heading detection and normalization for scientific papers.
 * 
 * Converts numbered section headings into natural spoken format:
 * - "1. Introduction" → "Section 1: Introduction" (for TTS narration)
 * - Preserves subsection headings (2.1, 2.2) as-is
 * - Supports various journal formats (A&A, ApJ, MNRAS, arXiv)
 * - Prevents duplicating "Section" if already present
 */

export interface NormalizedHeading {
  original: string;
  normalized: string;
  isTopLevelSection: boolean;
  sectionNumber: string | null;
}

/**
 * Detect if text is a top-level section heading.
 * Top-level sections are numbered with single digits: 1, 2, 3, etc.
 * NOT subsections: 2.1, 2.2, 2.1.1, etc.
 */
function isTopLevelSectionHeading(text: string): boolean {
  // Match patterns like:
  // "1. Introduction"
  // "1 Introduction"
  // "1) Introduction"
  // "§1 Introduction" (for some journals)
  // "1. INTRODUCTION"
  
  const topLevelPattern = /^[§]?\s*(\d+)[\.\)\s]+\S/;
  const match = text.match(topLevelPattern);
  
  if (!match) return false;
  
  const sectionNum = match[1];
  
  // Single digit section number only (1-9)
  if (!/^\d$/.test(sectionNum)) {
    return false;
  }
  
  // Reject if it's followed by another dot (subsection like 1.2)
  // This catches patterns where the entire text is "1.2 Title"
  if (/\.\d/.test(text)) {
    return false;
  }
  
  return true;
}

/**
 * Extract section number from heading text.
 * Returns the section number (e.g., "1", "2") or null if not found.
 */
function extractSectionNumber(text: string): string | null {
  const pattern = /^[§]?\s*(\d+)[\.\)\s]+/;
  const match = text.match(pattern);
  return match ? match[1] : null;
}

/**
 * Normalize a section heading for TTS narration.
 * Converts "2. Methodology" to "Section 2: Methodology" if needed.
 */
function normalizeSectionHeadingForTTS(heading: string): string {
  const sectionNum = extractSectionNumber(heading);
  if (!sectionNum) return heading;
  
  // Check if heading already contains "Section" or "Sec."
  if (/^(Section|Sec\.)\s+/i.test(heading)) {
    return heading; // Already normalized, avoid duplication
  }
  
  // Extract the heading text after the section number
  // Matches: "1. Title", "1) Title", "1 Title", "§1 Title"
  const textPattern = /^[§]?\s*\d+[\.\)\s]+(.+)$/;
  const textMatch = heading.match(textPattern);
  
  if (!textMatch) return heading;
  
  const headingText = textMatch[1].trim();
  
  // Format: "Section 1: Heading"
  return `Section ${sectionNum}: ${headingText}`;
}

/**
 * Handle special journal-specific formats.
 */
function normalizeJournalFormat(heading: string): string {
  // A&A style: often uses just "2. Methodology" with single digit
  // ApJ style: similar to A&A
  // MNRAS style: similar to A&A
  // arXiv: varies, often "1 Introduction"
  
  // All these follow the same pattern for top-level sections
  return normalizeSectionHeadingForTTS(heading);
}

/**
 * Detect appendix-like headings.
 * Examples: "Appendix A: ...", "Appendix A.1: ...", "Appendix B: ..."
 */
function isAppendixHeading(text: string): boolean {
  return /^Appendix\s+[A-Z](?:\.\d)?[\.\:\s]+/i.test(text);
}

/**
 * Normalize a complete heading, including appendices.
 */
export function normalizeHeading(heading: string): NormalizedHeading {
  const original = heading;
  let normalized = heading;
  let isTopLevelSection = false;
  let sectionNumber: string | null = null;
  
  // Check for appendix first (don't modify appendix headings)
  if (isAppendixHeading(heading)) {
    isTopLevelSection = false;
    return {
      original,
      normalized, // Keep appendix as-is
      isTopLevelSection,
      sectionNumber,
    };
  }
  
  // Check if it's a top-level section heading
  if (isTopLevelSectionHeading(heading)) {
    isTopLevelSection = true;
    sectionNumber = extractSectionNumber(heading);
    normalized = normalizeJournalFormat(heading);
  }
  
  return {
    original,
    normalized,
    isTopLevelSection,
    sectionNumber,
  };
}

/**
 * Apply section heading normalization to text that includes headings.
 * 
 * This is a simplified version that works line-by-line.
 * For more complex document structures, integrate with the document parser.
 */
export function normalizeSectionHeadingsInText(text: string): string {
  const lines = text.split("\n");
  
  return lines
    .map((line) => {
      const trimmed = line.trim();
      
      // Skip empty lines
      if (!trimmed) return line;
      
      // Try to normalize if it looks like a heading
      // Heuristic: short lines (< 100 chars) with section pattern
      if (trimmed.length < 100 && isTopLevelSectionHeading(trimmed)) {
        const result = normalizeHeading(trimmed);
        
        // Preserve original indentation
        const indentation = line.match(/^\s*/)?.[0] || "";
        return indentation + result.normalized;
      }
      
      return line;
    })
    .join("\n");
}

/**
 * Detect and normalize section headings in a chunk of text.
 * Returns array of positions where section headings were found.
 */
export function detectSectionHeadings(
  text: string
): Array<{
  position: number;
  heading: string;
  normalized: string;
  sectionNumber: string | null;
}> {
  const results = [];
  const lines = text.split("\n");
  let currentPosition = 0;
  
  for (const line of lines) {
    const trimmed = line.trim();
    
    if (trimmed && trimmed.length < 100 && isTopLevelSectionHeading(trimmed)) {
      const normalized = normalizeHeading(trimmed);
      results.push({
        position: currentPosition,
        heading: trimmed,
        normalized: normalized.normalized,
        sectionNumber: normalized.sectionNumber,
      });
    }
    
    currentPosition += line.length + 1; // +1 for newline
  }
  
  return results;
}

/**
 * Idempotent normalization: running multiple times should not duplicate prefixes.
 * This function is safe to call repeatedly on the same text.
 */
export function idempotentNormalizeHeading(heading: string): string {
  // If already normalized (starts with "Section X:"), return as-is
  if (/^Section\s+\d+:\s+/i.test(heading)) {
    return heading;
  }
  
  // If it's a top-level section, normalize it
  if (isTopLevelSectionHeading(heading)) {
    return normalizeHeading(heading).normalized;
  }
  
  // Otherwise, return unchanged
  return heading;
}
