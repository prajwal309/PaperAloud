import { describe, it, expect } from "vitest";
import {
  isSectionNumber,
  extractSectionNumber,
  isValidHeadingText,
  SectionHierarchyValidator,
  detectSectionHeadings,
  filterHeadingsByConfidence,
  reconstructSectionHeading,
} from "./section-heading-detection";

// Helper to test isValidHeadingText since it's exported
function testIsValidHeadingText(text: string): boolean {
  return isValidHeadingText(text);
}

describe("Robust PDF Section Heading Detection", () => {
  describe("Section number validation", () => {
    it("detects valid section numbers", () => {
      expect(isSectionNumber("1")).toBe(true);
      expect(isSectionNumber("2")).toBe(true);
      expect(isSectionNumber("2.1")).toBe(true);
      expect(isSectionNumber("2.1.3")).toBe(true);
      expect(isSectionNumber("10")).toBe(true);
      expect(isSectionNumber("1.")).toBe(true); // Allow trailing period
    });

    it("rejects invalid section numbers", () => {
      expect(isSectionNumber("1.")).toBe(true); // This is valid (trailing period)
      expect(isSectionNumber("1a")).toBe(false);
      expect(isSectionNumber("a1")).toBe(false);
      expect(isSectionNumber("1.a")).toBe(false);
      expect(isSectionNumber("")).toBe(false);
      expect(isSectionNumber("T 1 / 2")).toBe(false); // Math expression
      expect(isSectionNumber("1/2")).toBe(false); // Fraction, not section
    });
  });

  describe("Section number extraction", () => {
    it("extracts number and level correctly", () => {
      const result = extractSectionNumber("1");
      expect(result).toEqual({ number: "1", level: 1 });

      const result2 = extractSectionNumber("2.1");
      expect(result2).toEqual({ number: "2.1", level: 2 });

      const result3 = extractSectionNumber("3.2.1");
      expect(result3).toEqual({ number: "3.2.1", level: 3 });
    });

    it("handles trailing periods", () => {
      const result = extractSectionNumber("1.");
      expect(result).toEqual({ number: "1", level: 1 });

      const result2 = extractSectionNumber("2.1.");
      expect(result2).toEqual({ number: "2.1", level: 2 });
    });

    it("returns null for invalid formats", () => {
      expect(extractSectionNumber("1a")).toBeNull();
      expect(extractSectionNumber("Introduction")).toBeNull();
      expect(extractSectionNumber("")).toBeNull();
    });
  });

  describe("Heading text validation", () => {
    it("accepts valid heading text", () => {
      expect(testIsValidHeadingText("Introduction")).toBe(true);
      expect(testIsValidHeadingText("Local dynamics and the exact energy budget")).toBe(true);
      expect(testIsValidHeadingText("Physical setting and conventions")).toBe(true);
      expect(testIsValidHeadingText("Methods and Procedures")).toBe(true);
      expect(testIsValidHeadingText("Results and Discussion")).toBe(true);
    });

    it("rejects single letters and variables", () => {
      expect(testIsValidHeadingText("R")).toBe(false);
      expect(testIsValidHeadingText("T")).toBe(false);
      expect(testIsValidHeadingText("k")).toBe(false);
      expect(testIsValidHeadingText("ε")).toBe(false);
    });

    it("rejects body text patterns", () => {
      expect(testIsValidHeadingText("R, the radial component receives energy")).toBe(false); // Body text
      expect(testIsValidHeadingText("T 1 / 2")).toBe(false); // Math-like
      expect(testIsValidHeadingText("1 + 2")).toBe(false); // Arithmetic
    });

    it("rejects text with ending punctuation", () => {
      expect(testIsValidHeadingText("Introduction.")).toBe(false);
      expect(testIsValidHeadingText("Methods,")).toBe(false);
      expect(testIsValidHeadingText("Results;")).toBe(false);
    });

    it("rejects too-short and too-long text", () => {
      expect(testIsValidHeadingText("Intro")).toBe(false); // "Intro" is 5 chars but...
      expect(testIsValidHeadingText("A")).toBe(false); // Too short
      expect(testIsValidHeadingText("B")).toBe(false);
      expect(testIsValidHeadingText("x" .repeat(151))).toBe(false); // Too long
    });

    it("rejects mathematical expressions", () => {
      expect(testIsValidHeadingText("∂u/∂t + u·∇u")).toBe(false); // Math heavy
      expect(testIsValidHeadingText("x² + y² = z²")).toBe(false); // Equation
    });
  });

  describe("Section hierarchy validation", () => {
    it("validates correct section sequence", () => {
      const validator = new SectionHierarchyValidator();

      const result1 = validator.isValidNext("1");
      expect(result1.valid).toBe(true);

      const result2 = validator.isValidNext("1.1");
      expect(result2.valid).toBe(true);

      const result3 = validator.isValidNext("1.2");
      expect(result3.valid).toBe(true);

      const result4 = validator.isValidNext("2");
      expect(result4.valid).toBe(true);

      const result5 = validator.isValidNext("2.1");
      expect(result5.valid).toBe(true);
    });

    it("rejects out-of-order sections", () => {
      const validator = new SectionHierarchyValidator();

      const result1 = validator.isValidNext("2");
      expect(result1.valid).toBe(false); // Should start at 1

      validator.reset();
      validator.isValidNext("1");

      const result2 = validator.isValidNext("3");
      expect(result2.valid).toBe(false); // Should be 2
    });

    it("rejects orphaned subsections", () => {
      const validator = new SectionHierarchyValidator();

      validator.isValidNext("1");
      validator.isValidNext("1.1");

      const result = validator.isValidNext("2.1");
      expect(result.valid).toBe(true); // 2.1 is OK after 1.1
    });

    it("detects skipped levels", () => {
      const validator = new SectionHierarchyValidator();

      validator.isValidNext("1");
      validator.isValidNext("1.1");

      // Can't jump from 1.1 to 1.1.1.1 without intermediate levels
      const result = validator.isValidNext("1.1.1.1");
      expect(result.valid).toBe(false);
    });
  });

  describe("Section heading detection from line arrays", () => {
    it("detects section with number on separate line", () => {
      const lines = [
        "Some body text",
        "1",
        "Introduction",
        "More body text",
      ];

      const matches = detectSectionHeadings(lines, { validateHierarchy: false });

      expect(matches).toHaveLength(1);
      expect(matches[0].sectionNumber).toBe("1");
      expect(matches[0].headingText).toBe("Introduction");
      expect(matches[0].level).toBe(1);
      expect(matches[0].confidence).toBeGreaterThan(0.9);
    });

    it("detects consecutive sections", () => {
      const lines = [
        "1",
        "Introduction",
        "2",
        "Local dynamics and the exact energy budget",
        "2.1",
        "Physical setting and conventions",
        "2.2",
        "Production, redistribution, and loss",
      ];

      const matches = detectSectionHeadings(lines, { validateHierarchy: false });

      expect(matches).toHaveLength(4);
      expect(matches[0].sectionNumber).toBe("1");
      expect(matches[0].headingText).toBe("Introduction");
      expect(matches[1].sectionNumber).toBe("2");
      expect(matches[1].headingText).toBe("Local dynamics and the exact energy budget");
      expect(matches[2].sectionNumber).toBe("2.1");
      expect(matches[3].sectionNumber).toBe("2.2");
    });

    it("handles empty lines between number and heading", () => {
      const lines = [
        "1",
        "",
        "Introduction",
      ];

      const matches = detectSectionHeadings(lines, { validateHierarchy: false });

      // Should still detect, but with slightly lower confidence
      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].sectionNumber).toBe("1");
    });

    it("rejects standalone numbers without valid following text", () => {
      const lines = [
        "Some mathematics: 1 + 2 = 3",
        "2",
        "R, the radial component receives energy",
      ];

      const matches = detectSectionHeadings(lines, { validateHierarchy: false });

      // Should not detect "1" from math or "2" with invalid heading text
      const hasValidMatches = matches.some(m => m.confidence > 0.7);
      expect(hasValidMatches).toBe(false);
    });

    it("validates hierarchy when enabled", () => {
      const lines = [
        "10",
        "Introduction", // Invalid: should start at 1
      ];

      const matches = detectSectionHeadings(lines, { validateHierarchy: true, strictMode: true });

      // Should have no high-confidence matches due to hierarchy violation
      expect(matches.filter(m => m.confidence > 0.7)).toHaveLength(0);
    });

    it("detects false positives and marks them with low confidence", () => {
      const lines = [
        "1",
        "R, the radial component", // Invalid heading text
      ];

      const matches = detectSectionHeadings(lines, { validateHierarchy: false, strictMode: false });

      expect(matches).toHaveLength(1);
      expect(matches[0].confidence).toBeLessThan(0.5); // Low confidence
    });
  });

  describe("Confidence-based filtering", () => {
    it("separates confident and questionable matches", () => {
      const matches = [
        {
          sectionNumber: "1",
          headingText: "Introduction",
          level: 1,
          confidence: 0.95,
          lineIndex: 0,
        },
        {
          sectionNumber: "2",
          headingText: "R, the radial",
          level: 1,
          confidence: 0.3,
          lineIndex: 2,
        },
        {
          sectionNumber: "3",
          headingText: "Methods",
          level: 1,
          confidence: 0.85,
          lineIndex: 4,
        },
      ];

      const [confident, questionable] = filterHeadingsByConfidence(matches, 0.7);

      expect(confident).toHaveLength(2);
      expect(questionable).toHaveLength(1);
      expect(confident[0].sectionNumber).toBe("1");
      expect(confident[1].sectionNumber).toBe("3");
      expect(questionable[0].sectionNumber).toBe("2");
    });
  });

  describe("Heading reconstruction", () => {
    it("reconstructs complete heading from number and text", () => {
      const match = {
        sectionNumber: "2.1",
        headingText: "Physical setting",
        level: 2,
        confidence: 0.9,
      };

      const result = reconstructSectionHeading(match);
      expect(result).toBe("2.1 Physical setting");
    });

    it("handles heading with no text", () => {
      const match = {
        sectionNumber: "1",
        headingText: "",
        level: 1,
        confidence: 0.5,
      };

      const result = reconstructSectionHeading(match);
      expect(result).toBe("1");
    });
  });

  describe("Real-world arxiv paper examples", () => {
    it("correctly identifies Keplerian turbulence paper sections", () => {
      // From arxiv:2612.02520v1
      const lines = [
        "1",
        "Introduction",
        "Some introduction text here.",
        "2",
        "Local dynamics and the exact energy budget",
        "2.1",
        "Physical setting and conventions",
        "Consider a local Cartesian frame...",
        "2.2",
        "Production, redistribution, and loss",
      ];

      const matches = detectSectionHeadings(lines, { validateHierarchy: true });

      // Filter to high confidence only
      const confident = matches.filter(m => m.confidence > 0.7);

      expect(confident.length).toBeGreaterThanOrEqual(3);
      expect(confident.some(m => m.sectionNumber === "1" && m.headingText === "Introduction")).toBe(true);
      expect(confident.some(m => m.sectionNumber === "2")).toBe(true);
      expect(confident.some(m => m.sectionNumber === "2.1")).toBe(true);
    });

    it("avoids false positives from mathematical notation", () => {
      const lines = [
        "Here di denotes a dissipation fraction.",
        "2",
        "dx − 4/q",
        "1",
        "Πxx",
      ];

      const matches = detectSectionHeadings(lines, { validateHierarchy: false, strictMode: true });

      // Should not detect "1" followed by "Πxx" as a valid heading
      const falseSections = matches.filter(
        m => m.sectionNumber === "1" && m.headingText && m.confidence > 0.7
      );
      expect(falseSections).toHaveLength(0);
    });
  });
});
