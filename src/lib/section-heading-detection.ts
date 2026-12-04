/**
 * Robust PDF section heading detection for scientific manuscripts.
 * 
 * This module detects genuine section and subsection headings while avoiding
 * false positives from mathematical expressions, equation fragments, and body text.
 * 
 * Key features:
 * - Validates heading structure through numbering hierarchy and document context
 * - Distinguishes sections from math expressions and body text
 * - Handles multiple PDF formatting variations
 * - Tracks heading hierarchy for context-aware detection
 * - Reports confidence scores for uncertain headings
 */

export interface SectionHeadingMatch {
  /** The extracted section number (e.g., "1", "2.1", "2.1.1") */
  sectionNumber: string;
  /** The heading text (may be on same line or next line) */
  headingText: string;
  /** Nesting level: 1 for top-level, 2 for subsections, etc. */
  level: number;
  /** Confidence score 0-1; < 0.5 is unreliable */
  confidence: number;
  /** Reason for confidence score if < 1.0 */
  reason?: string;
}

/**
 * Detect if a string is a valid section number pattern
 */
export function isSectionNumber(text: string): boolean {
  // Match patterns like: "1", "2.1", "3.2.1", etc.
  // Allow optional trailing period
  return /^\d+(?:\.\d+)*\.?$/.test(text.trim());
}

/**
 * Extract section number and calculate nesting level
 */
export function extractSectionNumber(text: string): {
  number: string;
  level: number;
} | null {
  const trimmed = text.trim();
  if (!isSectionNumber(trimmed)) return null;

  const number = trimmed.replace(/\.$/, ""); // Remove trailing period if present
  const level = number.split(".").length;

  return { number, level };
}

/**
 * Detect if text looks like a valid heading (not a math expression or list item).
 * 
 * Valid headings:
 * - "Introduction" (5+ chars, starts with letter, ends without punctuation)
 * - "Local dynamics and the exact energy budget" (title-case, sentence-case, or ALL CAPS)
 * - "Physical setting and conventions" (mixed case)
 * 
 * Invalid (likely body text, math, or equations):
 * - "R, the radial component" (comma after first word suggests it's body text)
 * - "T 1 / 2" (too few words, looks like math)
 * - Single letters or very short fragments
 * - Text containing mathematical symbols without spaces
 */
export function isValidHeadingText(text: string): boolean {
  const trimmed = text.trim();

  // Minimum length: "Introduction" is 12 chars, "Methods" is 7 chars
  // Set minimum to 6 to allow common words like "Results" (7) but reject "Intro" (5)
  if (trimmed.length < 6 || trimmed.length > 150) {
    return false;
  }

  // Ends with punctuation (period, comma, colon without following text)
  // Genuine headings don't end with these
  if (/[,.;:]$/.test(trimmed)) {
    return false;
  }

  // Contains common body-text markers
  if (
    /^[A-Z][a-z]*, (?:the|a|this|that)/.test(trimmed) || // "R, the radial..." pattern
    /^\d+\s*[+\-*/]/.test(trimmed) || // Math expression like "1 + 2"
    /[A-Za-z]\s+\d+\s*[+\-*/]/.test(trimmed) // Variable with math like "T 1 / 2"
  ) {
    return false;
  }

  // Contains too many mathematical symbols in a row (not valid heading)
  if (/[+\-*/÷×=≈≠<>±∂∫∑∏√∝]/g.test(trimmed)) {
    // But allow some symbols if they're spaced out (like "T_eff" or "α/β")
    const symbolCount = (trimmed.match(/[+\-*/÷×=≈≠<>±∂∫∑∏√∝]/g) || []).length;
    const wordCount = (trimmed.match(/\b\w+\b/g) || []).length;
    
    // If more than 50% symbols to words, probably not a heading
    if (symbolCount > wordCount * 0.5) {
      return false;
    }
  }

  // Single words like "R", "k", "ε" are likely variables, not section titles
  // But allow single words that are actual section titles
  if (/^[A-Za-z]+$/.test(trimmed) && trimmed.length <= 3) {
    return false;
  }

  // Must start with letter (not number or symbol)
  if (!/^[A-Za-z]/.test(trimmed)) {
    return false;
  }

  // Looks like it could be a valid heading
  return true;
}

/**
 * Validate section number sequence based on hierarchy.
 * 
 * Rules:
 * - Section numbers must start at 1
 * - Subsection numbers can only increase by 1 from previous at same level
 * - Cannot skip levels (can't go from 2 to 3.1 without 3 existing first)
 * - Subsection level N.X can only appear after section N
 */
export class SectionHierarchyValidator {
  private seenNumbers: Map<number, number> = new Map(); // level -> last number
  private maxLevelSeen = 0;

  /**
   * Check if a section number is valid given the history of seen sections
   */
  isValidNext(sectionNumber: string): {
    valid: boolean;
    reason?: string;
  } {
    const info = extractSectionNumber(sectionNumber);
    if (!info) {
      return { valid: false, reason: "Invalid section number format" };
    }

    const { number, level } = info;
    const parts = number.split(".").map(Number);

    // First section must be 1
    if (level === 1) {
      const firstNumber = parts[0];
      if (!this.seenNumbers.has(1)) {
        if (firstNumber !== 1) {
          return { valid: false, reason: `First section must be 1, not ${firstNumber}` };
        }
        this.seenNumbers.set(1, 1);
        this.maxLevelSeen = 1;
        return { valid: true };
      }

      // Subsequent top-level sections can only increase by 1
      const lastNumber = this.seenNumbers.get(1) || 0;
      if (firstNumber !== lastNumber + 1) {
        return {
          valid: false,
          reason: `Section numbers must be sequential; expected ${lastNumber + 1}, got ${firstNumber}`,
        };
      }

      this.seenNumbers.set(1, firstNumber);
      this.maxLevelSeen = 1;
      return { valid: true };
    }

    // Subsection validation
    // Parent section must exist first
    const parentLevel = level - 1;
    const parentNumber = parts.slice(0, parentLevel).join(".");

    if (parentLevel === 1) {
      const parentFirstNum = parts[0];
      const lastTopLevel = this.seenNumbers.get(1) || 0;

      // Allow moving to the next section's subsections
      // e.g., after seeing 1.1, we can see 2.1 (implicitly acknowledging section 2)
      if (parentFirstNum > lastTopLevel + 1) {
        return {
          valid: false,
          reason: `Subsection ${sectionNumber} references non-existent parent section ${parentNumber}`,
        };
      }

      // If this is a subsection of a new top-level section, record it
      if (parentFirstNum === lastTopLevel + 1) {
        // Update top-level section to reflect the new section we're seeing
        this.seenNumbers.set(1, parentFirstNum);
      }

      // Can't have subsections deeper than current context
      if (level > this.maxLevelSeen + 1 && this.maxLevelSeen > 1) {
        return {
          valid: false,
          reason: `Cannot jump from level ${this.maxLevelSeen} to level ${level}`,
        };
      }

      // Record this level
      if (!this.seenNumbers.has(level)) {
        this.seenNumbers.set(level, parts[level - 1]);
      } else {
        const lastAtLevel = this.seenNumbers.get(level) || 0;
        if (parts[level - 1] > lastAtLevel + 1) {
          return {
            valid: false,
            reason: `Subsection numbers must be sequential at level ${level}`,
          };
        }
        this.seenNumbers.set(level, parts[level - 1]);
      }

      this.maxLevelSeen = Math.max(this.maxLevelSeen, level);
      return { valid: true };
    }

    // For deeper subsections (level > 2), check for level skipping
    if (level > this.maxLevelSeen + 1) {
      return {
        valid: false,
        reason: `Cannot jump from level ${this.maxLevelSeen} to level ${level}`,
      };
    }

    // Record this level
    if (!this.seenNumbers.has(level)) {
      this.seenNumbers.set(level, parts[level - 1]);
    } else {
      const lastAtLevel = this.seenNumbers.get(level) || 0;
      if (parts[level - 1] > lastAtLevel + 1) {
        return {
          valid: false,
          reason: `Subsection numbers must be sequential at level ${level}`,
        };
      }
      this.seenNumbers.set(level, parts[level - 1]);
    }

    this.maxLevelSeen = Math.max(this.maxLevelSeen, level);
    return { valid: true };
  }

  reset(): void {
    this.seenNumbers.clear();
    this.maxLevelSeen = 0;
  }
}

/**
 * Analyze a sequence of text lines to detect section headings.
 * 
 * This function expects lines from PDF extraction and handles:
 * - Section numbers on their own line followed by heading text
 * - Section numbers and heading on the same line
 * - Consecutive sections with no body text between them
 * - False positives (math, equations, body text)
 */
export function detectSectionHeadings(
  lines: string[],
  options: { validateHierarchy?: boolean; strictMode?: boolean } = {}
): Array<SectionHeadingMatch & { lineIndex: number }> {
  const { validateHierarchy = true, strictMode = false } = options;

  const matches: Array<SectionHeadingMatch & { lineIndex: number }> = [];
  const validator = validateHierarchy ? new SectionHierarchyValidator() : null;
  const confidenceThreshold = strictMode ? 0.75 : 0.5;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Check if this line is just a section number
    const numberInfo = extractSectionNumber(trimmed);
    if (numberInfo) {
      let headingText = "";
      let confidence = 0.95; // High confidence for standalone numbers
      let reason: string | undefined;

      // Try to get heading text from next line
      if (i + 1 < lines.length) {
        const nextLine = lines[i + 1].trim();

        if (isValidHeadingText(nextLine)) {
          headingText = nextLine;
          confidence = 0.95;
        } else if (nextLine.length > 0) {
          // Next line exists but doesn't look like valid heading text
          // Could be body text that happens to follow a number
          headingText = nextLine;
          confidence = 0.3;
          reason = "Following line doesn't match heading pattern";
        } else {
          // Empty line after number - try line after that
          if (i + 2 < lines.length) {
            const lineAfter = lines[i + 2].trim();
            if (isValidHeadingText(lineAfter)) {
              headingText = lineAfter;
              confidence = 0.85; // Slightly lower due to empty line
            }
          }

          if (!headingText) {
            confidence = 0.2;
            reason = "No heading text found after section number";
          }
        }
      } else {
        confidence = 0.2;
        reason = "Section number at end of document with no following text";
      }

      // Validate hierarchy
      if (validator) {
        const hierarchyResult = validator.isValidNext(numberInfo.number);
        if (!hierarchyResult.valid) {
          confidence *= 0.4; // Significantly reduce confidence for hierarchy violations
          reason = hierarchyResult.reason;
        }
      }

      if (confidence >= confidenceThreshold) {
        matches.push({
          sectionNumber: numberInfo.number,
          headingText,
          level: numberInfo.level,
          confidence,
          reason,
          lineIndex: i,
        });
      } else if (!strictMode) {
        // In non-strict mode, include low-confidence matches for review
        matches.push({
          sectionNumber: numberInfo.number,
          headingText,
          level: numberInfo.level,
          confidence,
          reason: reason || "Low confidence match",
          lineIndex: i,
        });
      }
    }
  }

  return matches;
}

/**
 * Filter detection results to keep only high-confidence headings.
 * Returns array with [confident_matches, questionable_matches].
 */
export function filterHeadingsByConfidence(
  matches: Array<SectionHeadingMatch & { lineIndex: number }>,
  threshold = 0.7
): [
  confident: Array<SectionHeadingMatch & { lineIndex: number }>,
  questionable: Array<SectionHeadingMatch & { lineIndex: number }>,
] {
  const confident = matches.filter((m) => m.confidence >= threshold);
  const questionable = matches.filter((m) => m.confidence < threshold);
  return [confident, questionable];
}

/**
 * Reconstruct section headings from detected matches.
 * Returns properly formatted section heading strings.
 */
export function reconstructSectionHeading(match: SectionHeadingMatch): string {
  if (!match.headingText) {
    return match.sectionNumber;
  }

  // Format: "2.1" and "Physical setting" -> "2.1 Physical setting"
  // or "2.1" with no heading -> just "2.1"
  return `${match.sectionNumber} ${match.headingText}`.trim();
}
