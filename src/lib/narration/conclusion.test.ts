import { describe, expect, it } from "vitest";
import type { ScientificDocument } from "../document-schema";
import { isPdfSectionHeading } from "../pdf-extractor";
import { extractConclusionNarration } from "./conclusion";
import { prepareNarration } from "./prepare";

const options = {
  includeReferences: false,
  includeAcknowledgments: false,
  includeFigureCaptions: false,
  includeTableCaptions: false,
  includeTableRows: false,
};

function documentFixture(): ScientificDocument {
  return {
    id: "conclusion-paper",
    adapter: "arxiv-html",
    metadata: {
      identifier: "conclusion-paper",
      title: "A scientific paper",
      authors: [],
      affiliations: [],
      abstract: "The abstract states the measured result.",
    },
    originalSource: "",
    sections: [
      {
        id: "results",
        title: "3. Results",
        level: 1,
        paragraphs: [{ id: "result-text", text: "The measurements establish a clear result." }],
        subsections: [],
      },
      {
        id: "conclusion",
        title: "5. Conclusions",
        level: 1,
        paragraphs: [{ id: "conclusion-text", text: "We conclude that the measured signal is robust." }],
        subsections: [],
      },
      {
        id: "appendix",
        title: "Appendix A",
        level: 1,
        paragraphs: [],
        subsections: [{
          id: "appendix-conclusion",
          title: "Conclusions",
          level: 2,
          paragraphs: [{ id: "appendix-text", text: "This appendix conclusion must not be narrated." }],
          subsections: [],
        }],
      },
      {
        id: "supplement",
        title: "Supplementary Materials",
        level: 1,
        paragraphs: [],
        subsections: [{
          id: "supplement-conclusion",
          title: "Concluding Remarks",
          level: 2,
          paragraphs: [{ id: "supplement-text", text: "Supplementary conclusion must not be narrated." }],
          subsections: [],
        }],
      },
      {
        id: "references",
        title: "References",
        level: 1,
        paragraphs: [{ id: "reference-text", text: "Reference text must not be narrated." }],
        subsections: [],
      },
    ],
    figures: [],
    tables: [],
    references: [],
    citations: [],
    appendices: [{
      id: "appendices-field",
      title: "Appendix",
      level: 1,
      paragraphs: [{ id: "appendix-field-text", text: "Appendix content must not be narrated." }],
      subsections: [],
    }],
    footnotes: [],
    mathExpressions: [],
    warnings: [],
    extractedAt: "",
    quality: "high",
  };
}

describe("conclusion narration extraction", () => {
  it.each([
    "Conclusion",
    "Conclusions",
    "4. Conclusion",
    "4.2. Conclusions",
    "Summary and Conclusions",
    "Discussion and Conclusions",
    "Concluding Remarks",
    "IV. Concluding Remarks",
    "VII Conclusion",
    "5 Summary",
    "What the instrument can tell us",
  ])("recognizes the heading %s", (title) => {
    const document = documentFixture();
    document.sections = [{
      id: "conclusion",
      title,
      level: 1,
      paragraphs: [{ id: "conclusion-text", text: "We conclude that the result is robust." }],
      subsections: [],
    }];
    const result = extractConclusionNarration(document);
    expect(result.source).toBe("conclusion");
    expect(result.narration.sections[0]?.segments[0]?.originalText).toBe("We conclude that the result is robust.");
  });

  it("preserves conclusion wording and excludes appendices, supplements, acknowledgments, and references", () => {
    const document = documentFixture();
    const result = extractConclusionNarration(document);
    const spoken = result.narration.sections.flatMap((section) => section.segments).map((segment) => segment.originalText).join(" ");
    expect(result.source).toBe("conclusion");
    expect(spoken).toBe("We conclude that the measured signal is robust.");
    expect(result.narration.sections[0]?.speakHeading).toBe(true);
  });

  it("reports unavailable instead of using the abstract when no conclusion is available", () => {
    const document = documentFixture();
    document.sections = [{ id: "methods", title: "Methods", level: 1, paragraphs: [], subsections: [] }];
    const result = extractConclusionNarration(document);
    expect(result.source).toBe("unavailable");
    expect(result.narration.sections).toHaveLength(0);
  });

  it("includes nested and flat conclusion subsections but stops at later sections", () => {
    const document = documentFixture();
    document.sections = [
      {
        id: "conclusion", title: "5. Conclusions", level: 1,
        paragraphs: [{ id: "intro", text: "Our findings show a clear signal." }],
        subsections: [{
          id: "future", title: "5.1 Future work", level: 2,
          paragraphs: [{ id: "future-text", text: "Future observations will test this finding." }],
          subsections: [],
        }],
      },
      {
        id: "flat", title: "5.2 Limitations", level: 2,
        paragraphs: [{ id: "flat-text", text: "These findings depend on the sample." }], subsections: [],
      },
      {
        id: "appendix", title: "Appendix A", level: 1, paragraphs: [], subsections: [],
      },
      {
        id: "excluded", title: "Conclusion", level: 2,
        paragraphs: [{ id: "excluded-text", text: "Appendix conclusion." }], subsections: [],
      },
    ];
    const result = extractConclusionNarration(document);
    expect(result.narration.sections.map((section) => section.id)).toEqual(["conclusion", "future", "flat"]);
  });

  it.each([
    "Appendix", "Appendices", "Appendix A", "Appendix B: Details",
    "Acknowledgments", "Acknowledgements", "References", "Bibliography",
    "Supplementary Material", "Data Availability", "Code Availability",
    "Author Contributions", "Funding", "Funding Statements", "Conflict of Interest",
  ])("excludes %s and its children without dropping sibling subsections", (heading) => {
    const document = documentFixture();
    document.sections = [
      { id: "conclusion", title: "6 Conclusion", level: 1, paragraphs: [
        { id: "main", text: "The derivation is discussed in Appendix A." },
      ], subsections: [] },
      { id: "stop", title: heading, level: 2, paragraphs: [{ id: "extra", text: "Must not be narrated." }], subsections: [
        { id: "child", title: "Details", level: 3, paragraphs: [{ id: "child-p", text: "Also excluded." }], subsections: [] },
      ] },
      { id: "later", title: "6.2 Later material", level: 2, paragraphs: [{ id: "later-p", text: "A substantive sibling." }], subsections: [] },
      { id: "end", title: heading, level: 1, paragraphs: [{ id: "end-p", text: "Top-level back matter." }], subsections: [] },
    ];
    const result = extractConclusionNarration(document);
    expect(result.narration.sections.flatMap((section) => section.segments).map((segment) => segment.originalText))
      .toEqual(["The derivation is discussed in Appendix A.", "A substantive sibling."]);
  });

  it("does not use a conclusion inside an appendix", () => {
    const document = documentFixture();
    document.sections = [
      { id: "appendix", title: "Appendix A: Extra material", level: 1, paragraphs: [], subsections: [
        { id: "wrong", title: "Conclusions", level: 2, paragraphs: [{ id: "p", text: "Appendix conclusion." }], subsections: [] },
      ] },
      { id: "appendix-b", title: "Appendix B", level: 1, paragraphs: [{ id: "b", text: "Other appendix." }], subsections: [] },
    ];
    expect(extractConclusionNarration(document).source).toBe("unavailable");
  });

  it("uses the main hierarchy for legacy PDF caches, including a final section with only subsections", () => {
    const document = documentFixture();
    document.adapter = "pdfjs";
    document.conclusionSections = [];
    document.sections[1].title = "5 Discussion";
    document.sections[1].paragraphs = [];
    document.sections[1].subsections = [{
      id: "limitations", title: "5.1 Limitations", level: 2,
      paragraphs: [{ id: "limit", text: "The sample limits the measurement." }], subsections: [],
    }, {
      id: "outlook", title: "5.2 Outlook", level: 2,
      paragraphs: [{ id: "out", text: "A larger sample would improve precision." }], subsections: [],
    }];
    expect(extractConclusionNarration(document).narration.sections.map(({ title }) => title))
      .toEqual(["5 Discussion", "5.1 Limitations", "5.2 Outlook"]);
  });

  it("uses the final substantive section even when an earlier section is titled Conclusion", () => {
    const document = documentFixture();
    document.sections.splice(2, 0, {
      id: "implications", title: "What the next instrument can see", level: 1,
      paragraphs: [{ id: "implications-text", text: "The new instrument will resolve the signal." }], subsections: [],
    }, {
      id: "empty", title: "An empty heading", level: 1, paragraphs: [], subsections: [],
    });
    const result = extractConclusionNarration(document);
    expect(result.narration.sections.map(({ title }) => title)).toEqual(["What the next instrument can see"]);
    expect(result.narration.sections[0].segments[0].originalText).toBe("The new instrument will resolve the signal.");
  });

  it("keeps Abstract and Full Paper narration intact when selecting a closing section", () => {
    const document = documentFixture();
    const abstractText = document.metadata.abstract;
    const fullBefore = prepareNarration(document, options);
    extractConclusionNarration(document);
    const fullAfter = prepareNarration(document, options);
    expect(fullAfter).toEqual(fullBefore);
    expect(fullAfter.sections.flatMap(({ segments }) => segments.map(({ originalText }) => originalText)))
      .toEqual(expect.arrayContaining([abstractText, "The measurements establish a clear result.", "We conclude that the measured signal is robust."]));
  });

  it.each(["Conclusion", "3. Conclusion", "3.2. Concluding Remarks", "Discussion and Conclusions", "Acknowledgments", "References"])(
    "recognizes a PDF section boundary: %s",
    (heading) => expect(isPdfSectionHeading(heading)).toBe(true),
  );

  it("reports unavailable when neither conclusion nor abstract text exists", () => {
    const document = documentFixture();
    document.sections = [];
    document.metadata.abstract = "";
    const result = extractConclusionNarration(document);
    expect(result.source).toBe("unavailable");
    expect(result.narration.sections).toHaveLength(0);
  });
});
