/**
 * Tests for front-matter narration generation
 */

import { describe, it, expect } from "vitest";
import {
  generateFrontMatterNarration,
  generateAuthorAffiliationNarration,
  getFirstAuthorInstitution,
  generatePaperOpening,
  formatFrontMatterForNarration,
} from "./narration";
import type { FrontMatter, Author } from "./types";

describe("Front-matter Narration", () => {
  describe("generateAuthorAffiliationNarration", () => {
    it("should generate narration for single author", () => {
      const authors: Author[] = [
        {
          name: "John Smith",
          affiliations: [
            {
              raw: "University of Chile",
              institution: "University of Chile",
            },
          ],
        },
      ];
      const result = generateAuthorAffiliationNarration(authors);
      expect(result).toBe("This paper is by John Smith from University of Chile.");
    });

    it("should generate narration for multiple authors", () => {
      const authors: Author[] = [
        {
          name: "Oriana Domínguez-Jamett",
          affiliations: [
            {
              raw: "Universidad de Chile",
              institution: "Universidad de Chile",
            },
          ],
        },
        {
          name: "Simon Casassus",
          affiliations: [
            {
              raw: "Universidad de Chile",
              institution: "Universidad de Chile",
            },
          ],
        },
      ];
      const result = generateAuthorAffiliationNarration(authors);
      expect(result).toContain("Oriana Domínguez-Jamett");
      expect(result).toContain("and colleagues");
      expect(result).toContain("Universidad de Chile");
      expect(result).toBe("This paper is by Oriana Domínguez-Jamett and colleagues from Universidad de Chile.");
    });

    it("should handle author without affiliation", () => {
      const authors: Author[] = [
        {
          name: "Jane Doe",
          affiliations: [],
        },
      ];
      const result = generateAuthorAffiliationNarration(authors);
      expect(result).toBe("This paper is by Jane Doe.");
    });

    it("should return empty string for empty author list", () => {
      const result = generateAuthorAffiliationNarration([]);
      expect(result).toBe("");
    });

    it("should handle special characters in author names", () => {
      const authors: Author[] = [
        {
          name: "François García-López",
          affiliations: [
            {
              raw: "CNRS",
              institution: "CNRS",
            },
          ],
        },
      ];
      const result = generateAuthorAffiliationNarration(authors);
      expect(result).toContain("François García-López");
    });
  });

  describe("getFirstAuthorInstitution", () => {
    it("should return extracted institution name", () => {
      const author: Author = {
        name: "John Smith",
        affiliations: [
          {
            raw: "Department of Physics, University of Cambridge",
            institution: "University of Cambridge",
          },
        ],
      };
      const result = getFirstAuthorInstitution(author);
      expect(result).toBe("University of Cambridge");
    });

    it("should return cleaned raw name if institution not extracted", () => {
      const author: Author = {
        name: "John Smith",
        affiliations: [
          {
            raw: "University of Chicago, Chicago, IL 60637, USA",
          },
        ],
      };
      const result = getFirstAuthorInstitution(author);
      expect(result).toContain("University of Chicago");
      expect(result).not.toContain("IL 60637");
    });

    it("should return undefined for no affiliations", () => {
      const author: Author = {
        name: "John Smith",
        affiliations: [],
      };
      const result = getFirstAuthorInstitution(author);
      expect(result).toBeUndefined();
    });

    it("should use first affiliation even with multiple", () => {
      const author: Author = {
        name: "John Smith",
        affiliations: [
          {
            raw: "University of Chile",
            institution: "University of Chile",
          },
          {
            raw: "University of Cambridge",
            institution: "University of Cambridge",
          },
        ],
      };
      const result = getFirstAuthorInstitution(author);
      expect(result).toBe("University of Chile");
    });
  });

  describe("generateFrontMatterNarration", () => {
    it("should generate narration with title and author", () => {
      const frontmatter: FrontMatter = {
        title: {
          raw: "Minimum radio signal in circumplanetary discs",
          cleaned: "Minimum radio signal in circumplanetary discs",
          confidence: "high",
          warnings: [],
        },
        authors: [
          {
            name: "Oriana Domínguez-Jamett",
            affiliations: [
              {
                raw: "Universidad de Chile",
                institution: "Universidad de Chile",
              },
            ],
          },
        ],
        journalType: "aa",
        abstract: {
          raw: "Abstract text",
          components: [],
          hasStructuredFormat: false,
          keywords: [],
          confidence: "high",
        },
        confidence: "high",
        warnings: [],
      };
      const result = generateFrontMatterNarration(frontmatter, true);
      expect(result).toContain("Minimum radio signal");
      expect(result).toContain("Oriana Domínguez-Jamett");
      expect(result).toContain("Universidad de Chile");
    });

    it("should skip title when includeTitle=false", () => {
      const frontmatter: FrontMatter = {
        title: {
          raw: "Minimum radio signal in circumplanetary discs",
          cleaned: "Minimum radio signal in circumplanetary discs",
          confidence: "high",
          warnings: [],
        },
        authors: [
          {
            name: "Oriana Domínguez-Jamett",
            affiliations: [
              {
                raw: "Universidad de Chile",
                institution: "Universidad de Chile",
              },
            ],
          },
        ],
        journalType: "aa",
        abstract: {
          raw: "Abstract text",
          components: [],
          hasStructuredFormat: false,
          keywords: [],
          confidence: "high",
        },
        confidence: "high",
        warnings: [],
      };
      const result = generateFrontMatterNarration(frontmatter, false);
      expect(result).not.toContain("Minimum radio signal");
      expect(result).toContain("Oriana Domínguez-Jamett");
    });
  });

  describe("generatePaperOpening", () => {
    it("should generate minimal opening without optional sections", () => {
      const frontmatter: FrontMatter = {
        title: {
          raw: "Minimum radio signal in circumplanetary discs",
          cleaned: "Minimum radio signal in circumplanetary discs",
          confidence: "high",
          warnings: [],
        },
        authors: [
          {
            name: "Oriana Domínguez-Jamett",
            affiliations: [
              {
                raw: "Universidad de Chile",
                institution: "Universidad de Chile",
              },
            ],
          },
        ],
        journalType: "aa",
        abstract: {
          raw: "Context. Test context. Aims. Test aims.",
          components: [],
          hasStructuredFormat: false,
          keywords: [],
          confidence: "high",
        },
        confidence: "high",
        warnings: [],
      };
      const result = generatePaperOpening(frontmatter, {
        includeTitle: false,
        includeAuthorAffiliation: false,
        includeAbstract: false,
      });
      expect(result).toBe("");
    });

    it("should include abstract with components when requested", () => {
      const frontmatter: FrontMatter = {
        title: {
          raw: "Title",
          cleaned: "Title",
          confidence: "high",
          warnings: [],
        },
        authors: [
          {
            name: "Author",
            affiliations: [],
          },
        ],
        journalType: "aa",
        abstract: {
          raw: "Full abstract text",
          components: [
            { label: "Context", text: "The context is important" },
            { label: "Aims", text: "We aim to understand" },
          ],
          hasStructuredFormat: true,
          keywords: [],
          confidence: "high",
        },
        confidence: "high",
        warnings: [],
      };
      const result = generatePaperOpening(frontmatter, {
        includeAbstract: true,
        abstractStyle: "components",
      });
      expect(result).toContain("Context:");
      expect(result).toContain("Aims:");
    });

    it("should include abstract summary (first sentence) when requested", () => {
      const frontmatter: FrontMatter = {
        title: {
          raw: "Title",
          cleaned: "Title",
          confidence: "high",
          warnings: [],
        },
        authors: [
          {
            name: "Author",
            affiliations: [],
          },
        ],
        journalType: "aa",
        abstract: {
          raw: "First sentence. Second sentence. Third sentence.",
          components: [],
          hasStructuredFormat: false,
          keywords: [],
          confidence: "high",
        },
        confidence: "high",
        warnings: [],
      };
      const result = generatePaperOpening(frontmatter, {
        includeAbstract: true,
        abstractStyle: "summary",
      });
      expect(result).toContain("First sentence.");
      expect(result).not.toContain("Second sentence");
    });

    it("should include full abstract when requested", () => {
      const fullAbstract = "This is the full abstract text with multiple sentences. It contains important information.";
      const frontmatter: FrontMatter = {
        title: {
          raw: "Title",
          cleaned: "Title",
          confidence: "high",
          warnings: [],
        },
        authors: [
          {
            name: "Author",
            affiliations: [],
          },
        ],
        journalType: "aa",
        abstract: {
          raw: fullAbstract,
          components: [],
          hasStructuredFormat: false,
          keywords: [],
          confidence: "high",
        },
        confidence: "high",
        warnings: [],
      };
      const result = generatePaperOpening(frontmatter, {
        includeAbstract: true,
        abstractStyle: "full",
      });
      expect(result).toContain(fullAbstract);
    });
  });

  describe("formatFrontMatterForNarration", () => {
    const createTestFrontMatter = (): FrontMatter => ({
      title: {
        raw: "Minimum radio signal in circumplanetary discs",
        cleaned: "Minimum radio signal in circumplanetary discs",
        confidence: "high",
        warnings: [],
      },
      authors: [
        {
          name: "Oriana Domínguez-Jamett",
          affiliations: [
            {
              raw: "Universidad de Chile",
              institution: "Universidad de Chile",
            },
          ],
        },
      ],
      journalType: "aa",
      abstract: {
        raw: "Abstract text.",
        components: [],
        hasStructuredFormat: false,
        keywords: [],
        confidence: "high",
      },
      confidence: "high",
      warnings: [],
    });

    it("should format for minimal style", () => {
      const frontmatter = createTestFrontMatter();
      const result = formatFrontMatterForNarration(frontmatter, "minimal");
      expect(result).toContain("Oriana Domínguez-Jamett");
      expect(result).toContain("Universidad de Chile");
      expect(result).not.toContain("Minimum radio signal");
    });

    it("should format for standard style", () => {
      const frontmatter = createTestFrontMatter();
      const result = formatFrontMatterForNarration(frontmatter, "standard");
      expect(result).toContain("Minimum radio signal");
      expect(result).toContain("Oriana Domínguez-Jamett");
    });

    it("should format for full style", () => {
      const frontmatter = createTestFrontMatter();
      const result = formatFrontMatterForNarration(frontmatter, "full");
      expect(result).toContain("Minimum radio signal");
      expect(result).toContain("Oriana Domínguez-Jamett");
      expect(result).toContain("Abstract text");
    });
  });
});
