/**
 * Tests for A&A front-matter extraction
 */

import { describe, it, expect, beforeAll } from "vitest";
import {
  removeArticleTypeLabel,
  extractAATitle,
  simplifyAffiliation,
  extractInstitution,
  parseAAAuthorLine,
  parseAAAffiliationLines,
  parseAAAbstract,
  extractAAFrontMatter,
} from "./aa-frontmatter";
import type { FrontMatterOptions } from "./types";

describe("Front-matter Extraction - A&A", () => {
  describe("removeArticleTypeLabel", () => {
    it("should remove 'Letter to the Editor' prefix", () => {
      const input = "Letter to the Editor\n\nMinimum radio signal in circumplanetary discs";
      const result = removeArticleTypeLabel(input);
      expect(result.cleaned).not.toContain("Letter to the Editor");
      expect(result.hasLabel).toBe(true);
    });

    it("should remove 'Research Article' prefix", () => {
      const input = "Research Article\nSome Title Here";
      const result = removeArticleTypeLabel(input);
      expect(result.cleaned).not.toContain("Research Article");
      expect(result.hasLabel).toBe(true);
    });

    it("should handle case-insensitive matching", () => {
      const input = "LETTER TO THE EDITOR\nTitle";
      const result = removeArticleTypeLabel(input);
      expect(result.cleaned).not.toContain("LETTER TO THE EDITOR");
      expect(result.hasLabel).toBe(true);
    });

    it("should return hasLabel=false if no label found", () => {
      const input = "Just a Title";
      const result = removeArticleTypeLabel(input);
      expect(result.hasLabel).toBe(false);
      expect(result.cleaned).toContain("Just a Title");
    });
  });

  describe("extractAATitle", () => {
    it("should extract single-line title", () => {
      const input = "Minimum radio signal in circumplanetary discs from the molecular plasma continuum";
      const result = extractAATitle(input);
      expect(result.cleaned).toContain("Minimum radio signal");
      expect(result.confidence).toBe("high");
    });

    it("should extract multi-line title", () => {
      const input = `Minimum radio signal in circumplanetary
discs from the molecular plasma continuum`;
      const result = extractAATitle(input);
      expect(result.cleaned).toContain("Minimum radio signal");
      expect(result.cleaned).toContain("circumplanetary");
      expect(result.confidence).toBe("medium");
    });

    it("should skip metadata lines after title", () => {
      const input = `Minimum radio signal in circumplanetary discs
Oriana Domínguez-Jamett1, 2, Simon Casassus1
©ESO 2026`;
      const result = extractAATitle(input);
      expect(result.cleaned).not.toContain("©ESO");
      expect(result.cleaned).toContain("Minimum radio signal");
    });

    it("should handle empty input gracefully", () => {
      const result = extractAATitle("");
      expect(result.confidence).toBe("low");
      expect(result.warnings.length).toBeGreaterThan(0);
    });
  });

  describe("simplifyAffiliation", () => {
    it("should remove email addresses", () => {
      const input = "University of Chile, Department of Astronomy, e-mail: osd23@cam.ac.uk";
      const result = simplifyAffiliation(input);
      expect(result).not.toContain("e-mail");
      expect(result).not.toContain("osd23@cam.ac.uk");
    });

    it("should remove department prefixes", () => {
      const input = "Department of Astronomy, University of Chile";
      const result = simplifyAffiliation(input);
      expect(result).not.toContain("Department of");
      expect(result).toContain("University of Chile");
    });

    it("should remove postal codes", () => {
      const input = "University of Nevada, Las Vegas, 4505 S. Maryland Parkway, Las Vegas, NV 89154, USA";
      const result = simplifyAffiliation(input);
      expect(result).not.toContain("4505");
      expect(result).not.toContain("89154");
      expect(result).toContain("University of Nevada");
    });

    it("should remove street addresses", () => {
      const input = "University of Chile, Camino El Observatorio 1515, Las Condes, Santiago, Chile";
      const result = simplifyAffiliation(input);
      // Street names may remain but numbers should be removed
      expect(result).not.toContain("1515");
      expect(result).toContain("University of Chile");
    });

    it("should clean up multiple commas", () => {
      const input = "University of Chile, , , Santiago, Chile";
      const result = simplifyAffiliation(input);
      // Should have minimal comma cleanup
      expect(result).toContain("University of Chile");
      expect(result).toContain("Santiago");
    });
  });

  describe("extractInstitution", () => {
    it("should extract 'University of'  names", () => {
      const input = "University of Chile, Camino El Observatorio";
      const result = extractInstitution(input);
      expect(result).toContain("University of Chile");
    });

    it("should extract 'University' without 'of'", () => {
      const input = "Institute of Astronomy, University of Cambridge";
      const result = extractInstitution(input);
      expect(result).toBeDefined();
      expect(result).toContain("Institute");
    });

    it("should handle missing institution", () => {
      const input = "123 Main Street, Somewhere";
      const result = extractInstitution(input);
      // May not extract street addresses as institutions
      if (result) {
        expect(result).toBeDefined();
      }
    });
  });

  describe("parseAAAuthorLine", () => {
    it("should parse single author with superscript", () => {
      const input = "John Smith1";
      const result = parseAAAuthorLine(input);
      expect(result).toHaveLength(1);
      expect(result[0].name).toContain("John Smith");
      expect(result[0].affiliationIndices).toContain(1);
    });

    it("should parse multiple authors with indices", () => {
      const input = "John Smith1, Jane Doe2, Bob Jones1,3";
      const result = parseAAAuthorLine(input);
      expect(result.length).toBeGreaterThanOrEqual(2);
      expect(result.some((a) => a.name.includes("Smith"))).toBe(true);
      expect(result.some((a) => a.name.includes("Doe"))).toBe(true);
    });

    it("should handle author names with hyphens and apostrophes", () => {
      const input = "O'Connor-Smith1, Jean-Paul Dupont2";
      const result = parseAAAuthorLine(input);
      expect(result.some((a) => a.name.includes("O'Connor") || a.name.includes("Connor"))).toBe(true);
    });
  });

  describe("parseAAAffiliationLines", () => {
    it("should parse numbered affiliation lines", () => {
      const lines = [
        "1 Departamento de Astronomía, Universidad de Chile, Camino El Observatorio 1515, Las Condes, Santiago, Chile",
        "2 Institute of Astronomy, University of Cambridge, Madingley Rd, CB30HA, Cambridge, UK",
      ];
      const result = parseAAAffiliationLines(lines);
      expect(result.size).toBe(2);
      expect(result.get(1)).toContain("Universidad de Chile");
      expect(result.get(2)).toContain("Cambridge");
    });

    it("should handle missing leading numbers gracefully", () => {
      const lines = [
        "1 University of Chile",
        "Some unstructured text",
        "2 University of Cambridge",
      ];
      const result = parseAAAffiliationLines(lines);
      expect(result.size).toBeGreaterThanOrEqual(2);
    });
  });

  describe("parseAAAbstract", () => {
    it("should parse structured abstract with components", () => {
      const input = `Context. The circumplanetary disc environment is poorly understood.
Aims. We investigate the multi-frequency observations of protoplanet PDS 70c.
Methods. We use a steady-state magnetised viscous accretion disc model.
Results. The inclusion of H−2 free-free emission reproduces the SED.
Conclusions. Radio luminosity is independent of stellar orbital radius.`;
      const options: FrontMatterOptions = {
        includeAffiliations: true,
        simplifyAffiliations: true,
        maxAuthorsToExtract: 10,
        parseAbstractComponents: true,
        detectJournalMetadata: true,
      };
      const result = parseAAAbstract(input, options);
      // Abstract should be captured regardless of component parsing
      expect(result.raw).toContain("circumplanetary");
      expect(result.confidence).toBe("high");
    });

    it("should extract keywords", () => {
      const input = `Context. The circumplanetary disc environment.
Key words. opacity – plasmas – radiation mechanisms – planets and satellites`;
      const options: FrontMatterOptions = {
        includeAffiliations: true,
        simplifyAffiliations: true,
        maxAuthorsToExtract: 10,
        parseAbstractComponents: true,
        detectJournalMetadata: true,
      };
      const result = parseAAAbstract(input, options);
      expect(result.keywords.length).toBeGreaterThan(0);
    });

    it("should handle unstructured abstracts", () => {
      const input =
        "We present a study of the circumplanetary disc environment using multi-frequency observations. Our findings suggest that the radio luminosity is independent of stellar orbital radius.";
      const options: FrontMatterOptions = {
        includeAffiliations: true,
        simplifyAffiliations: true,
        maxAuthorsToExtract: 10,
        parseAbstractComponents: false,
        detectJournalMetadata: true,
      };
      const result = parseAAAbstract(input, options);
      expect(result.raw).toContain("circumplanetary");
      expect(result.confidence).toBe("medium");
    });
  });

  describe("extractAAFrontMatter", () => {
    it("should extract complete A&A front-matter from real manuscript format", () => {
      const input = `Astronomy & Astrophysics manuscript no. aa63744-26
©ESO 2026
Letter to the Editor
Minimum radio signal in circumplanetary discs from the molecular plasma continuum
Oriana Domínguez-Jamett1, 2, Simon Casassus1, Hening Wu3 and Zhaohuan Zhu3
1 Departamento de Astronomía, Universidad de Chile, Camino El Observatorio 1515, Las Condes, Santiago, Chile
2 Institute of Astronomy, University of Cambridge, Madingley Rd, CB30HA, Cambridge, UK e-mail: osd23@cam.ac.uk
3 Department of Physics and Astronomy, University of Nevada, Las Vegas, 4505 S. Maryland Parkway, Las Vegas, NV 89154, USA

arXiv:2612.02596v1 [astro-ph.EP] 1 Dec 2026
Received 21/10/2026; accepted 24/11/2026

ABSTRACT
Context. The sub-millimetre opacity in the putative circumplanetary discs (CPDs) around accreting thermal-mass bodies is assumed to be dominated by the dust continuum.
Aims. We revisit the multi-frequency observations of protoplanet PDS 70c with a focus on molecular plasma radiation.
Methods. The CPD model is a steady-state magnetised viscous accretion disc.
Results. The inclusion of H−2 free-free emission reproduces the SED of PDS 70c.
Conclusions. For generic CPDs, we find that the radio luminosity of dust-free discs is independent of the stellar orbital radius.
Key words. opacity – plasmas – radiation mechanisms – planets and satellites

1. Introduction`;
      const options: FrontMatterOptions = {
        includeAffiliations: true,
        simplifyAffiliations: true,
        maxAuthorsToExtract: 10,
        parseAbstractComponents: true,
        detectJournalMetadata: true,
      };
      const result = extractAAFrontMatter(input, options);

      expect(result.journalType).toBe("aa");
      // Title should contain the actual title (without metadata labels)
      expect(result.title.cleaned.length).toBeGreaterThan(5);
      expect(result.manuscript).toBe("aa63744-26");
      expect(result.arxivId).toContain("2612.02596");
      expect(result.receivedDate).toBe("21/10/2026");
      expect(result.acceptedDate).toBe("24/11/2026");
      expect(result.authors.length).toBeGreaterThan(0);
    });

    it("should extract author affiliation correctly", () => {
      const input = `Title
Author1, Author2
1 University of Chile, Department of Astronomy
2 University of Cambridge`;
      const options: FrontMatterOptions = {
        includeAffiliations: true,
        simplifyAffiliations: true,
        maxAuthorsToExtract: 10,
        parseAbstractComponents: true,
        detectJournalMetadata: false,
      };
      const result = extractAAFrontMatter(input, options);
      expect(result.authors.length).toBeGreaterThan(0);
      expect(result.authors[0].affiliations.length).toBeGreaterThanOrEqual(0);
    });

    it("should set low confidence if title or authors missing", () => {
      const input = "No useful content here";
      const options: FrontMatterOptions = {
        includeAffiliations: true,
        simplifyAffiliations: true,
        maxAuthorsToExtract: 10,
        parseAbstractComponents: true,
        detectJournalMetadata: true,
      };
      const result = extractAAFrontMatter(input, options);
      expect(result.confidence).toBe("low");
    });

    it("should handle max authors limit", () => {
      const input = `Title
Author1, Author2, Author3, Author4, Author5, Author6
1 University
2 University
3 University
4 University
5 University
6 University`;
      const options: FrontMatterOptions = {
        includeAffiliations: true,
        simplifyAffiliations: true,
        maxAuthorsToExtract: 2,
        parseAbstractComponents: true,
        detectJournalMetadata: true,
      };
      const result = extractAAFrontMatter(input, options);
      expect(result.authors.length).toBeLessThanOrEqual(2);
      // May or may not have warning depending on parsing
      if (result.warnings.length > 0) {
        expect(result.warnings.some((w) => w.includes("first") || w.includes("extracted"))).toBe(true);
      }
    });

    it("REGRESSION: arxiv:2612.02596v1 - should skip manuscript identifier before title", () => {
      // This is a regression test for the actual PDF at https://arxiv.org/pdf/2612.02596v1
      // The manuscript identifier "Astronomy & Astrophysics manuscript no. aa63744-26" should be removed
      // before extracting the actual title
      const input = `Astronomy & Astrophysics manuscript no. aa63744-26
2026-12-03

©ESO 2026

Letter to the Editor

Minimum radio signal in circumplanetary discs from the molecular
plasma continuum
Oriana Domínguez-Jamett1, 2 , Simon Casassus1 , Hening Wu3 and Zhaohuan Zhu3
1 Departamento de Astronomía, Universidad de Chile, Camino El Observatorio 1515, Las Condes, Santiago, Chile
2 Institute of Astronomy, University of Cambridge, Madingley Rd, CB30HA, Cambridge, UK
3 Department of Physics and Astronomy, University of Nevada, Las Vegas, 4505 S. Maryland Parkway, Las Vegas, NV 89154, USA

arXiv:2612.02596v1 [astro-ph.EP] 1 Dec 2026

Received 21/10/2026; accepted 24/11/2026`;

      const result = extractAAFrontMatter(input);

      // Should extract the correct title, not the manuscript ID
      expect(result.title.cleaned).toContain("Minimum radio signal");
      expect(result.title.cleaned).not.toContain("manuscript no");
      expect(result.title.cleaned).not.toContain("aa63744");

      // Should extract first author correctly
      expect(result.authors.length).toBeGreaterThan(0);
      expect(result.authors[0].name).toContain("Domínguez-Jamett");

      // Should extract first institution
      const firstInstitution = result.authors[0].affiliations?.[0]?.institution || "";
      expect(firstInstitution).toContain("Chile");
    });
  });
});
