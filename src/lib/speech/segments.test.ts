import { describe, expect, it } from "vitest";
import { speechSegments } from "./segments";
import { spokenSectionHeading } from "../narration/headings";
import type { NarrationDocument } from "../narration/types";

describe("speech segments", () => {
  it("groups complete narration paragraphs for native sentence-aligned streaming", () => {
    const paragraphs = Array.from({ length: 10 }, (_, index) => `Paragraph ${index + 1} describes an exoplanet atmosphere and its measured water content.`);
    const doc: NarrationDocument = {
      documentId: "paper",
      warnings: [],
      sections: [{
        id: "intro", title: "Introduction", kind: "introduction",
        segments: paragraphs.map((text, index) => ({
          id: `p${index + 1}`, sourceId: `source${index + 1}`, sourceIds: [`source${index + 1}`],
          originalText: text, narrationText: text, warnings: [],
        })),
      }],
    };
    const parts = speechSegments(doc, 240);
    expect(parts.length).toBeGreaterThan(1);
    const spokenParagraphs = parts
      .map((part, index) => (index === 0 ? part.text.replace(/^Introduction\. /, "") : part.text))
      .flatMap((text) => text.split("\n\n"));
    expect(spokenParagraphs).toEqual(paragraphs);
    expect(parts.every((part) => part.sectionId === "intro")).toBe(true);
  });

  it("speaks numbered section headings naturally and once per section", () => {
    const doc: NarrationDocument = {
      documentId: "paper",
      warnings: [],
      sections: [{
        id: "methods", title: "2.3 MATERIALS AND METHODS", kind: "methodology",
        segments: [{
          id: "p1", sourceId: "source1", sourceIds: ["source1"],
          originalText: "We measured the samples.", narrationText: "We measured the samples.", warnings: [],
        }],
      }],
    };
    const [segment] = speechSegments(doc);
    expect(segment.sectionTitle).toBe("Section 2 point 3: MATERIALS AND METHODS");
    expect(segment.text).toBe("Section 2 point 3: MATERIALS AND METHODS. We measured the samples.");
  });

  it("cleans LaTeX markup from numbered headings without changing their meaning", () => {
    const doc: NarrationDocument = {
      documentId: "paper",
      warnings: [],
      sections: [{
        id: "retrieval", title: "\\section{3.2. Atmospheric Retrieval}", kind: "other",
        segments: [{
          id: "p1", sourceId: "source1", sourceIds: ["source1"],
          originalText: "We retrieve the atmospheric spectrum.", narrationText: "We retrieve the atmospheric spectrum.", warnings: [],
        }],
      }],
    };
    const [segment] = speechSegments(doc);
    expect(segment.text).toBe("Section 3 point 2: Atmospheric Retrieval. We retrieve the atmospheric spectrum.");
    expect(segment.text).not.toMatch(/[\\$]/);
  });

  it.each(["1 Introduction", "1: Introduction", "1. Introduction", "I. Introduction"])(
    "formats numbered heading %s with a single colon",
    (heading) => expect(spokenSectionHeading(heading, "introduction")).toBe("Section 1: Introduction"),
  );

  it("can omit headings from narration while retaining section metadata", () => {
    const doc: NarrationDocument = {
      documentId: "paper",
      warnings: [],
      sections: [{
        id: "results", title: "Results", kind: "results",
        segments: [{
          id: "p1", sourceId: "source1", sourceIds: ["source1"],
          originalText: "The measured value was 42.", narrationText: "The measured value was 42.", warnings: [],
        }],
      }],
    };
    const [segment] = speechSegments(doc, 2400, { includeSectionHeadings: false });
    expect(segment.text).toBe("The measured value was 42.");
    expect(segment.sectionTitle).toBe("Results");
  });
});
