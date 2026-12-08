import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractPdfDocument } from "./pdf-extractor";
import { extractConclusionNarration } from "./narration/conclusion";
import type { Publication } from "./research";

type Item = { str: string; transform: number[]; width: number; fontName?: string };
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
      item("1 Conclusion", 40, 700), item("Appendix A: Details", 330, 700),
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
      [item("1 Conclusions", 40, 700), item("First page conclusion.", 40, 680, 300)],
      [item("Second page conclusion.", 40, 700, 300), item("Data Availability", 40, 680), item("Excluded data.", 40, 660)],
    ];
    const result = await narration();
    expect(result.narration.sections.flatMap((section) => section.segments).map((segment) => segment.originalText))
      .toEqual(["First page conclusion.", "Second page conclusion."]);
  });

  it("uses an unconventional final section at the end of a PDF without back matter", async () => {
    state.pages = [[item("1 Signals Beyond the Horizon", 40, 700), item("The source emits detectable signals.", 40, 680)]];
    const result = await narration();
    expect(result.narration.sections.map(({ title }) => title)).toEqual(["1 Signals Beyond the Horizon"]);
  });

  it("ignores reference entries promoted to headings by PDF extraction", async () => {
    state.pages = [[
      item("1 Discussion", 40, 700), item("The paper mentions the Appendix Figures.", 40, 680),
      item("1.1 Limitations", 40, 660), item("Some measurements were inconclusive.", 40, 640),
      item("1.2 Outlook", 40, 620), item("We will improve the sample.", 40, 600),
      item("References", 40, 580), item("A. An example paper", 40, 560),
      item("Reference text.", 40, 540),
    ]];
    const result = await narration();
    expect(result.narration.sections.map(({ title }) => title)).toEqual(["1 Discussion", "1.1 Limitations", "1.2 Outlook"]);
  });
});

describe("PDF section extraction", () => {
  it("accepts consecutive numbers, recovers joined titles, and keeps rejected candidates as text", async () => {
    const heading = (text: string, y: number) => ({ ...item(text, 40, y), fontName: "heading" });
    state.pages = [[
      heading("Abstract", 770),
      item("Abstract text.", 40, 750),
      heading("250 G, both lower than the values obtained", 730),
      heading("1. Introduction2. Methodology", 710),
      heading("2.2. Premature subsection", 690),
      heading("2.1. First subsection", 670),
      heading("2.1. Duplicate subsection", 650),
      heading("2.2. Second subsection", 630),
      heading("4. Later candidate", 610),
      heading("250 G, both lower than the values obtained", 590),
      heading("3. Results", 570),
      heading("4. Conclusions", 550),
      heading("Appendix A: Molecular hydrogen abundanceAppendix B: Ionisation fraction", 530),
      item("Appendix text.", 40, 510),
    ]];

    const result = await extractPdfDocument(new ArrayBuffer(1), paper);
    expect(result.sections.map(({ title }) => title)).toEqual([
      "Abstract", "1. Introduction", "2. Methodology", "2.1. First subsection",
      "2.2. Second subsection", "3. Results", "4. Conclusions",
      "Appendix A: Molecular hydrogen abundance", "Appendix B: Ionisation fraction",
    ]);
    expect(result.sections[0].paragraphs.map(({ text }) => text)).toContain("250 G, both lower than the values obtained");
    expect(result.sections[4].paragraphs.map(({ text }) => text)).toEqual([
      "4. Later candidate", "250 G, both lower than the values obtained",
    ]);
  });

  it("starts at the abstract and reads the body columns in order", async () => {
    state.pages = [[
      item("Letter to the Editor", 200, 790),
      item("Paper title", 200, 760),
      item("1 University of Example", 40, 740),
      item("ABSTRACT", 265, 700, 70),
      item("The abstract spans the page.", 40, 680, 510),
      { ...item("1. Introduction", 40, 650), fontName: "heading" },
      { ...item("2. Methodology", 315, 650), fontName: "heading" },
      item("Introduction text.", 40, 630, 245),
      item("Methodology text.", 315, 630, 245),
      { ...item("250 G, both lower than the values obtained", 40, 610, 245), fontName: "body" },
      item("2.1. Model assumptions", 315, 610),
      item("Assumptions text.", 315, 590),
    ], [
      item("Appendix D: Profiles", 40, 765),
      item("D.1. Temperature and density", 40, 735),
      item("Profile text.", 40, 715),
    ]];
    const result = await extractPdfDocument(new ArrayBuffer(1), paper);
    expect(result.sections.map(({ title, level }) => [title, level])).toEqual([
      ["Abstract", 1],
      ["1. Introduction", 1],
      ["2. Methodology", 1],
      ["2.1. Model assumptions", 2],
      ["Appendix D: Profiles", 1],
      ["D.1. Temperature and density", 2],
    ]);
    expect(result.sections[0].paragraphs.map(({ text }) => text)).toEqual(["The abstract spans the page."]);
    expect(result.sections[1].paragraphs.map(({ text }) => text)).toEqual([
      "Introduction text.", "250 G, both lower than the values obtained",
    ]);
  });
});
