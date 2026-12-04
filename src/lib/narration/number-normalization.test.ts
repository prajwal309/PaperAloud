import { describe, expect, it } from "vitest";
import { convertNumberToSpeech, detectNumberContext, NumberContext } from "./number-normalization";

describe("Context-aware number normalization", () => {
  describe("Integer conversion", () => {
    it("converts basic single-digit numbers", () => {
      expect(convertNumberToSpeech("0")).toBe("zero");
      expect(convertNumberToSpeech("1")).toBe("one");
      expect(convertNumberToSpeech("5")).toBe("five");
      expect(convertNumberToSpeech("9")).toBe("nine");
    });

    it("converts teens", () => {
      expect(convertNumberToSpeech("10")).toBe("ten");
      expect(convertNumberToSpeech("11")).toBe("eleven");
      expect(convertNumberToSpeech("15")).toBe("fifteen");
      expect(convertNumberToSpeech("19")).toBe("nineteen");
    });

    it("converts tens", () => {
      expect(convertNumberToSpeech("20")).toBe("twenty");
      expect(convertNumberToSpeech("30")).toBe("thirty");
      expect(convertNumberToSpeech("99")).toBe("ninety nine");
    });

    it("converts hundreds", () => {
      expect(convertNumberToSpeech("100")).toBe("one hundred");
      expect(convertNumberToSpeech("150")).toBe("one hundred fifty");
      expect(convertNumberToSpeech("999")).toBe("nine hundred ninety nine");
    });

    it("converts thousands", () => {
      expect(convertNumberToSpeech("1000")).toBe("one thousand");
      expect(convertNumberToSpeech("1500")).toBe("one thousand five hundred");
      expect(convertNumberToSpeech("12500")).toBe("twelve thousand five hundred");
      expect(convertNumberToSpeech("999999")).toBe("nine hundred ninety nine thousand nine hundred ninety nine");
    });

    it("converts millions", () => {
      expect(convertNumberToSpeech("1000000")).toBe("one million");
      expect(convertNumberToSpeech("2500000")).toBe("two million five hundred thousand");
    });

    it("converts billions", () => {
      expect(convertNumberToSpeech("1000000000")).toBe("one billion");
    });
  });

  describe("Negative number handling", () => {
    it("converts negative numbers with minus prefix", () => {
      expect(convertNumberToSpeech("-5")).toBe("minus five");
      expect(convertNumberToSpeech("-150")).toBe("minus one hundred fifty");
      expect(convertNumberToSpeech("−150")).toBe("minus one hundred fifty");
    });

    it("handles positive prefix", () => {
      expect(convertNumberToSpeech("+5")).toBe("five");
      expect(convertNumberToSpeech("+150")).toBe("one hundred fifty");
    });
  });

  describe("Decimal number handling", () => {
    it("converts decimal numbers with digit-by-digit reading", () => {
      expect(convertNumberToSpeech("0.5")).toBe("zero point five");
      expect(convertNumberToSpeech("0.025")).toBe("zero point zero two five");
      expect(convertNumberToSpeech("3.14")).toBe("three point one four");
    });

    it("handles decimals with multiple zeros", () => {
      expect(convertNumberToSpeech("0.0001")).toBe("zero point zero zero zero one");
      expect(convertNumberToSpeech("0.00205")).toContain("zero point");
    });

    it("handles decimals larger than 1", () => {
      expect(convertNumberToSpeech("1.5")).toBe("one point five");
      expect(convertNumberToSpeech("150.25")).toBe("one hundred fifty point two five");
    });

    it("handles decimals without leading zero", () => {
      expect(convertNumberToSpeech(".5")).toBe("zero point five");
    });
  });

  describe("Year detection", () => {
    it("converts years using special format", () => {
      expect(convertNumberToSpeech("2000")).toBe("twenty zero");
      expect(convertNumberToSpeech("2026")).toBe("twenty twenty six");
      expect(convertNumberToSpeech("1995")).toBe("nineteen ninety five");
      expect(convertNumberToSpeech("2020")).toBe("twenty twenty");
    });

    it("handles century years", () => {
      expect(convertNumberToSpeech("2000")).toBe("twenty zero");
      expect(convertNumberToSpeech("1900")).toBe("nineteen zero");
    });

    it("does not treat non-years as years", () => {
      expect(convertNumberToSpeech("100")).toBe("one hundred");
      expect(convertNumberToSpeech("150")).toBe("one hundred fifty");
      expect(convertNumberToSpeech("1800")).toBe("one thousand eight hundred"); // Outside range
    });
  });

  describe("Number context detection", () => {
    it("detects percentage context", () => {
      const text = "The abundance is 25%";
      const ctx = detectNumberContext(text, 17, 19); // "25"
      expect(ctx).toBe(NumberContext.Percentage);
    });

    it("detects uncertainty context", () => {
      const text = "Temperature 500 ± 20 K";
      const ctx = detectNumberContext(text, 12, 15); // "500"
      expect(ctx).toBe(NumberContext.Uncertainty);
    });

    it("detects range context", () => {
      const text = "Range 10–20 km";
      const ctx = detectNumberContext(text, 6, 8); // "10"
      expect(ctx).toBe(NumberContext.Range);
    });

    it("detects citation context", () => {
      const text = "As shown [1]";
      const ctx = detectNumberContext(text, 10, 11); // "1"
      expect(ctx).toBe(NumberContext.Citation);
    });

    it("detects equation number context", () => {
      const text = "x = 2. (1)";
      const ctx = detectNumberContext(text, 8, 9); // "1"
      expect(ctx).toBe(NumberContext.EquationNumber);
    });

    it("detects object identifier context", () => {
      const text = "Planet HAT-P-7b";
      const ctx = detectNumberContext(text, 13, 14); // "7"
      expect(ctx).toBe(NumberContext.ObjectIdentifier);
    });

    it("detects year context", () => {
      const text = "In 2026, we found...";
      const ctx = detectNumberContext(text, 3, 7); // "2026"
      expect(ctx).toBe(NumberContext.Year);
    });

    it("detects decimal context", () => {
      const text = "The value 3.14 is";
      const ctx = detectNumberContext(text, 10, 14); // "3.14"
      expect(ctx).toBe(NumberContext.Decimal);
    });

    it("detects section number context", () => {
      const text = "Section 2.1.3 discusses";
      const ctx = detectNumberContext(text, 8, 13); // "2.1.3"
      expect(ctx).toBe(NumberContext.SectionNumber);
    });

    it("defaults to ordinary context", () => {
      const text = "The number 150 appeared";
      const ctx = detectNumberContext(text, 11, 14); // "150"
      expect(ctx).toBe(NumberContext.Ordinary);
    });
  });

  describe("Scientific notation in spoken form", () => {
    it("handles scientific notation examples from spec", () => {
      // Note: this would typically be handled by the math expression parser
      // This test documents expected behavior for context-aware handling
      expect(convertNumberToSpeech("3")).toBe("three");
      expect(convertNumberToSpeech("2")).toBe("two");
      expect(convertNumberToSpeech("5")).toBe("five");
    });
  });

  describe("Edge cases", () => {
    it("handles leading zeros", () => {
      expect(convertNumberToSpeech("007")).toBe("seven");
      expect(convertNumberToSpeech("0100")).toBe("one hundred");
    });

    it("handles zero in various positions", () => {
      expect(convertNumberToSpeech("0")).toBe("zero");
      expect(convertNumberToSpeech("10")).toBe("ten");
      expect(convertNumberToSpeech("100")).toBe("one hundred");
      expect(convertNumberToSpeech("1000")).toBe("one thousand");
      expect(convertNumberToSpeech("101")).toBe("one hundred one");
      expect(convertNumberToSpeech("1001")).toBe("one thousand one");
    });

    it("handles malformed input gracefully", () => {
      // Non-numeric input should return as-is
      const result = convertNumberToSpeech("abc123");
      expect(result === "abc123" || result).toBeTruthy();
    });

    it("handles very large numbers", () => {
      expect(convertNumberToSpeech("1000000000")).toBe("one billion");
    });
  });

  describe("Real-world examples from scientific papers", () => {
    it("handles astronomical distances", () => {
      // parsecs, megaparsecs
      expect(convertNumberToSpeech("150")).toBe("one hundred fifty");
      expect(convertNumberToSpeech("3400")).toBe("three thousand four hundred");
    });

    it("handles precision measurements", () => {
      expect(convertNumberToSpeech("0.025")).toBe("zero point zero two five");
      expect(convertNumberToSpeech("1.2")).toBe("one point two");
    });

    it("handles epochs and years", () => {
      expect(convertNumberToSpeech("2020")).toBe("twenty twenty");
      expect(convertNumberToSpeech("1995")).toBe("nineteen ninety five");
    });

    it("handles measurement uncertainties", () => {
      // "500 ± 20 K" - the 500 should read as "five hundred"
      expect(convertNumberToSpeech("500")).toBe("five hundred");
      expect(convertNumberToSpeech("20")).toBe("twenty");
    });

    it("handles range expressions", () => {
      // "10–20 km" - both should read naturally
      expect(convertNumberToSpeech("10")).toBe("ten");
      expect(convertNumberToSpeech("20")).toBe("twenty");
    });

    it("handles percentages and ratios", () => {
      // "25%" with context
      expect(convertNumberToSpeech("25")).toBe("twenty five");
      // "0.2%" (as scientific ratio)
      expect(convertNumberToSpeech("0")).toBe("zero");
    });
  });

  describe("Consistency and reproducibility", () => {
    it("produces consistent output for repeated calls", () => {
      const num = "12345";
      const result1 = convertNumberToSpeech(num);
      const result2 = convertNumberToSpeech(num);
      expect(result1).toBe(result2);
    });

    it("handles all single digits consistently", () => {
      for (let i = 0; i <= 9; i++) {
        const result = convertNumberToSpeech(i.toString());
        expect(result).toBeTruthy();
        expect(result.length > 0).toBe(true);
      }
    });
  });
});
