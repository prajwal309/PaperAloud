import { describe, expect, it } from "vitest";
import type { ScientificDocument } from "../document-schema";
import { estimateFullNarrationSeconds, formatDurationEstimate } from "./duration";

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
  it("estimates full narration from accessible paper text and skips references", () => {
    expect(estimateFullNarrationSeconds(documentFixture())).toBe(102.8);
    expect(formatDurationEstimate(102.8)).toBe("~2 min");
  });
});
