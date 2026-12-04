/**
 * Regression tests for PDF section heading detection
 * Uses real examples from arXiv papers to validate false positive/negative detection
 */
import { describe, it, expect } from "vitest";
import { isPdfSectionHeading } from "./pdf-extractor";

describe("PDF Section Heading Detection - Regression Tests", () => {
  describe("True positive: Legitimate section headings", () => {
    it("detects numbered section headings", () => {
      expect(isPdfSectionHeading("1 Introduction")).toBe(true);
      expect(isPdfSectionHeading("1. Introduction")).toBe(true);
      expect(isPdfSectionHeading("2 Methodology")).toBe(true);
      expect(isPdfSectionHeading("2. Methodology")).toBe(true);
      expect(isPdfSectionHeading("3 Results")).toBe(true);
      expect(isPdfSectionHeading("4 Discussion")).toBe(true);
      expect(isPdfSectionHeading("5 Conclusions")).toBe(true);
    });

    it("detects subsection headings", () => {
      expect(isPdfSectionHeading("2.1 Physical setting and conventions")).toBe(true);
      expect(isPdfSectionHeading("2.1. Physical setting and conventions")).toBe(true);
      expect(isPdfSectionHeading("2.2 Production of centrifugal acceleration")).toBe(true);
      expect(isPdfSectionHeading("3.1 Turbulence parameter")).toBe(true);
      expect(isPdfSectionHeading("4.1.1 Subsection title")).toBe(true);
    });

    it("detects deeply nested subsections", () => {
      expect(isPdfSectionHeading("2.1.1 Deep subsection")).toBe(true);
      expect(isPdfSectionHeading("3.2.1.1 Very deep")).toBe(true);
    });

    it("detects unnumbered common section headings", () => {
      expect(isPdfSectionHeading("Abstract")).toBe(true);
      expect(isPdfSectionHeading("Introduction")).toBe(true);
      expect(isPdfSectionHeading("Methods")).toBe(true);
      expect(isPdfSectionHeading("Results")).toBe(true);
      expect(isPdfSectionHeading("Discussion")).toBe(true);
      expect(isPdfSectionHeading("Conclusions")).toBe(true);
      expect(isPdfSectionHeading("Conclusion")).toBe(true);
      expect(isPdfSectionHeading("References")).toBe(true);
      expect(isPdfSectionHeading("Acknowledgments")).toBe(true);
      expect(isPdfSectionHeading("Appendix")).toBe(true);
      expect(isPdfSectionHeading("Bibliography")).toBe(true);
    });

    it("detects appendix-style headings", () => {
      expect(isPdfSectionHeading("Appendix A: Additional Analysis")).toBe(true);
      expect(isPdfSectionHeading("A. Additional Analysis")).toBe(true);
    });

    it("detects journal-style complex section titles", () => {
      expect(isPdfSectionHeading("2 Local dynamics and the exact energy budget")).toBe(true);
      expect(isPdfSectionHeading("2.1 Subsection with many words in the title")).toBe(true);
      expect(isPdfSectionHeading("3 Analysis of Keplerian turbulence in accretion disks")).toBe(true);
    });
  });

  describe("False positives: Mathematical expressions and body text (should REJECT)", () => {
    it("rejects mathematical expressions with variables", () => {
      // From arxiv:2612.02520v1 - false positive examples
      expect(isPdfSectionHeading("T 1 / 2")).toBe(false);
      expect(isPdfSectionHeading("T1/2")).toBe(false);
      expect(isPdfSectionHeading("R, the radial component receives energy from the shear–rotation")).toBe(false);
    });

    it("rejects isolated mathematical notation", () => {
      expect(isPdfSectionHeading("R")).toBe(false); // Single variable
      expect(isPdfSectionHeading("k")).toBe(false); // Single variable
      expect(isPdfSectionHeading("ε")).toBe(false); // Single Greek letter
      expect(isPdfSectionHeading("1 + 2")).toBe(false); // Arithmetic
      expect(isPdfSectionHeading("α/β")).toBe(false); // Fraction-like expression
    });

    it("rejects body text with leading numbers", () => {
      expect(isPdfSectionHeading("1 hour duration of observation")).toBe(false);
      expect(isPdfSectionHeading("3 methods were employed")).toBe(false);
      expect(isPdfSectionHeading("2 datasets in total")).toBe(false);
    });

    it("rejects text ending with punctuation", () => {
      expect(isPdfSectionHeading("Introduction.")).toBe(false);
      expect(isPdfSectionHeading("1. Introduction.")).toBe(false);
      expect(isPdfSectionHeading("2 Methods!")).toBe(false);
      expect(isPdfSectionHeading("3 Results?")).toBe(false);
    });

    it("rejects too-short single words", () => {
      expect(isPdfSectionHeading("Intro")).toBe(false); // Too short, 5 chars
      expect(isPdfSectionHeading("A")).toBe(false); // Single letter
      expect(isPdfSectionHeading("By")).toBe(false); // Two letters
      expect(isPdfSectionHeading("The")).toBe(false); // Three letters
    });

    it("rejects paragraphs masquerading as headings", () => {
      expect(isPdfSectionHeading("Table of contents listing all major sections")).toBe(false);
      expect(isPdfSectionHeading("This paragraph describes the methodology used")).toBe(false);
      expect(isPdfSectionHeading("The results show significant differences between groups")).toBe(false);
    });

    it("rejects text with excessive punctuation", () => {
      expect(isPdfSectionHeading("Introduction (revised)")).toBe(false); // Contains parens
      expect(isPdfSectionHeading("Methods & Results")).toBe(false); // Contains ampersand in body context
    });
  });

  describe("Edge cases and boundary conditions", () => {
    it("accepts section headings at length limits", () => {
      // Near the 120 char limit
      const longHeading = "2 " + "A very long section title that spans many words ".repeat(2).trim();
      expect(longHeading.length).toBeLessThan(120);
      expect(isPdfSectionHeading(longHeading)).toBe(true);
    });

    it("rejects section headings exceeding length limit", () => {
      const tooLongHeading = "2 " + "A very long section title ".repeat(10).trim();
      if (tooLongHeading.length >= 120) {
        // Only test if it actually exceeds the limit
        expect(isPdfSectionHeading(tooLongHeading)).toBe(false);
      }
    });

    it("handles section numbers with and without trailing period", () => {
      expect(isPdfSectionHeading("1 Introduction")).toBe(true);
      expect(isPdfSectionHeading("1. Introduction")).toBe(true);
      expect(isPdfSectionHeading("1.1 Subsection")).toBe(true);
      expect(isPdfSectionHeading("1.1. Subsection")).toBe(true);
    });

    it("handles multi-level subsections", () => {
      expect(isPdfSectionHeading("2.1.1 Deep subsection")).toBe(true);
      expect(isPdfSectionHeading("3.2.1.1 Very deep")).toBe(true);
      expect(isPdfSectionHeading("1.1.1.1.1 Extremely deep")).toBe(true);
    });

    it("handles section headings with special characters in title", () => {
      expect(isPdfSectionHeading("2 Accretion Disk Analysis")).toBe(true);
      expect(isPdfSectionHeading("3 T Tauri Stars & Binary Systems")).toBe(true); // Ampersand is OK when it's part of the heading
    });

    it("distinguishes section headings from citations", () => {
      expect(isPdfSectionHeading("Smith et al. 2020")).toBe(false);
      expect(isPdfSectionHeading("[1] First reference")).toBe(false);
      expect(isPdfSectionHeading("see Figure 1 for details")).toBe(false);
    });

    it("distinguishes section headings from equation numbers", () => {
      expect(isPdfSectionHeading("(1)")).toBe(false);
      expect(isPdfSectionHeading("Eq. (2)")).toBe(false);
      expect(isPdfSectionHeading("Equation 3: Description")).toBe(false);
    });

    it("distinguishes section headings from page numbers", () => {
      expect(isPdfSectionHeading("Page 15")).toBe(false);
      expect(isPdfSectionHeading("p. 42")).toBe(false);
    });
  });

  describe("Real-world arxiv examples", () => {
    it("correctly processes arxiv:2612.02520v1 (Keplerian turbulence paper)", () => {
      // Real examples from the paper that should be detected as headings
      const realHeadings = [
        "1 INTRODUCTION",
        "2 LOCAL DYNAMICS AND THE EXACT ENERGY BUDGET",
        "2.1 PHYSICAL SETTING AND CONVENTIONS",
        "2.2 PRODUCTION OF CENTRIFUGAL ACCELERATION",
        "3 ANALYSIS OF VERTICAL STRUCTURE",
        "4 NUMERICAL METHOD",
        "5 RESULTS",
        "6 DISCUSSION",
        "7 CONCLUSIONS",
        "ACKNOWLEDGMENTS",
        "REFERENCES",
      ];

      realHeadings.forEach((heading) => {
        expect(isPdfSectionHeading(heading)).toBe(true);
      });

      // Real false positives that should be rejected
      const falsePositives = [
        "T 1 / 2", // Variable expression
        "R, the radial component receives energy from the shear–rotation interaction",
      ];

      falsePositives.forEach((text) => {
        expect(isPdfSectionHeading(text)).toBe(false);
      });
    });

    it("correctly processes arxiv:2612.02596v1 (A&A format paper)", () => {
      // A&A style headings (numbered with periods)
      const aaHeadings = [
        "1. Introduction",
        "2. Methodology",
        "2.1. Data Analysis",
        "3. Results",
        "4. Discussion",
        "5. Conclusions",
        "Appendix A: Additional Results",
      ];

      aaHeadings.forEach((heading) => {
        expect(isPdfSectionHeading(heading)).toBe(true);
      });
    });

    it("handles all-caps section headings", () => {
      // Some papers use all-caps for section headings
      expect(isPdfSectionHeading("1 INTRODUCTION")).toBe(true);
      expect(isPdfSectionHeading("2 METHODOLOGY")).toBe(true);
      expect(isPdfSectionHeading("3 RESULTS")).toBe(true);
    });

    it("handles title-case section headings", () => {
      expect(isPdfSectionHeading("1 Introduction")).toBe(true);
      expect(isPdfSectionHeading("2 Methodology")).toBe(true);
      expect(isPdfSectionHeading("3 Results")).toBe(true);
      expect(isPdfSectionHeading("4 Discussion")).toBe(true);
    });

    it("handles sentence-case section headings", () => {
      expect(isPdfSectionHeading("1 Introduction")).toBe(true);
      expect(isPdfSectionHeading("2 Analysis of data")).toBe(true);
      expect(isPdfSectionHeading("3 Interpretation of results")).toBe(true);
    });
  });
});
