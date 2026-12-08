import { describe, expect, it, vi } from "vitest";
import type { Publication } from "../research";
import { extractPdfDocument } from "../pdf-extractor";
import { speechSegments } from "../speech/segments";
import { abstractDocument, estimateAbstractDuration, metadataDocument } from "./abstract";
import { extractConclusionNarration } from "./conclusion";
import { prepareNarration } from "./prepare";

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        getViewport: () => ({ width: 600 }),
        getTextContent: async () => ({
          items: [
            { str: "Abstract: Original uploaded abstract.", transform: [0, 0, 0, 0, 0, 400] },
            { str: "1 Introduction", transform: [0, 0, 0, 0, 0, 300] },
            { str: "This is the body of the paper.", transform: [0, 0, 0, 0, 0, 200] },
          ],
        }),
      }),
    }),
  }),
}));

const paper: Publication = {
  id: "paper",
  arxivId: "paper",
  title: "Test paper",
  authors: ["Author"],
  abstract: "The original abstract reports 5 km.",
  submitted: "2026-11-27T00:00:00Z",
  topic: "Planet Formation",
  absUrl: "https://arxiv.org/abs/paperv2",
  pdfUrl: "https://arxiv.org/pdf/paper",
};

const options = {
  includeReferences: false,
  includeAcknowledgments: false,
  includeFigureCaptions: false,
  includeTableCaptions: false,
  includeTableRows: false,
};

describe("abstract narration", () => {
  it("uses original arXiv metadata, normalizes it, and excludes body and conclusions", () => {
    const document = metadataDocument(paper);
    document.sections = [
      { id: "abstract", title: "Abstract", level: 1, paragraphs: [{ id: "a", text: "An extracted, different abstract." }], subsections: [] },
      { id: "body", title: "Introduction", level: 1, paragraphs: [{ id: "b", text: "Full paper body." }], subsections: [] },
      { id: "conclusion", title: "Looking beyond the data", level: 1, paragraphs: [{ id: "c", text: "Authors' closing observations." }], subsections: [] },
    ];
    const selected = abstractDocument(document)!;
    const preparedAbstract = prepareNarration(selected, options);
    const full = prepareNarration(document, options);
    const conclusion = extractConclusionNarration(document);
    expect(preparedAbstract.sections.flatMap((section) => section.segments).map((segment) => segment.originalText)).toEqual([paper.abstract]);
    expect(speechSegments(preparedAbstract)[0].text).toContain("5 kilometers");
    expect(speechSegments(full).map((segment) => segment.text).join(" ")).toContain("Full paper body.");
    expect(speechSegments(conclusion.narration)[0].text).toContain("Authors' closing observations.");
    expect(speechSegments(conclusion.narration)[0].text).toContain("Looking beyond the data");
    expect(estimateAbstractDuration(selected)).toBeGreaterThan(0);
    expect(document.metadata.version).toBe("v2");
  });

  it("extracts inline PDF abstract headings without including the body", async () => {
    const document = await extractPdfDocument(new ArrayBuffer(1), { ...paper, abstract: "" });
    document.adapter = "manual-pdf";
    const selected = abstractDocument(document)!;
    const prepared = prepareNarration(selected, options);
    expect(prepared.sections.flatMap((section) => section.segments).map((segment) => segment.originalText))
      .toEqual(["Original uploaded abstract."]);
    expect(estimateAbstractDuration(document)).toBeGreaterThan(0);
  });

  it("reports missing abstracts instead of using unrelated text", () => {
    const document = metadataDocument({ ...paper, abstract: "" });
    document.sections = [{ id: "intro", title: "Introduction", level: 1, paragraphs: [{ id: "p", text: "Body text." }], subsections: [] }];
    expect(abstractDocument(document)).toBeNull();
    expect(estimateAbstractDuration(document)).toBeUndefined();
  });
});
