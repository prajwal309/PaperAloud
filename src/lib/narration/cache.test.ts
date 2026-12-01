import { afterEach, describe, expect, it } from "vitest";
import type { ScientificDocument } from "../document-schema";
import {
  cacheNarration,
  clearNarrationCache,
  getCachedNarration,
  narrationCacheKey,
} from "./cache";

const options = {
  includeReferences: false,
  includeAcknowledgments: false,
  includeFigureCaptions: false,
  includeTableCaptions: false,
  includeTableRows: false,
};

function fixture(): ScientificDocument {
  return {
    id: "cache-test",
    adapter: "pdfjs",
    metadata: {
      identifier: "cache-test",
      title: "Test paper",
      authors: [],
      affiliations: [],
      abstract: "",
    },
    originalSource: "",
    sections: [{
      id: "intro",
      title: "Introduction",
      level: 1,
      paragraphs: [{ id: "p1", text: "A stable paragraph." }],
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
    extractedAt: "",
    quality: "high",
  };
}

afterEach(clearNarrationCache);

describe("narration result cache", () => {
  it("reuses processed output for the same document and options", async () => {
    const key = narrationCacheKey(fixture(), options);
    const result = { documentId: "cache-test", sections: [], warnings: [] };
    await cacheNarration(key, result);
    expect(await getCachedNarration(key)).toBe(result);
  });

  it("invalidates cache keys when text or narration options change", () => {
    const first = fixture();
    const originalKey = narrationCacheKey(first, options);
    first.sections[0].paragraphs[0].text = "Changed source text.";
    expect(narrationCacheKey(first, options)).not.toBe(originalKey);
    expect(narrationCacheKey(fixture(), { ...options, includeReferences: true })).not.toBe(originalKey);
    const changedLevel = fixture();
    changedLevel.sections[0].level = 2;
    expect(narrationCacheKey(changedLevel, options)).not.toBe(originalKey);
  });
});
