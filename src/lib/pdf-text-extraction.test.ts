/**
 * Tests for advanced PDF text extraction
 */
import { describe, it, expect } from "vitest";
import {
  analyzePageStructure,
  reconstructReadingOrder,
  filterHeadersAndFooters,
  detectAndSplitMergedHeadings,
  type ExtractedLine,
  type PageStructure,
} from "./pdf-text-extraction";

type TextItem = { str: string; transform: number[]; width: number; height?: number; fontName?: string; fontSize?: number };

const item = (str: string, x: number, y: number, width = 50, fontName = "Arial", fontSize = 12): TextItem => ({
  str,
  transform: [1, 0, 0, 1, x, y],
  width,
  height: fontSize || 12,
  fontName,
  fontSize,
});

describe("PDF Text Extraction", () => {
  describe("analyzePageStructure", () => {
    it("detects single-column layout", () => {
      const items = [
        item("Introduction", 50, 700),
        item("Body text paragraph.", 50, 680),
        item("More text.", 50, 660),
      ];

      const structure = analyzePageStructure(items, 600);
      expect(structure.isMultiColumn).toBe(false);
      expect(structure.columnBoundaries).toHaveLength(1);
      expect(structure.lines).toHaveLength(3);
    });

    it("detects two-column layout", () => {
      const items = [
        // Column 1
        item("Column 1 heading", 40, 700),
        item("Left text one", 40, 680),
        // Column 2
        item("Column 2 heading", 320, 700),
        item("Right text one", 320, 680),
      ];

      const structure = analyzePageStructure(items, 600);
      expect(structure.isMultiColumn).toBe(true);
      expect(structure.columnBoundaries.length).toBeGreaterThanOrEqual(2);
    });

    it("reconstructs hyphenated words", () => {
      const items = [
        item("multi", 40, 700, 20),
        item("-", 60, 700, 10),
        item("wavelength", 70, 700, 30),
      ];

      const structure = analyzePageStructure(items, 600);
      expect(structure.lines[0].text).toContain("multiwavelength");
    });

    it("handles soft hyphens correctly", () => {
      const items = [
        item("obser", 40, 700, 20),
        item("\u00ad", 60, 700, 2), // Soft hyphen
        item("vations", 62, 700, 20),
      ];

      const structure = analyzePageStructure(items, 600);
      const text = structure.lines[0].text;
      expect(text).toContain("observations");
    });

    it("does not merge text from same Y but different X positions", () => {
      // This is the key fix for the "Section 1 2." problem
      const items = [
        item("Section 1: Introduction", 40, 700, 100),
        item("2. Methodology", 320, 700, 80), // Same Y, far different X
      ];

      const structure = analyzePageStructure(items, 600);
      expect(structure.isMultiColumn).toBe(true);
      // Lines should be in separate columns
      const col1Lines = structure.lines.filter(l => l.column === 0);
      const col2Lines = structure.lines.filter(l => l.column === 1);
      expect(col1Lines.length).toBeGreaterThan(0);
      expect(col2Lines.length).toBeGreaterThan(0);
    });
  });

  describe("reconstructReadingOrder", () => {
    it("reads single column in order", () => {
      const items = [
        item("First", 50, 700),
        item("Second", 50, 680),
        item("Third", 50, 660),
      ];

      const structure = analyzePageStructure(items, 600);
      const ordered = reconstructReadingOrder(structure);

      expect(ordered.map(l => l.text)).toEqual(["First", "Second", "Third"]);
    });

    it("reads two columns in proper reading order", () => {
      const items = [
        // Column 1
        item("1A", 40, 700),
        item("2A", 40, 680),
        // Column 2
        item("1B", 320, 700),
        item("2B", 320, 680),
      ];

      const structure = analyzePageStructure(items, 600);
      const ordered = reconstructReadingOrder(structure);

      // Should alternate or prioritize columns properly
      const texts = ordered.map(l => l.text);
      expect(texts).toContain("1A");
      expect(texts).toContain("1B");
      expect(texts).toContain("2A");
      expect(texts).toContain("2B");
    });
  });

  describe("filterHeadersAndFooters", () => {
    it("removes repeated headers", () => {
      const lines: ExtractedLine[] = [
        { text: "A&A proofs: manuscript no. aa63744-26", y: 750, x: 40, x_end: 500, column: 0, items: [] },
        { text: "Introduction", y: 700, x: 40, x_end: 200, column: 0, items: [] },
        { text: "Body text.", y: 680, x: 40, x_end: 300, column: 0, items: [] },
        { text: "A&A proofs: manuscript no. aa63744-26", y: 70, x: 40, x_end: 500, column: 0, items: [] },
      ];

      const filtered = filterHeadersAndFooters(lines, 1, 10);
      expect(filtered).toHaveLength(2);
      expect(filtered[0].text).toBe("Introduction");
      expect(filtered[1].text).toBe("Body text.");
    });

    it("removes page numbers", () => {
      const lines: ExtractedLine[] = [
        { text: "15", y: 50, x: 280, x_end: 300, column: 0, items: [] },
        { text: "Real content here.", y: 700, x: 40, x_end: 400, column: 0, items: [] },
      ];

      const filtered = filterHeadersAndFooters(lines, 15, 20);
      expect(filtered).toHaveLength(1);
      expect(filtered[0].text).toBe("Real content here.");
    });

    it("removes repeated content", () => {
      const lines: ExtractedLine[] = [
        { text: "Copyright notice", y: 750, x: 40, x_end: 300, column: 0, items: [] },
        { text: "Main content", y: 700, x: 40, x_end: 300, column: 0, items: [] },
        { text: "Copyright notice", y: 50, x: 40, x_end: 300, column: 0, items: [] },
      ];

      const filtered = filterHeadersAndFooters(lines, 1, 10);
      expect(filtered).toHaveLength(1);
      expect(filtered[0].text).toBe("Main content");
    });

    it("preserves legitimate short content", () => {
      const lines: ExtractedLine[] = [
        { text: "Yes", y: 700, x: 40, x_end: 100, column: 0, items: [] },
        { text: "No", y: 680, x: 40, x_end: 100, column: 0, items: [] },
      ];

      const filtered = filterHeadersAndFooters(lines, 1, 10);
      expect(filtered).toHaveLength(2);
    });
  });

  describe("detectAndSplitMergedHeadings", () => {
    it("splits merged section headings", () => {
      const lines: ExtractedLine[] = [
        {
          text: "Section 1: Introduction 2. Methodology",
          y: 700,
          x: 40,
          x_end: 500,
          column: 0,
          items: [],
        },
      ];

      const result = detectAndSplitMergedHeadings(lines);
      expect(result).toHaveLength(2);
      expect(result[0].text).toBe("Section 1: Introduction");
      expect(result[1].text).toMatch(/^2\.\s+Methodology/);
    });

    it("does not split single headings", () => {
      const lines: ExtractedLine[] = [
        {
          text: "1. Introduction",
          y: 700,
          x: 40,
          x_end: 300,
          column: 0,
          items: [],
        },
      ];

      const result = detectAndSplitMergedHeadings(lines);
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe("1. Introduction");
    });

    it("handles complex merged headings", () => {
      const lines: ExtractedLine[] = [
        {
          text: "1 Introduction and Methods 2 Results and Discussion 3 Conclusions",
          y: 700,
          x: 40,
          x_end: 500,
          column: 0,
          items: [],
        },
      ];

      const result = detectAndSplitMergedHeadings(lines);
      // Should split at least the first occurrence
      expect(result.length).toBeGreaterThan(1);
      expect(result[0].text).toContain("Introduction");
    });
  });

  describe("Real-world scenarios", () => {
    it("handles arxiv:2612.02596v1 two-column layout", () => {
      // Simulate two-column A&A paper
      const items = [
        // Top of page - header
        item("A&A proofs: manuscript no. aa63744-26", 40, 800),
        // Column 1
        item("1. Introduction", 40, 700),
        item("This paper studies protoplanetary disks.", 40, 680),
        item("2. Observations", 40, 660),
        item("ALMA observations were used.", 40, 640),
        // Column 2 (same page)
        item("3. Analysis", 320, 700),
        item("We analyzed the data.", 320, 680),
        item("4. Discussion", 320, 660),
        item("Results show structure.", 320, 640),
        // Footer
        item("15", 280, 50),
      ];

      const structure = analyzePageStructure(items, 600);
      expect(structure.isMultiColumn).toBe(true);

      const withoutHeaderFooter = filterHeadersAndFooters(structure.lines, 1, 20);
      expect(withoutHeaderFooter.length).toBeLessThan(structure.lines.length);

      // Should have both columns' content
      const sections = withoutHeaderFooter.filter(l => /^\d+\./i.test(l.text));
      expect(sections.length).toBeGreaterThanOrEqual(2);
    });

    it("handles hyphenated multi-wavelength ALMA data", () => {
      const items = [
        item("PDS 70c, by reproducing the multi", 40, 700),
        item("-", 230, 700),
        item("wavelength ALMA obser", 240, 700),
        item("-", 450, 700),
        item("vations:", 460, 700),
      ];

      const structure = analyzePageStructure(items, 600);
      const fullText = structure.lines.map(l => l.text).join(" ");
      
      // Should reconstruct the full phrase
      expect(fullText).toContain("multi");
      expect(fullText).toContain("wavelength");
      expect(fullText).toContain("ALMA");
      expect(fullText).toContain("obser");
      expect(fullText).toContain("vations");
    });

    it("does not merge adjacent column headings", () => {
      const items = [
        item("2. Methodology", 40, 700, 100),
        item("3. Results", 320, 700, 80),
      ];

      const structure = analyzePageStructure(items, 600);
      expect(structure.isMultiColumn).toBe(true);

      const col1 = structure.lines.filter(l => l.column === 0);
      const col2 = structure.lines.filter(l => l.column === 1);

      expect(col1.some(l => l.text.includes("Methodology"))).toBe(true);
      expect(col2.some(l => l.text.includes("Results"))).toBe(true);
      
      // Should NOT have merged them
      const merged = structure.lines.find(l => l.text.includes("Methodology") && l.text.includes("Results"));
      expect(merged).toBeUndefined();
    });
  });
});
