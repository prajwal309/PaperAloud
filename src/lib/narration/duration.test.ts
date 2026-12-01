import { describe, expect, it } from "vitest";
import type { ScientificDocument } from "../document-schema";
import { prepareNarration } from "./prepare";
import { estimateAvailableDurations, estimateNarrationSeconds, formatDurationEstimate } from "./duration";

function documentFixture(): ScientificDocument {
  return {
    id: "paper",
    adapter: "arxiv-html",
    metadata: {
      identifier: "paper",
      title: "Research paper",
      authors: [],
      affiliations: [],
      abstract: "A concise abstract with six words.",
    },
    originalSource: "",
    sections: [
      { id: "intro", title: "Introduction", level: 1, paragraphs: [{ id: "intro-text", text: Array(250).fill("value").join(" ") }], subsections: [] },
      { id: "refs", title: "References", level: 1, paragraphs: [{ id: "reference-text", text: Array(300).fill("citation").join(" ") }], subsections: [] },
    ],
    figures: [],
    tables: [],
    references: [],
    citations: [],
    appendices: [],
    footnotes: [],
    mathExpressions: [],
    warnings: [],
    extractedAt: "",
    quality: "high",
  };
}

describe("narration duration estimates", () => {
  it("estimates duration from processed narration text and excludes references", () => {
    const prepared = prepareNarration(documentFixture(), {
      includeReferences: false,
      includeAcknowledgments: false,
      includeFigureCaptions: false,
      includeTableCaptions: false,
      includeTableRows: false,
    });

    expect(estimateNarrationSeconds(prepared)).toBeCloseTo(104.28);
    expect(formatDurationEstimate(102.8)).toBe("~2 min");
    expect(formatDurationEstimate(120, false)).toBe("2 min");
  });

  it("estimates both full paper and conclusion from the same retrieved text", () => {
    const document = documentFixture();
    document.sections.splice(1, 0, {
      id: "conclusion", title: "Conclusion", level: 1,
      paragraphs: [{ id: "conclusion-text", text: "The original conclusion reports a result." }], subsections: [],
    });
    document.conclusionSections = document.sections;
    const prepared = prepareNarration(document, {
      includeReferences: false, includeAcknowledgments: false, includeFigureCaptions: false,
      includeTableCaptions: false, includeTableRows: false,
    });
    const estimates = estimateAvailableDurations(document, prepared);
    expect(estimates.full).toBeGreaterThan(estimates.conclusion!);
    expect(estimates.conclusion).toBeGreaterThan(0);
  });
});
