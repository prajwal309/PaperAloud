import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractPdfDocument } from "./pdf-extractor";
import { extractConclusionNarration } from "./narration/conclusion";
import type { Publication } from "./research";

type Item = { str: string; transform: number[]; width: number };
const state = vi.hoisted(() => ({ pages: [] as Item[][] }));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({ promise: Promise.resolve({
    numPages: state.pages.length,
    getPage: async (number: number) => ({
      getViewport: () => ({ width: 600 }),
      getTextContent: async () => ({ items: state.pages[number - 1] }),
    }),
  }) }),
}));

const paper: Publication = {
  id: "pdf-paper", arxivId: "pdf-paper", title: "Paper", authors: [], abstract: "",
  submitted: "", topic: "Planet Formation", pdfUrl: "", absUrl: "",
};
const item = (str: string, x: number, y: number, width = 100): Item => ({ str, transform: [1, 0, 0, 1, x, y], width });
const narration = async () => extractConclusionNarration(await extractPdfDocument(new ArrayBuffer(1), paper));

beforeEach(() => { state.pages = []; });

describe("PDF conclusion boundaries", () => {
  it("reads columns in order without merging a conclusion with two appendices", async () => {
    state.pages = [[
      item("6 Conclusion", 40, 700), item("Appendix A: Details", 330, 700),
      item("We mention Appendix A in this conclusion.", 40, 680, 200), item("Appendix material.", 330, 680),
      item("Appendix B: Other material", 330, 660), item("More appendix material.", 330, 640),
    ]];
    const result = await narration();
    expect(result.source).toBe("conclusion");
    expect(result.narration.sections.flatMap((section) => section.segments).map((segment) => segment.originalText))
      .toEqual(["We mention Appendix A in this conclusion."]);
  });

  it("continues across a page break and stops at availability statements", async () => {
    state.pages = [
      [item("6 Conclusions", 40, 700), item("First page conclusion.", 40, 680, 300)],
      [item("Second page conclusion.", 40, 700, 300), item("Data Availability", 40, 680), item("Excluded data.", 40, 660)],
    ];
    const result = await narration();
    expect(result.narration.sections.flatMap((section) => section.segments).map((segment) => segment.originalText))
      .toEqual(["First page conclusion.", "Second page conclusion."]);
  });

  it("reports unavailable when there is no reliable closing section", async () => {
    state.pages = [[item("6 Conclusion", 40, 700), item("Text of uncertain extent.", 40, 680)]];
    expect((await narration()).source).toBe("unavailable");
  });
});
