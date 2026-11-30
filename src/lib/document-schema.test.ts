import { describe, expect, it } from "vitest";
import type { ScientificDocument } from "./document-schema";

describe("ScientificDocument schema", () => {
  it("supports stable section and paragraph identifiers", () => {
    const document: ScientificDocument = {
      id: "arxiv-test",
      adapter: "arxiv-html",
      metadata: {
        identifier: "2501.12345",
        title: "Test publication",
        authors: ["One Author"],
        affiliations: [],
        abstract: "Abstract",
      },
      originalSource: "https://arxiv.org/abs/2501.12345",
      sections: [{
        id: "section-1",
        title: "Introduction",
        level: 1,
        paragraphs: [{ id: "paragraph-0-0", text: "Opening paragraph." }],
        subsections: [],
      }],
      figures: [],
      tables: [],
      references: [],
      citations: [],
      appendices: [],
      footnotes: [],
      mathExpressions: [],
      warnings: [],
      extractedAt: "2026-11-29T00:00:00.000Z",
      quality: "high",
    };

    expect(document.sections[0].id).toBe("section-1");
    expect(document.sections[0].paragraphs[0].id).toBe("paragraph-0-0");
  });
});
