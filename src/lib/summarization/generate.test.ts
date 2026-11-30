import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NarrationDocument } from "../narration/types";
import { cacheSummary, clearSummaryCache, getCachedSummary, summaryCacheKey } from "./cache";
import { generateResearchSummary, summarySourceChunks } from "./generate";

function sourceDocument(): NarrationDocument {
  return {
    documentId: "paper-1",
    warnings: [],
    sections: [
      {
        id: "abstract",
        title: "Abstract",
        kind: "abstract",
        segments: [{
          id: "abstract-1",
          sourceId: "abstract",
          sourceIds: ["abstract"],
          originalText: "We measured 42 ± 3 units.",
          narrationText: "We measured 42 plus or minus 3 units.",
          warnings: [],
        }],
      },
      {
        id: "results",
        title: "Results",
        kind: "results",
        segments: [{
          id: "results-1",
          sourceId: "result",
          sourceIds: ["result"],
          originalText: "Result evidence.",
          narrationText: "Result evidence.",
          warnings: [],
        }],
      },
      {
        id: "figures",
        title: "Figure captions",
        kind: "figure-captions",
        segments: [{
          id: "figure-1",
          sourceId: "figure",
          sourceIds: ["figure"],
          originalText: "Figure caption evidence.",
          narrationText: "Figure caption evidence.",
          warnings: [],
        }],
      },
      {
        id: "tables",
        title: "Table captions",
        kind: "table-captions",
        segments: [{
          id: "table-1",
          sourceId: "table",
          sourceIds: ["table"],
          originalText: "Table caption evidence.",
          narrationText: "Table caption evidence.",
          warnings: [],
        }],
      },
      {
        id: "references",
        title: "References",
        kind: "references",
        segments: [{
          id: "reference-1",
          sourceId: "reference",
          sourceIds: ["reference"],
          originalText: "Reference-only text.",
          narrationText: "Reference-only text.",
          warnings: [],
        }],
      },
    ],
  };
}

describe("research-summary generation", () => {
  beforeEach(() => {
    clearSummaryCache();
  });

  it("uses all prepared sections and captions while excluding bibliography text", () => {
    const chunks = summarySourceChunks(sourceDocument());
    const joined = chunks.join("\n");
    expect(joined).toContain("Result evidence");
    expect(joined).toContain("Figure caption evidence");
    expect(joined).toContain("Table caption evidence");
    expect(joined).not.toContain("Reference-only text");
  });

  it("splits long scientific text without dropping source content", () => {
    const document = sourceDocument();
    document.sections = [document.sections[0]];
    const text = `${"Evidence is preserved. ".repeat(120)}Final measured value.`;
    document.sections[0].segments[0].narrationText = text;
    const chunks = summarySourceChunks(document, 360);
    const copied = chunks
      .filter((chunk) => chunk.startsWith("Section: Abstract"))
      .map((chunk) => chunk.replace(/Section: Abstract\n/g, ""))
      .join(" ");
    expect(chunks.length).toBeGreaterThan(1);
    expect(copied.replace(/\s+/g, " ")).toBe(text.replace(/\s+/g, " ").trim());
    expect(chunks.every((chunk) => chunk.length <= 360)).toBe(true);
  });

  it("creates six labeled narration sections and reports progress for map/reduce/compose", async () => {
    const prompts: string[] = [];
    const progress: { stage: string; completed?: number; total?: number }[] = [];
    const streamedSections: string[] = [];
    let sectionsAvailableBeforeFinalCall = 0;
    const generator = vi.fn(async (prompt: string) => {
      prompts.push(prompt);
      if (prompt.startsWith("Read this excerpt")) return "The paper reports a measured value of 42 units with uncertainty.";
      if (prompt.startsWith("Combine these evidence notes")) return "The method reports 42 units, with uncertainty; the authors interpret the result cautiously.";
      if (prompt.includes("Open with what the paper is fundamentally about")) return "The paper studies the measured process and finds a 42-unit change.";
      if (prompt.includes("Explain the scientific motivation")) return "The work addresses an open scientific question.";
      if (prompt.includes("Describe how the authors investigated")) return "The authors analyze observations with a stated model.";
      if (prompt.includes("Continue the narrative with the most important")) return "The measured value is 42 units, with uncertainty; the authors interpret it cautiously.";
      if (prompt.includes("Explain what is new relative to prior work")) return "The authors note uncertainty in the measurement.";
      if (prompt.includes("Conclude with the broader implications")) sectionsAvailableBeforeFinalCall = streamedSections.length;
      return "The result may inform future studies, within the authors' stated scope.";
    });

    const result = await generateResearchSummary(
      sourceDocument(),
      generator,
      (item) => progress.push(item),
      undefined,
      (section) => streamedSections.push(section.title),
    );

    expect(result.narration.sections.map((section) => section.title)).toEqual([
      "Central idea",
      "Motivation and research question",
      "Methodology",
      "Major findings and interpretation",
      "Novel contribution and limitations",
      "Broader implications",
    ]);
    expect(result.narration.sections.every((section) => section.speakHeading === false)).toBe(true);
    expect(result.wordCount).toBeGreaterThan(0);
    expect(result.narration.warnings[0]?.message).toContain("AI model");
    expect(prompts[0]).toContain("Section: Abstract");
    expect(prompts[0]).not.toContain("Reference-only text");
    expect(progress.some((item) => item.stage === "reading-paper")).toBe(true);
    expect(progress.some((item) => item.stage === "writing-sections" && item.total === 6)).toBe(true);
    expect(streamedSections).toHaveLength(6);
    expect(sectionsAvailableBeforeFinalCall).toBe(5);
  });

  it("refuses to create a summary from an abstract alone", async () => {
    const document = sourceDocument();
    document.sections = [document.sections[0]];
    const generator = vi.fn(async () => "This must not be generated.");
    await expect(generateResearchSummary(document, generator))
      .rejects.toThrow("abstract-only summary cannot be generated");
    expect(generator).not.toHaveBeenCalled();
  });

  it("cancels between model calls rather than returning a partial summary", async () => {
    const controller = new AbortController();
    const generator = vi.fn(async () => {
      controller.abort();
      return "Partial answer";
    });
    await expect(generateResearchSummary(sourceDocument(), generator, undefined, controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(generator).toHaveBeenCalledTimes(1);
  });

  it("bounds and keys summary cache entries by source content", () => {
    const document = sourceDocument();
    const key = summaryCacheKey(document);
    cacheSummary(key, document);
    expect(getCachedSummary(key)).toEqual(document);
    document.sections[0].segments[0].narrationText = "Changed source.";
    expect(summaryCacheKey(document)).not.toBe(key);
  });
});
