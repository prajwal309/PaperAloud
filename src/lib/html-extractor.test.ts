// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { extractArxivHtml } from "./html-extractor";
import { extractConclusionNarration } from "./narration/conclusion";
import { prepareNarration } from "./narration/prepare";
import { speechSegments } from "./speech/segments";
import type { Publication } from "./research";

const paper: Publication = {
  id: "html-paper", arxivId: "html-paper", title: "Paper", authors: [], abstract: "",
  submitted: "", topic: "Planet Formation", pdfUrl: "", absUrl: "",
};

describe("structured HTML conclusion boundaries", () => {
  it("associates only the first author's first explicitly marked affiliation", () => {
    const doc = extractArxivHtml(`
      <div class="ltx_authors">
        <span class="ltx_creator ltx_role_author"><span class="ltx_personname">First Author</span>
          <span class="ltx_contact ltx_role_affiliation"><span class="ltx_contact_name">Affiliation: </span>First University</span>
          <span class="ltx_contact ltx_role_affiliation">Second University</span>
        </span>
        <span class="ltx_creator ltx_role_author"><span class="ltx_contact ltx_role_affiliation">Other Institute</span></span>
      </div>`, paper);
    expect(doc.metadata.firstAuthorAffiliation).toBe("First University");
    const noFirst = extractArxivHtml(`
      <div class="ltx_authors"><span class="ltx_creator ltx_role_author">First Author</span>
        <span class="ltx_creator ltx_role_author"><span class="ltx_contact ltx_role_affiliation">Other Institute</span></span></div>`, paper);
    expect(noFirst.metadata.firstAuthorAffiliation).toBeUndefined();
  });

  it("narrates inline and standalone MathML without changing the displayed source text", () => {
    const document = extractArxivHtml(`
      <article><section class="ltx_section"><h2>1 Introduction</h2>
        <div class="ltx_para">The value is <math alttext="x^2"><msup><mi>x</mi><mn>2</mn></msup></math>.</div>
        <div class="ltx_para">The measurement is <math><msup><mi>T</mi><mtext>obs</mtext></msup></math>.</div>
        <div class="ltx_equation"><math><mfrac><mi>a</mi><mi>b</mi></mfrac></math></div>
        <div class="ltx_equation"><math><munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover><mi>x</mi></math></div>
      </section><section class="ltx_section"><h2>2 Conclusion</h2>
        <div class="ltx_para">We measure <math><msub><mi>x</mi><mi>i</mi></msub></math>.</div>
      </section></article>`, paper);
    expect(document.sections[0].paragraphs[0].text).toBe("The value is x2.");
    const full = prepareNarration(document, {
      includeReferences: false, includeAcknowledgments: false, includeFigureCaptions: false, includeTableCaptions: false, includeTableRows: false,
    });
    const spoken = speechSegments(full).map((segment) => segment.text).join(" ");
    expect(spoken).toContain("The value is x squared.");
    expect(spoken).toContain("T superscript obs");
    expect(spoken).toContain("a divided by b");
    expect(spoken).toContain("sum from i equals 1 to n of x");
    const conclusion = speechSegments(extractConclusionNarration(document).narration).map((segment) => segment.text).join(" ");
    expect(conclusion).toContain("x sub i");
    expect(`${spoken} ${conclusion}`).not.toMatch(/[\\${}]/);
  });

  it("excludes multiple appendices and sections nested inside them", () => {
    const document = extractArxivHtml(`
      <article>
        <section class="ltx_section"><h2>5 Summary</h2>
          <div class="ltx_para">See Appendix A for the derivation.</div>
          <section class="ltx_subsection"><h3>5.1 Future work</h3><div class="ltx_para">More work is needed.</div></section>
        </section>
        <section class="ltx_appendix"><h2>Appendix A Extra</h2>
          <section class="ltx_subsection"><h3>Conclusions</h3><div class="ltx_para">Appendix text.</div></section>
        </section>
        <section class="ltx_appendix"><h2>Appendix B More</h2><div class="ltx_para">More appendix text.</div></section>
      </article>`, paper);
    const result = extractConclusionNarration(document);
    expect(result.source).toBe("conclusion");
    expect(result.narration.sections.map(({ title }) => title)).toEqual(["5 Summary", "5.1 Future work"]);
    expect(result.narration.sections.flatMap((section) => section.segments).map((segment) => segment.originalText))
      .toEqual(["See Appendix A for the derivation.", "More work is needed."]);
  });
});
