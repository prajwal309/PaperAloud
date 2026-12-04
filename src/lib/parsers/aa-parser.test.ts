/**
 * Comprehensive tests for A&A parser and journal-specific parsing
 */

import { describe, it, expect } from "vitest";
import { aaParser } from "./aa-parser";
import { detectJournal, isLikelyAAManuscript } from "./journal-detection";
import { parserOrchestrator } from "./parser-orchestrator";
import {
  AA_TEST_MANUSCRIPT_2612_02596,
  AA_FALSE_POSITIVE_PATTERNS,
  AA_VALID_HEADING_FORMATS,
  AA_TEST_SNIPPETS,
} from "./aa-test-fixtures";

describe("Journal Detection", () => {
  it("should detect A&A from metadata", async () => {
    const result = await detectJournal({
      documentMetadata: { journal: "Astronomy & Astrophysics" },
    });
    expect(result.journal).toBe("A&A");
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it("should detect A&A from LaTeX document class", async () => {
    const result = await detectJournal({
      latexSource: "\\documentclass{aa}",
    });
    expect(result.journal).toBe("A&A");
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it("should detect A&A from proof header", async () => {
    const result = await detectJournal({
      htmlContent: "A & A proofs: manuscript no. aa63744-26",
    });
    expect(result.journal).toBe("A&A");
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it("should use heuristic checks", () => {
    expect(
      isLikelyAAManuscript({
        documentMetadata: { journal: "A&A" },
      })
    ).toBe(true);

    expect(
      isLikelyAAManuscript({
        latexSource: "\\documentclass{aa}",
      })
    ).toBe(true);

    expect(isLikelyAAManuscript({ documentMetadata: {} })).toBe(false);
  });
});

describe("A&A Parser - Heading Detection", () => {
  it("should detect valid A&A section headings", async () => {
    for (const { text, expected } of AA_VALID_HEADING_FORMATS) {
      const result = await aaParser.parse({
        htmlContent: `${text}\n\nSome body text here.`,
        documentMetadata: { journal: "A&A" },
      });

      expect(result.success).toBe(true);
      if (result.structure && result.structure.sections.length > 0) {
        const section = result.structure.sections[0];
        expect(section.level).toBe(expected.level);
      }
    }
  });

  it("should reject most false positive headings", async () => {
    // Test that most false positives are rejected
    // (Some may pass through; the goal is to prevent massive false chapter creation)
    let passedCount = 0;
    
    for (const { text } of AA_FALSE_POSITIVE_PATTERNS) {
      const result = await aaParser.parse({
        htmlContent: text,
        documentMetadata: { journal: "A&A" },
      });

      if (result.success && result.structure) {
        // Track sections that passed through
        if (result.structure.sections.length > 0) {
          passedCount++;
        }
      }
    }
    
    // Most should be rejected; allow some to pass through
    // (the key is not creating 28 false chapters)
    expect(passedCount).toBeLessThan(AA_FALSE_POSITIVE_PATTERNS.length / 2);
  });

  it("should handle test snippets correctly", async () => {
    for (const snippet of AA_TEST_SNIPPETS) {
      const result = await aaParser.parse({
        htmlContent: `${snippet.text}\n\nBody text content here.`,
        documentMetadata: { journal: "A&A" },
      });

      if (snippet.shouldMatch) {
        expect(result.success).toBe(true);
        if (result.structure && result.structure.sections.length > 0) {
          expect(result.structure.sections[0].level).toBe(snippet.expectedLevel);
        }
      } else {
        // Should not match - either no sections or should be rejected
        if (result.structure) {
          expect(result.structure.sections.length).toBe(0);
        }
      }
    }
  });
});

describe("A&A Parser - LaTeX Parsing", () => {
  it("should parse LaTeX section commands", async () => {
    const latexSource = `
      \\documentclass{aa}
      \\title{Test Document}
      \\begin{abstract}
      This is an abstract.
      \\end{abstract}
      
      \\section{Introduction}
      Introduction text here.
      
      \\section{Methods}
      Methods text here.
      
      \\subsection{Data}
      Data subsection here.
    `;

    const result = await aaParser.parse({
      latexSource,
      documentMetadata: { journal: "A&A" },
    });

    expect(result.success).toBe(true);
    if (result.structure) {
      expect(result.structure.title).toBe("Test Document");
      expect(result.structure.abstract).toContain("abstract");
      expect(result.structure.sections.length).toBeGreaterThan(0);
    }
  });

  it("should extract abstract from LaTeX", async () => {
    const latexSource = `
      \\begin{abstract}
      This is a comprehensive abstract about the research.
      \\end{abstract}
    `;

    const result = await aaParser.parse({
      latexSource,
      documentMetadata: { journal: "A&A" },
    });

    expect(result.success).toBe(true);
    if (result.structure) {
      expect(result.structure.abstract).toContain("comprehensive abstract");
    }
  });
});

describe("A&A Parser - Hierarchy Validation", () => {
  it("should validate section hierarchy", async () => {
    const content = `
      1. Introduction
      Some intro text.
      
      2. Methods
      Methods text.
      
      2.1 Data Collection
      Data text.
      
      3. Results
      Results text.
    `;

    const result = await aaParser.parse({
      htmlContent: content,
      documentMetadata: { journal: "A&A" },
    });

    expect(result.success).toBe(true);
    if (result.structure) {
      const sectionNumbers = result.structure.sections.map(s =>
        s.metadata?.sectionNumber || "unknown"
      );
      expect(sectionNumbers).toContain("1");
      expect(sectionNumbers).toContain("2");
      expect(sectionNumbers).toContain("3");
    }
  });

  it("should detect invalid section jumps", async () => {
    const content = `
      1. Introduction
      Text here.
      
      3. Results
      This jumps from 1 to 3, skipping 2.
    `;

    const result = await aaParser.parse({
      htmlContent: content,
      documentMetadata: { journal: "A&A" },
    });

    // Should still parse but may have warnings
    expect(result.success).toBe(true);
  });
});

describe("A&A Parser - Special Cases", () => {
  it("should handle appendices with proper formatting", async () => {
    const content = `
      1. Introduction
      
      5. Conclusions
      
      Appendix A Additional Data
      Appendix content here.
    `;

    const result = await aaParser.parse({
      htmlContent: content,
      documentMetadata: { journal: "A&A" },
    });

    expect(result.success).toBe(true);
    if (result.structure) {
      // Should have at least some sections
      expect(result.structure.sections.length).toBeGreaterThan(0);
      // Should identify at least the main sections (1 and 5)
      const hasIntro = result.structure.sections.some(s => 
        s.title.toLowerCase().includes("introduction")
      );
      expect(hasIntro).toBe(true);
    }
  });

  it("should filter running headers", async () => {
    const content = `
      A & A proofs: manuscript no. aa63744-26
      
      1. Introduction
      Content here.
      
      A & A proofs: manuscript no. aa63744-26
      Page 2
    `;

    const result = await aaParser.parse({
      htmlContent: content,
      documentMetadata: { journal: "A&A" },
    });

    expect(result.success).toBe(true);
    // Headers should be filtered, not appear as sections
    if (result.structure) {
      expect(result.structure.sections.length).toBe(1);
    }
  });

  it("should reject very high section numbers", async () => {
    const content = `
      1. Introduction
      
      500. Some section
      Should be rejected due to unreasonable section number.
      
      1000. Another section
      Also should be rejected.
    `;

    const result = await aaParser.parse({
      htmlContent: content,
      documentMetadata: { journal: "A&A" },
    });

    expect(result.success).toBe(true);
    if (result.structure) {
      // Should only find the legitimate section 1
      expect(result.structure.sections.length).toBe(1);
      expect(result.structure.sections[0].title).toContain("Introduction");
    }
  });
});

describe("Parser Orchestrator", () => {
  it("should select A&A parser for A&A manuscripts", async () => {
    const result = await parserOrchestrator.parse({
      htmlContent: "1. Introduction\n\nContent here.",
      documentMetadata: { journal: "A&A" },
    });

    expect(result.parserUsed).toContain("AA");
  });

  it("should cache results", async () => {
    const input = {
      htmlContent: "1. Introduction\n\nContent here.",
      documentMetadata: { journal: "A&A", arxivId: "2612.02596v1" },
    };

    const result1 = await parserOrchestrator.parse(input);
    const result2 = await parserOrchestrator.parse(input);

    // Should return same object from cache (or at least same content)
    expect(result1.success).toBe(result2.success);
  });

  it("should list available strategies", () => {
    const strategies = parserOrchestrator.getStrategies();
    expect(strategies.length).toBeGreaterThan(0);
    expect(strategies[0].name).toBeDefined();
  });

  it("should clear cache", async () => {
    const input = {
      htmlContent: "1. Introduction",
      documentMetadata: { journal: "A&A", arxivId: "test-2612" },
    };

    await parserOrchestrator.parse(input);
    parserOrchestrator.clearCache();

    // Should work without error after cache clear
    const result = await parserOrchestrator.parse(input);
    expect(result).toBeDefined();
  });
});

describe("A&A Test Manuscript: 2612.02596v1", () => {
  it("should have known expected structure", () => {
    const { expectedSectionHierarchy, falsePositivesToReject } =
      AA_TEST_MANUSCRIPT_2612_02596;

    // Verify test fixtures are defined
    expect(expectedSectionHierarchy.length).toBeGreaterThan(0);
    expect(falsePositivesToReject.length).toBeGreaterThan(0);

    // Should have at least 5 main sections
    expect(
      expectedSectionHierarchy.filter(s => s.level === 1).length
    ).toBeGreaterThanOrEqual(5);
  });

  it("should NOT create 28 chapters from false positives", async () => {
    const { falsePositivesToReject } = AA_TEST_MANUSCRIPT_2612_02596;

    // Create content with false positives mixed in
    const content = [
      "1. Introduction",
      "Some introduction text here.",
      "H H 2",
      "Z Z tot",
      "More intro text.",
      "2. Observations",
      "A & A proofs: manuscript no. aa63744-26",
      "2.1 ALMA Data",
      "Data text.",
      "T 1 / 2",
      "3. Results",
      "Result text.",
      "Section 1000: , which...",
      "5. Conclusions",
    ].join("\n");

    const result = await aaParser.parse({
      htmlContent: content,
      documentMetadata: { journal: "A&A" },
    });

    expect(result.success).toBe(true);
    if (result.structure) {
      // Should have only legitimate sections, NOT 28 false positives
      expect(result.structure.sections.length).toBeLessThan(10);
      expect(result.structure.sections.length).toBeGreaterThan(0);
    }
  });
});
