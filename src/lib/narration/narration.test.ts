import { describe, expect, it } from "vitest";
import type { ScientificDocument } from "../document-schema";
import { normalizeScientificText } from "./normalize";
import { classifySection, hasAccessibleFullText, prepareNarration } from "./prepare";
import { speechSegments } from "../speech/segments";
import { chapterInfo, timeline } from "../speech/buffering";

const options = {
  includeReferences: false,
  includeAcknowledgments: false,
  includeFigureCaptions: false,
  includeTableCaptions: false,
  includeTableRows: false,
};

function documentFixture(): ScientificDocument {
  return {
    id: "synthetic-exoplanet-paper",
    adapter: "pdfjs",
    metadata: {
      identifier: "synthetic",
      title: "Synthetic exoplanet study",
      authors: ["Researcher"],
      affiliations: [],
      abstract: "We measured H2O in an exoplanet atmosphere.",
    },
    originalSource: "",
    sections: [
      { id: "intro", title: "1 Introduction", level: 1, paragraphs: [
        { id: "header-1", text: "Synthetic journal header", sourcePage: 1 },
        { id: "p1", text: "The JWST measured 1.2e-5 ± 0.1e-5 AU [1].", sourcePage: 1 },
        { id: "page-1", text: "1", sourcePage: 1 },
      ], subsections: [] },
      { id: "methods", title: "2 Methods", level: 1, paragraphs: [
        { id: "header-2", text: "Synthetic journal header", sourcePage: 2 },
        { id: "p2", text: "The exo-\nplanet has H₂O and CO2.", sourcePage: 2 },
      ], subsections: [{ id: "analysis", title: "2.1 Analysis", level: 2, paragraphs: [
        { id: "p3", text: "The velocity is 2 km/s.", sourcePage: 2 },
      ], subsections: [] }] },
      { id: "results", title: "3 Results", level: 1, paragraphs: [
        { id: "p4", text: "Figure 1: Transit depths.", sourcePage: 3 },
        { id: "table-row", text: "0.21 0.03 1.4 2.0", sourcePage: 3 },
      ], subsections: [] },
      { id: "ack", title: "Acknowledgements", level: 1, paragraphs: [
        { id: "ack-p", text: "We thank our colleagues." },
      ], subsections: [] },
      { id: "ref", title: "References", level: 1, paragraphs: [
        { id: "ref-p", text: "Smith 2020" },
      ], subsections: [] },
    ],
    figures: [{ id: "fig1", caption: "Figure 1: Transit depths." }],
    tables: [{ id: "table1", caption: "Table 1: Parameter estimates.", sourcePage: 3 }],
    references: [{ id: "ref-copy", text: "Smith 2020" }],
    citations: ["[1]"],
    appendices: [],
    footnotes: [],
    mathExpressions: [],
    warnings: [{ code: "ambiguous-reading-order", message: "Reading order needs review." }],
    extractedAt: "",
    quality: "low",
  };
}

describe("scientific text normalization", () => {
  it("preserves coefficients, signed exponents, uncertainty and units", () => {
    const result = normalizeScientificText("1.2e-5 ± 0.1e-5 AU; 2 km/s; 1 K.");
    expect(result.text).toBe("1.2 times ten to the power of minus 5 plus or minus 0.1 times ten to the power of minus 5 astronomical units; 2 kilometers per second; 1 kelvin.");
  });

  it("speaks supported mathematical relationships and Greek symbols", () => {
    const result = normalizeScientificText("α ≤ 2 × 10^(-3); β ≠ 0.");
    expect(result.text).toBe("alpha less than or equal to 2 times ten to the power of minus 3; beta not equal to 0.");
    expect(normalizeScientificText("x² + y³ ≈ 4.").text).toBe("x squared plus y cubed approximately equal to 4.");
  });

  it("converts common LaTeX fractions, scripts, Greek variables, and scientific powers", () => {
    const result = normalizeScientificText("$x_{i}^{2} = \\alpha + 10^{-3}$");
    expect(result.text).toContain("x sub i squared equals alpha plus ten to the power of minus 3");
    expect(result.text).not.toMatch(/[$\\]/);
    expect(normalizeScientificText("\\frac{v^2}{2}").text).toBe("v squared divided by 2");
  });

  it.each([
    ["$\\sum_{i=1}^{n} x_i$", "sum from i equals 1 to n of x sub i"],
    ["$\\sum\\limits_{i=1}^{n} x_i$", "sum from i equals 1 to n of x sub i"],
    ["$\\prod_{i=1}^{n} x_i$", "product from i equals 1 to n of x sub i"],
    ["$\\int_{0}^{1} x^2 dx$", "integral from 0 to 1 of x squared dx"],
    ["$\\lim_{x \\to 0} x$", "limit as x approaches 0 of x"],
    ["$\\frac{\\partial f}{\\partial x}$", "partial derivative of f with respect to x"],
    ["$\\frac{d f}{d x}$", "derivative of f with respect to x"],
    ["$\\frac{density}{dx}$", "density divided by dx"],
    ["$\\frac{a+b}{c}$", "fraction with numerator a plus b and denominator c, end fraction"],
    ["$\\sqrt{x^2}$", "square root of x squared"],
    ["$\\sin(x) + \\log(y)$", "sine (x) plus log (y)"],
    ["$\\vec{v}$", "vector v"],
    ["$T^{\\mathrm{obs}}$", "T superscript obs"],
    ["$1.2e-5 \\mathrm{km}$", "1.2 times ten to the power of minus 5, kilometers"],
    ["$M_{\\odot}$", "M sub sun"],
    ["\\begin{bmatrix}a & b \\\\ c & d\\end{bmatrix}", "matrix, row 1: a, b; row 2: c, d; end matrix"],
  ])("converts structured mathematics %s", (source, expected) => {
    const result = normalizeScientificText(source);
    expect(result.text).toBe(expected);
    expect(result.warnings).toEqual([]);
  });

  it("uses a neutral fallback for unsupported and malformed mathematics", () => {
    for (const expression of ["$x^{\\unknown{z}}$", "x^{\\unknown{z}}", "\\unknown{y}", "$x +", "<math><unknown /></math>"]) {
      const result = normalizeScientificText(`Result: ${expression}`);
      expect(result.text).toBe("Result: the equation");
      expect(result.warnings.some((warning) => warning.code === "unsupported-expression")).toBe(true);
      expect(result.text).not.toMatch(/[\\${}]/);
    }
  });

  it("uses a neutral spoken reference for equations it cannot safely parse", () => {
    const result = normalizeScientificText("\\begin{align}x &= \\mathcal{F}(k)\\\\y &= 2\\end{align}");
    expect(result.text).toBe("the equation");
    expect(result.text).not.toMatch(/[$\\]|begin|end/);
    expect(result.warnings[0]?.code).toBe("unsupported-expression");
  });

  it("recognizes micrometer units without interpreting the prefix as a Greek variable", () => {
    expect(normalizeScientificText("Absorption at 1.4 μm and 2 µm.").text)
      .toBe("Absorption at 1.4 micrometers and 2 micrometers.");
  });

  it("speaks supported TeX and safely handles unsupported equations", () => {
    const result = normalizeScientificText("Flux $\\frac{a}{b}$ and ∫ f(x).");
    expect(result.text).toContain("a divided by b");
    expect(result.text).toContain("integral of f(x)");
    expect(result.warnings.filter((warning) => warning.code === "unsupported-expression")).toHaveLength(0);
    expect(normalizeScientificText("See $[3]  + x$ [3].", ["[3]"]).text).toBe("See [3] plus x.");
  });

  it("speaks common formulas without changing atom counts", () => {
    expect(normalizeScientificText("H2O, CO₂ and Fe2O3.").text).toBe("water, carbon dioxide and iron two oxygen three.");
    expect(normalizeScientificText("H₂O⁺").text).not.toContain("water");
    expect(normalizeScientificText("NaCl and C6H12O6.").text).toBe("sodium chloride and glucose.");
  });

  it("normalizes astronomy and physics units, notation, and figure references", () => {
    const result = normalizeScientificText("See Fig. 2: 3.5 × 10−4 Mpc, 5 keV, and 2.4 GHz.");
    expect(result.text).toBe("See Figure 2: 3.5 times ten to the power of minus 4 megaparsecs, 5 kiloelectronvolts, and 2.4 gigahertz.");
  });

  it("speaks common computer-science subscripts and exponents", () => {
    const result = normalizeScientificText("The runtime is O(n log n), with x_i and 2^10 operations.");
    expect(result.text).toContain("x sub i");
    expect(result.text).toContain("2 to the power of 10");
    expect(result.text).not.toContain("^");
  });

  it("expands astronomy terminology without losing object identifiers", () => {
    expect(normalizeScientificText("JWST measured S/N for HAT-P-11 b.").text)
      .toBe("James Webb Space Telescope measured signal-to-noise ratio for Hat P 11 b.");
  });

  it("repairs only known broken scientific words and flags uncertain ones", () => {
    const result = normalizeScientificText("The exo-\nplanet has a multi-\ncomponent model.");
    expect(result.text).toBe("The exoplanet has a multi- component model.");
    expect(result.warnings).toHaveLength(1);
  });

  it("removes inline reference markers and parenthetical author-year citations", () => {
    expect(normalizeScientificText("Values [1, 2] agree [3] (Smith et al., 2020).").text).toBe("Values agree.");
    expect(normalizeScientificText("Smith et al. measured the signal in 2020.").text)
      .toBe("Smith et al. measured the signal in 2020.");
  });
});

describe("document preparation", () => {
  it("groups nested and flat subsections under top-level chapters without losing headings or content", () => {
    const fixture = documentFixture();
    fixture.metadata.abstract = "An original abstract.";
    fixture.figures = [];
    fixture.tables = [];
    fixture.sections = [
      { id: "methods", title: "3 Methods", level: 1, paragraphs: [], subsections: [
        { id: "sample", title: "3.1 Sample", level: 2, paragraphs: [{ id: "sample-p", text: "Sample details." }], subsections: [
          { id: "nested", title: "3.1.1 Calibration", level: 3, paragraphs: [{ id: "nested-p", text: "Calibration details." }], subsections: [] },
        ] },
      ] },
      { id: "analysis", title: "3.2 Analysis", level: 2, paragraphs: [{ id: "analysis-p", text: "Analysis details." }], subsections: [] },
      { id: "results", title: "Results", level: 1, paragraphs: [{ id: "results-p", text: "Results details." }], subsections: [] },
      { id: "secondary", title: "Comparison", level: 2, paragraphs: [{ id: "secondary-p", text: "Comparison details." }], subsections: [] },
    ];
    const segments = speechSegments(prepareNarration(fixture, options));
    expect(segments.map((segment) => segment.sectionId)).toEqual([
      "synthetic-exoplanet-paper-abstract", "methods", "methods", "methods", "methods", "results", "results",
    ]);
    expect(segments.map((segment) => segment.text)).toEqual([
      "Abstract. An original abstract.",
      "Section 3: Methods.",
      "Section 3 point 1: Sample. Sample details.",
      "Section 3 point 1 point 1: Calibration. Calibration details.",
      "Section 3 point 2: Analysis. Analysis details.",
      "Results. Results details.",
      "Comparison. Comparison details.",
    ]);
    const timing = timeline(segments, new Map());
    const methods = chapterInfo(1, 5, timing, new Set(), new Set(), null);
    expect(methods.duration).toBeCloseTo(timing.lengths.slice(1, 5).reduce((sum, length) => sum + length, 0));
    expect(methods.duration).toBeGreaterThan(timing.lengths[1]);
  });

  it("classifies common section headings and inherits subsection types", () => {
    expect(classifySection("3.1 Results")).toBe("results");
    expect(classifySection("I. INTRODUCTION")).toBe("introduction");
    expect(classifySection("Background")).toBe("background");
    expect(classifySection("3.2. Observations and Data")).toBe("observations-data");
    expect(classifySection("\\section{3.2. Atmospheric Retrieval}")).toBe("other");
    expect(classifySection("Appendix A")).toBe("appendices");
    expect(classifySection("Acknowledgments")).toBe("acknowledgments");
    expect(classifySection("2.2 Materials & Methods")).toBe("methodology");
    expect(classifySection("IV. DISCUSSION")).toBe("discussion");
    expect(classifySection("5 Conclusions")).toBe("conclusions");
    expect(classifySection("Analysis", "methodology")).toBe("methodology");
    expect(classifySection("Conclusions")).toBe("conclusions");
  });

  it("keeps source text, removes repeated page artifacts and respects exclusions", () => {
    const result = prepareNarration(documentFixture(), options);
    expect(result.sections.map((section) => section.kind)).toEqual(["abstract", "introduction", "methodology", "methodology"]);
    const segments = result.sections.flatMap((section) => section.segments);
    expect(segments.some((segment) => segment.originalText.includes("journal header"))).toBe(false);
    expect(segments.some((segment) => segment.sourceId === "page-1")).toBe(false);
    expect(segments.find((segment) => segment.sourceId === "p1")?.originalText).toContain("[1]");
    expect(segments.find((segment) => segment.sourceId === "p1")?.narrationText).not.toContain("[1]");
    expect(result.warnings[0]?.code).toBe("reading-order");
  });

  it("distinguishes accessible full text from an abstract-only extraction", () => {
    const abstractOnly = documentFixture();
    abstractOnly.sections = [];
    const preparedAbstract = prepareNarration(abstractOnly, options);
    expect(preparedAbstract.sections.every((section) => section.kind === "abstract")).toBe(true);
    expect(hasAccessibleFullText(preparedAbstract)).toBe(false);
    expect(hasAccessibleFullText(prepareNarration(documentFixture(), options))).toBe(true);
  });

  it("includes optional content without duplicating references or captions", () => {
    const result = prepareNarration(documentFixture(), {
      includeReferences: true,
      includeAcknowledgments: true,
      includeFigureCaptions: true,
      includeTableCaptions: true,
      includeTableRows: false,
    });
    const segments = result.sections.flatMap((section) => section.segments);
    expect(segments.filter((segment) => segment.originalText === "Smith 2020")).toHaveLength(1);
    expect(segments.filter((segment) => segment.originalText === "Figure 1: Transit depths.")).toHaveLength(1);
    expect(segments.filter((segment) => segment.originalText === "Table 1: Parameter estimates.")).toHaveLength(1);
    expect(result.sections.some((section) => section.kind === "acknowledgments")).toBe(true);
  });

  it("preserves source section titles and narrates acknowledgments when requested", () => {
    const fixture = documentFixture();
    fixture.sections = [{
      id: "background",
      title: "2. Background",
      level: 1,
      paragraphs: [{ id: "background-text", text: "Earlier observations motivate this work." }],
      subsections: [{
        id: "retrieval",
        title: "\\subsection{2.1. Atmospheric Retrieval}",
        level: 2,
        paragraphs: [{ id: "retrieval-text", text: "We analyze the retrieved spectrum." }],
        subsections: [],
      }],
    }, ...fixture.sections.filter((section) => section.id === "ack")];
    const result = prepareNarration(fixture, { ...options, includeAcknowledgments: true });
    expect(result.sections.map((section) => section.title)).toEqual([
      "Abstract",
      "2. Background",
      "\\subsection{2.1. Atmospheric Retrieval}",
      "Acknowledgements",
    ]);
    expect(result.sections.at(-1)?.kind).toBe("acknowledgments");
  });

  it("can retain extracted table values without changing full narration defaults", () => {
    const defaultNarration = prepareNarration(documentFixture(), options);
    const summarySource = prepareNarration(documentFixture(), { ...options, includeTableCaptions: true, includeTableRows: true });
    expect(defaultNarration.sections.flatMap((section) => section.segments).some((segment) => segment.originalText === "0.21 0.03 1.4 2.0")).toBe(false);
    expect(summarySource.sections.flatMap((section) => section.segments).some((segment) => segment.originalText === "0.21 0.03 1.4 2.0")).toBe(true);
  });

  it("splits long source text into source-linked segments without losing characters", () => {
    const fixture = documentFixture();
    const text = `${"A scientific observation. ".repeat(45)}Final observation.`;
    fixture.sections[0].paragraphs = [{ id: "long", text }];
    const segments = prepareNarration(fixture, options).sections.flatMap((section) => section.segments).filter((segment) => segment.sourceId === "long");
    expect(segments.length).toBeGreaterThan(1);
    expect(segments.map((segment) => segment.originalText).join("")).toBe(text);
  });

  it("repairs known PDF line breaks while retaining both source identifiers", () => {
    const fixture = documentFixture();
    fixture.sections[0].paragraphs = [
      { id: "line-a", text: "An exo-", sourcePage: 1 },
      { id: "line-b", text: "planet was found.", sourcePage: 1 },
    ];
    const segments = prepareNarration(fixture, options).sections.flatMap((section) => section.segments);
    const segment = segments.find((item) => item.sourceId === "line-a");
    expect(segment?.originalText).toBe("An exo-\nplanet was found.");
    expect(segment?.narrationText).toBe("An exoplanet was found.");
    expect(segment?.sourceIds).toEqual(["line-a", "line-b"]);
  });

  it("omits table-of-contents sections, affiliations, contact details, and repeated running headers", () => {
    const fixture = documentFixture();
    fixture.sections = [
      { id: "toc", title: "Table of Contents", level: 1, paragraphs: [
        { id: "toc-item", text: "1 Introduction 2 Methods" },
      ], subsections: [] },
      { id: "body", title: "I. Introduction", level: 1, paragraphs: [
        { id: "running-1", text: "Journal of Astrophysics 42", sourcePage: 1 },
        { id: "affiliation", text: "Department of Astronomy, Example University", sourcePage: 1 },
        { id: "contact", text: "author@example.edu", sourcePage: 1 },
        { id: "body-1", text: "A useful paper sentence.", sourcePage: 1 },
        { id: "running-2", text: "Journal of Astrophysics 43", sourcePage: 2 },
        { id: "body-2", text: "A second useful sentence.", sourcePage: 2 },
      ], subsections: [] },
    ];
    const result = prepareNarration(fixture, options);
    const narration = result.sections.flatMap((section) => section.segments).map((segment) => segment.narrationText).join(" ");
    expect(result.sections.some((section) => section.id === "toc")).toBe(false);
    expect(narration).toContain("A useful paper sentence.");
    expect(narration).toContain("A second useful sentence.");
    expect(narration).not.toMatch(/Department|example\.edu|Journal of Astrophysics|1 Introduction 2 Methods/);
  });

  it("retains equations that could not be located and flags their missing context", () => {
    const fixture = documentFixture();
    fixture.mathExpressions = ["$E = mc^2$"];
    const result = prepareNarration(fixture, options);
    expect(result.warnings.some((warning) => warning.code === "unplaced-expression")).toBe(true);
    expect(result.sections.at(-1)?.segments[0].originalText).toBe("$E = mc^2$");
    const segments = speechSegments(result);
    expect(segments.at(-1)?.sectionId).toBe(segments.at(-2)?.sectionId);
  });
});
