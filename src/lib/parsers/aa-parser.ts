/**
 * A&A (Astronomy & Astrophysics) journal-specific parser.
 * Handles two-column layouts, numbered sections, and A&A formatting conventions.
 */

import type { ParserInput, ParserOutput, ParsedSection, DocumentStructure, ParserStrategy } from "./parser-types";
import { isSectionNumber, isValidHeadingText, SectionHierarchyValidator } from "../section-heading-detection";

export class AAParser implements ParserStrategy {
  name = "AA-Specific-Parser";
  priority = 100; // High priority for A&A manuscripts

  async canHandle(input: ParserInput): Promise<boolean> {
    // Can handle if we have metadata indicating A&A
    if (input.documentMetadata?.journal?.match(/A&A|Astronomy.*Astrophysics/i)) {
      return true;
    }

    // Can handle if we have LaTeX source with aa document class
    if (input.latexSource?.includes("\\documentclass{aa}")) {
      return true;
    }

    return false;
  }

  async detect(): Promise<{ journal?: string; confidence: number; evidence: string[] }> {
    return {
      journal: "A&A",
      confidence: 0.95,
      evidence: ["A&A parser detection"],
    };
  }

  async parse(input: ParserInput): Promise<ParserOutput> {
    const startTime = performance.now();

    try {
      let structure: DocumentStructure;

      // Priority: use LaTeX source if available (most structured)
      if (input.latexSource) {
        structure = await this.parseLatexSource(input.latexSource, input.documentMetadata?.title);
      } else if (input.htmlContent) {
        structure = await this.parseHTML(input.htmlContent);
      } else if (input.pdfData) {
        structure = await this.parsePDF(input.pdfData);
      } else {
        throw new Error("No parseable content provided");
      }

      return {
        success: true,
        structure,
        parserUsed: this.name,
        parseTime: performance.now() - startTime,
      };
    } catch (error) {
      return {
        success: false,
        error: `A&A parser failed: ${error instanceof Error ? error.message : String(error)}`,
        parserUsed: this.name,
        parseTime: performance.now() - startTime,
      };
    }
  }

  /**
   * Parse LaTeX source directly for most reliable structure
   */
  private async parseLatexSource(latex: string, titleHint?: string): Promise<DocumentStructure> {
    const sections: ParsedSection[] = [];
    const warnings: DocumentStructure["warnings"] = [];

    // Extract title if not provided
    let title = titleHint || "Document";
    const titleMatch = latex.match(/\\title\s*\{([^}]+)\}/);
    if (titleMatch) {
      title = titleMatch[1].replace(/\\textbf\{|\}|~|\\/g, " ").trim();
    }

    // Extract abstract
    let abstract: string | undefined;
    const abstractMatch = latex.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/);
    if (abstractMatch) {
      abstract = abstractMatch[1]
        .trim()
        .replace(/\s+/g, " ")
        .replace(/\\textbf\{|\}|~|\\/g, " ");
    }

    // Parse sections
    const sectionPattern = /\\(section|subsection|subsubsection)\{([^}]+)\}/g;
    let match;
    const foundSections: Array<{ level: number; title: string }> = [];

    while ((match = sectionPattern.exec(latex)) !== null) {
      const levelMap = { section: 1, subsection: 2, subsubsection: 3 };
      const level = levelMap[match[1] as keyof typeof levelMap] || 1;
      const rawTitle = match[2].trim();
      // Clean up LaTeX commands from title
      const cleanTitle = rawTitle
        .replace(/\\textbf\{([^}]+)\}/g, "$1")
        .replace(/\\emph\{([^}]+)\}/g, "$1")
        .replace(/~|\\|{|}/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      foundSections.push({ level, title: cleanTitle });
    }

    // Build hierarchical section structure
    let currentTopLevel: ParsedSection | null = null;

    for (const { level, title } of foundSections) {
      const sectionId = `section-${sections.length + 1}`;
      const section: ParsedSection = {
        id: sectionId,
        title: this.formatSectionTitle(title, level),
        level,
        content: "",
        startPage: 1,
        subsections: [],
        isAppendix: title.toLowerCase().includes("appendix"),
      };

      if (level === 1) {
        sections.push(section);
        currentTopLevel = section;
      } else if (currentTopLevel) {
        // Add as subsection to current top-level section
        let parent = currentTopLevel;
        for (let i = 1; i < level - 1; i++) {
          if (parent.subsections.length > 0) {
            parent = parent.subsections[parent.subsections.length - 1];
          }
        }
        parent.subsections.push(section);
      }
    }

    return {
      title,
      abstract,
      sections,
      appendices: sections.filter(s => s.isAppendix),
      references: [],
      confidence: foundSections.length > 0 ? "high" : "low",
      parserUsed: this.name,
      warnings,
    };
  }

  /**
   * Parse HTML extracted from PDF or web source
   */
  private async parseHTML(html: string): Promise<DocumentStructure> {
    // Extract text content from HTML
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/g, "")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/g, "")
      .replace(/<[^>]+>/g, " ")
      .split("\n")
      .map(line => line.trim())
      .filter(line => line.length > 0);

    // Use text-based parsing
    return this.parseTextContent(text);
  }

  /**
   * Parse PDF using column-aware extraction
   */
  private async parsePDF(pdfData: ArrayBuffer): Promise<DocumentStructure> {
    // This would integrate with the existing PDF extraction module
    // For now, return a structure that indicates PDF parsing is needed
    throw new Error("PDF parsing via A&A parser requires integration with pdfjs module");
  }

  /**
   * Parse plain text content extracted from PDF or HTML
   */
  private parseTextContent(lines: string[]): DocumentStructure {
    const sections: ParsedSection[] = [];
    const warnings: DocumentStructure["warnings"] = [];

    let currentSection: ParsedSection | null = null;
    let currentSubsection: ParsedSection | null = null;
    let abstractContent: string[] = [];
    let isInAbstract = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Skip common headers/footers
      if (this.isHeaderFooter(line)) {
        continue;
      }

      // Check for abstract
      if (/^abstract\s*[:—]?$/i.test(line)) {
        isInAbstract = true;
        continue;
      }

      if (isInAbstract && /^(1\.|introduction|keywords|introduction\s*:)/i.test(line)) {
        isInAbstract = false;
      }

      if (isInAbstract) {
        abstractContent.push(line);
        continue;
      }

      // Check for section heading
      const headingInfo = this.detectAAHeading(line);
      if (headingInfo) {
        const { number, title, level } = headingInfo;

        const section: ParsedSection = {
          id: `section-${sections.length + 1}`,
          title: `${this.levelToPrefix(level)} ${title}`,
          level,
          content: "",
          startPage: 1,
          subsections: [],
          isAppendix: /appendix/i.test(title),
          metadata: { sectionNumber: number },
        };

        if (level === 1) {
          sections.push(section);
          currentSection = section;
          currentSubsection = null;
        } else if (currentSection) {
          currentSection.subsections.push(section);
          currentSubsection = section;
        }
      } else if (currentSection) {
        // Add content to current section
        if (currentSubsection) {
          currentSubsection.content += line + "\n";
        } else {
          currentSection.content += line + "\n";
        }
      }
    }

    return {
      title: "A&A Manuscript",
      abstract: abstractContent.join(" "),
      sections,
      appendices: sections.filter(s => s.isAppendix),
      references: [],
      confidence: sections.length > 0 ? "high" : "low",
      parserUsed: this.name,
      warnings,
    };
  }

  /**
   * Detect A&A-style section headings: "1. Title", "2 Title", etc.
   */
  private detectAAHeading(line: string): { number: string; title: string; level: number } | null {
    // Handle Appendix format: "Appendix A: Title"
    const appendixMatch = line.match(/^Appendix\s+([A-Z])\s*[:.\s]+\s*(.+)$/);
    if (appendixMatch) {
      return {
        number: appendixMatch[1],
        title: appendixMatch[2].trim(),
        level: 1,
      };
    }

    // Pattern: optional whitespace, number(s), optional period/colon, whitespace, title
    const match = line.match(/^(\d+(?:\.\d+)*)\s*[:.\s]+\s*(.+)$/);

    if (!match) {
      return null;
    }

    const number = match[1];
    const title = match[2].trim();

    // Validate
    if (!isSectionNumber(number)) {
      return null;
    }

    if (!isValidHeadingText(title)) {
      return null;
    }

    // Reject suspiciously high section numbers
    if (parseInt(number.split(".")[0], 10) > 100) {
      return null;
    }

    const level = number.split(".").length;

    return { number, title, level };
  }

  /**
   * Check if line is likely a header or footer
   */
  private isHeaderFooter(line: string): boolean {
    // Page number
    if (/^\d{1,3}$/.test(line)) {
      return true;
    }

    // A&A proof header
    if (/a\s*&\s*a\s+proofs/i.test(line)) {
      return true;
    }

    // Manuscript number
    if (/manuscript\s+no\./i.test(line)) {
      return true;
    }

    // DOI or other metadata
    if (/doi:|©|copyright/i.test(line)) {
      return true;
    }

    return false;
  }

  /**
   * Format section title with appropriate prefix
   */
  private formatSectionTitle(title: string, level: number): string {
    if (level === 1) {
      return title.charAt(0).toUpperCase() + title.slice(1);
    } else if (level === 2) {
      return `Subsection: ${title}`;
    } else {
      return title;
    }
  }

  /**
   * Convert level number to prefix text
   */
  private levelToPrefix(level: number): string {
    switch (level) {
      case 1:
        return "Section";
      case 2:
        return "Subsection";
      case 3:
        return "Subsubsection";
      default:
        return "Section";
    }
  }
}

export const aaParser = new AAParser();
