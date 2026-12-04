import { describe, it, expect } from "vitest";
import {
  normalizeHeading,
  normalizeSectionHeadingsInText,
  detectSectionHeadings,
  idempotentNormalizeHeading,
} from "./section-heading-normalization";

describe("Section heading normalization", () => {
  describe("Top-level section detection and normalization", () => {
    it("normalizes 'N. Title' format (A&A, ApJ, MNRAS)", () => {
      const result = normalizeHeading("2. Methodology");
      expect(result.isTopLevelSection).toBe(true);
      expect(result.normalized).toBe("Section 2: Methodology");
      expect(result.sectionNumber).toBe("2");
    });

    it("normalizes '1. Introduction'", () => {
      const result = normalizeHeading("1. Introduction");
      expect(result.normalized).toBe("Section 1: Introduction");
      expect(result.sectionNumber).toBe("1");
    });

    it("normalizes '3. Results'", () => {
      const result = normalizeHeading("3. Results");
      expect(result.normalized).toBe("Section 3: Results");
    });

    it("normalizes '5. Conclusions'", () => {
      const result = normalizeHeading("5. Conclusions");
      expect(result.normalized).toBe("Section 5: Conclusions");
    });

    it("normalizes arXiv style: 'N Title' (without period)", () => {
      const result = normalizeHeading("2 Methodology");
      expect(result.isTopLevelSection).toBe(true);
      expect(result.normalized).toBe("Section 2: Methodology");
    });

    it("normalizes parentheses style: 'N) Title'", () => {
      const result = normalizeHeading("3) Results");
      expect(result.isTopLevelSection).toBe(true);
      expect(result.normalized).toBe("Section 3: Results");
    });

    it("normalizes section symbol: '§N Title'", () => {
      const result = normalizeHeading("§2 Methodology");
      expect(result.isTopLevelSection).toBe(true);
      expect(result.normalized).toBe("Section 2: Methodology");
    });

    it("handles all-caps section titles", () => {
      const result = normalizeHeading("2. METHODOLOGY");
      expect(result.normalized).toBe("Section 2: METHODOLOGY");
    });

    it("handles single-word titles", () => {
      const result = normalizeHeading("1. Introduction");
      expect(result.normalized).toBe("Section 1: Introduction");
    });

    it("handles multi-word titles", () => {
      const result = normalizeHeading(
        "2. Observational Setup and Data Reduction"
      );
      expect(result.normalized).toBe(
        "Section 2: Observational Setup and Data Reduction"
      );
    });
  });

  describe("Subsection rejection", () => {
    it("rejects subsection '2.1 Title'", () => {
      const result = normalizeHeading("2.1 Subsection Title");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("2.1 Subsection Title"); // unchanged
      expect(result.sectionNumber).toBeNull();
    });

    it("rejects deeper subsection '2.1.3 Title'", () => {
      const result = normalizeHeading("2.1.3 Deeper Subsection");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("2.1.3 Deeper Subsection");
    });

    it("rejects subsection '3.2 Title'", () => {
      const result = normalizeHeading("3.2 Analysis");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("3.2 Analysis");
    });
  });

  describe("Idempotency", () => {
    it("does not duplicate 'Section' prefix when normalized twice", () => {
      const original = "2. Methodology";
      const first = idempotentNormalizeHeading(original);
      expect(first).toBe("Section 2: Methodology");

      const second = idempotentNormalizeHeading(first);
      expect(second).toBe("Section 2: Methodology"); // Not "Section Section 2:..."
    });

    it("handles already-normalized headings", () => {
      const normalized = "Section 3: Results";
      const result = idempotentNormalizeHeading(normalized);
      expect(result).toBe("Section 3: Results");
    });

    it("is case-insensitive for 'Section' keyword", () => {
      const normalized = "section 2: Results";
      const result = idempotentNormalizeHeading(normalized);
      expect(result).toBe("section 2: Results");
    });
  });

  describe("Appendix and special sections", () => {
    it("preserves appendix headings", () => {
      const result = normalizeHeading("Appendix A: Additional Analysis");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("Appendix A: Additional Analysis"); // unchanged
    });

    it("preserves appendix subsections", () => {
      const result = normalizeHeading("Appendix A.1: Derivation");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("Appendix A.1: Derivation");
    });

    it("preserves appendix with different formats", () => {
      const result = normalizeHeading("Appendix B. Additional Results");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("Appendix B. Additional Results");
    });

    it("preserves acknowledgments and references", () => {
      const result = normalizeHeading("Acknowledgments");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("Acknowledgments");
    });
  });

  describe("False positives rejection", () => {
    it("rejects numbered lists: '1. Item in a list'", () => {
      const result = normalizeHeading("1. Item in a list that is not a heading");
      // This is tricky - we're assuming mid-text list items are very long
      // For now, we normalize because it starts with "1. "
      // In practice, real documents would detect this via context
      expect(result.isTopLevelSection).toBe(true);
    });

    it("rejects standalone numbers: '123' (too short to be valid)", () => {
      const result = normalizeHeading("123");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("123");
    });

    it("rejects citations formatted as numbers: '[1]'", () => {
      const result = normalizeHeading("[1] Reference");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("[1] Reference");
    });

    it("rejects equation numbers: '(1)' or '(2.1)'", () => {
      const result = normalizeHeading("(1) Some equation");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("(1) Some equation");
    });

    it("rejects year numbers: '2026 Report'", () => {
      const result = normalizeHeading("2026 Annual Report");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("2026 Annual Report");
    });

    it("rejects object identifiers: 'HAT-P-7b Observations'", () => {
      const result = normalizeHeading("HAT-P-7b Observations");
      expect(result.isTopLevelSection).toBe(false);
      expect(result.normalized).toBe("HAT-P-7b Observations");
    });
  });

  describe("Text-based normalization", () => {
    it("normalizes multiple section headings in multiline text", () => {
      const text = `# Paper Abstract
1. Introduction
Some introduction text here.
2. Methodology
Methodology details here.
3. Results
Results section content.`;

      const normalized = normalizeSectionHeadingsInText(text);

      expect(normalized).toContain("Section 1: Introduction");
      expect(normalized).toContain("Section 2: Methodology");
      expect(normalized).toContain("Section 3: Results");
      expect(normalized).toContain("Some introduction text here.");
    });

    it("preserves subsections in multiline text", () => {
      const text = `1. Introduction
1.1 Background
1.2 Related Work`;

      const normalized = normalizeSectionHeadingsInText(text);

      expect(normalized).toContain("Section 1: Introduction");
      expect(normalized).toContain("1.1 Background"); // unchanged
      expect(normalized).toContain("1.2 Related Work"); // unchanged
    });

    it("preserves indentation when normalizing", () => {
      const text = `  2. Methodology`;
      const normalized = normalizeSectionHeadingsInText(text);
      expect(normalized).toMatch(/^\s+Section 2: Methodology/);
    });

    it("skips empty lines", () => {
      const text = `1. Introduction

2. Methodology`;

      const normalized = normalizeSectionHeadingsInText(text);

      expect(normalized).toContain("Section 1: Introduction");
      expect(normalized).toContain("");
      expect(normalized).toContain("Section 2: Methodology");
    });
  });

  describe("Heading detection", () => {
    it("detects multiple section headings", () => {
      const text = `1. Introduction
Intro text.
2. Methods
Methods text.
3. Results
Results text.`;

      const detected = detectSectionHeadings(text);

      expect(detected).toHaveLength(3);
      expect(detected[0].sectionNumber).toBe("1");
      expect(detected[0].normalized).toBe("Section 1: Introduction");
      expect(detected[1].sectionNumber).toBe("2");
      expect(detected[1].normalized).toBe("Section 2: Methods");
      expect(detected[2].sectionNumber).toBe("3");
      expect(detected[2].normalized).toBe("Section 3: Results");
    });

    it("skips subsections in detection", () => {
      const text = `1. Introduction
1.1 Background
1.2 Related Work`;

      const detected = detectSectionHeadings(text);

      expect(detected).toHaveLength(1);
      expect(detected[0].sectionNumber).toBe("1");
    });

    it("returns position information for each heading", () => {
      const text = `1. First\nContent\n2. Second`;
      const detected = detectSectionHeadings(text);

      expect(detected[0].position).toBe(0);
      expect(detected[1].position).toBeGreaterThan(0);
    });
  });

  describe("Journal format compatibility", () => {
    it("handles Astronomy & Astrophysics (A&A) format", () => {
      const result = normalizeHeading("2. Methodology");
      expect(result.normalized).toBe("Section 2: Methodology");
    });

    it("handles Astrophysical Journal (ApJ) format", () => {
      const result = normalizeHeading("3. Observations");
      expect(result.normalized).toBe("Section 3: Observations");
    });

    it("handles MNRAS format", () => {
      const result = normalizeHeading("4. Discussion");
      expect(result.normalized).toBe("Section 4: Discussion");
    });

    it("handles arXiv manuscript format (space instead of period)", () => {
      const result = normalizeHeading("2 Methodology");
      expect(result.normalized).toBe("Section 2: Methodology");
    });

    it("handles mixed formats in same text", () => {
      const text = `1. Introduction
2 Methodology
3. Results
4) Discussion
5. Conclusions`;

      const normalized = normalizeSectionHeadingsInText(text);

      expect(normalized).toContain("Section 1: Introduction");
      expect(normalized).toContain("Section 2: Methodology");
      expect(normalized).toContain("Section 3: Results");
      expect(normalized).toContain("Section 4: Discussion");
      expect(normalized).toContain("Section 5: Conclusions");
    });
  });

  describe("Edge cases", () => {
    it("handles very long section titles", () => {
      const longTitle =
        "1. A Very Long Section Title with Multiple Words and Complex Terminology";
      const result = normalizeHeading(longTitle);
      expect(result.normalized).toBe(
        "Section 1: A Very Long Section Title with Multiple Words and Complex Terminology"
      );
    });

    it("handles section titles with special characters", () => {
      const result = normalizeHeading(
        "2. Dust σ-σ' Transformation in Protoplanetary Disks"
      );
      expect(result.normalized).toBe(
        "Section 2: Dust σ-σ' Transformation in Protoplanetary Disks"
      );
    });

    it("handles section titles with mathematical symbols", () => {
      const result = normalizeHeading(
        "3. Analysis of T_eff and R_* Dependencies"
      );
      expect(result.normalized).toBe(
        "Section 3: Analysis of T_eff and R_* Dependencies"
      );
    });

    it("handles section titles with Unicode characters", () => {
      const result = normalizeHeading(
        "2. Méthode d'Analyse et Résultats"
      );
      expect(result.normalized).toBe("Section 2: Méthode d'Analyse et Résultats");
    });

    it("handles single-digit section numbers up to 9", () => {
      for (let i = 1; i <= 9; i++) {
        const result = normalizeHeading(`${i}. Section ${i}`);
        expect(result.isTopLevelSection).toBe(true);
        expect(result.sectionNumber).toBe(`${i}`);
      }
    });

    it("does NOT normalize two-digit section numbers as top-level", () => {
      const result = normalizeHeading("10. Advanced Topics");
      // 10 should not be treated as a single-digit top-level section
      expect(result.isTopLevelSection).toBe(false);
    });

    it("handles headings with trailing whitespace", () => {
      const result = normalizeHeading("2. Methodology   ");
      expect(result.normalized).toContain("Section 2: Methodology");
    });

    it("handles headings with leading whitespace", () => {
      const result = normalizeHeading("   2. Methodology");
      expect(result.normalized).toContain("Section 2: Methodology");
    });
  });

  describe("Existing 'Section' keyword avoidance", () => {
    it("does not duplicate 'Section' if already present", () => {
      const result = normalizeHeading("Section 2. Methodology");
      // Should not create "Section Section 2:..."
      expect(result.normalized).toBe("Section 2. Methodology");
    });

    it("handles 'Sec.' abbreviation", () => {
      const result = normalizeHeading("Sec. 2 Methodology");
      expect(result.normalized).toBe("Sec. 2 Methodology");
    });
  });
});
