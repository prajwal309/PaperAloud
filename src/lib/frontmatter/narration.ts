/**
 * Front-matter narration generation
 * Creates natural language narration for paper title, author, and affiliation
 */

import type { FrontMatter, Author } from "./types";

/**
 * Generate opening narration for a paper
 * Format: "This paper is by [First Author] and colleagues from [Institution]."
 */
export function generateFrontMatterNarration(frontmatter: FrontMatter, includeTitle = true): string {
  const narrations: string[] = [];

  // Always start with the title if requested
  if (includeTitle && frontmatter.title.cleaned) {
    narrations.push(`${frontmatter.title.cleaned}.`);
  }

  // Generate author and affiliation narration
  const authorNarration = generateAuthorAffiliationNarration(frontmatter.authors);
  if (authorNarration) {
    narrations.push(authorNarration);
  }

  return narrations.join(" ").trim();
}

/**
 * Generate author and affiliation narration
 * Returns: "This paper is by [Author] and colleagues from [Institution]."
 */
export function generateAuthorAffiliationNarration(authors: Author[]): string {
  if (!authors || authors.length === 0) {
    return "";
  }

  // Get first author
  const firstAuthor = authors[0];
  const institution = getFirstAuthorInstitution(firstAuthor);

  // Construct the narration
  let narration = "This paper is by ";
  narration += firstAuthor.name;

  // Add "and colleagues" if there are more authors
  if (authors.length > 1) {
    narration += " and colleagues";
  }

  // Add institution if available
  if (institution) {
    narration += ` from ${institution}`;
  }

  narration += ".";

  return narration;
}

/**
 * Extract the first (most prominent) institution for an author
 * Returns just the institution name, without departments, addresses, etc.
 */
export function getFirstAuthorInstitution(author: Author): string | undefined {
  if (!author.affiliations || author.affiliations.length === 0) {
    return undefined;
  }

  // Prefer extracted institution over raw
  const affiliation = author.affiliations[0];
  if (affiliation.institution) {
    return affiliation.institution;
  }

  // Fall back to raw, but clean it
  if (affiliation.raw) {
    return cleanInstitutionName(affiliation.raw);
  }

  return undefined;
}

/**
 * Clean institutional name by removing departments, addresses, etc.
 */
function cleanInstitutionName(raw: string): string {
  let cleaned = raw.trim();

  // Remove email addresses
  cleaned = cleaned.replace(/\s*,?\s*e-?mail:\s*[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/i, "");

  // Remove department/school prefixes
  cleaned = cleaned.replace(/^(Department of|School of|Faculty of|Institute of|Laboratory of|Center for|Centre for)\s+/i, "");

  // Remove postal codes and addresses
  cleaned = cleaned.replace(/,?\s+\d{4,6}\s*,?\s+/g, ", ");
  cleaned = cleaned.replace(/,?\s+[A-Z]{2}\s+\d{5,6}(?:,|$)/g, "");

  // Extract first institution-like phrase
  const institutionMatch = cleaned.match(/([A-Z][^,]+?(?:University|Institute|Observatory|Laboratory|Center|Centre|Academy))/);
  if (institutionMatch) {
    cleaned = institutionMatch[1].trim();
  }

  // Remove trailing country names
  cleaned = cleaned.replace(/,?\s+(?:USA|UK|Chile|Spain|France|Germany|Australia|Canada|Japan|China|India)\s*$/i, "").trim();

  // Clean up remaining commas
  cleaned = cleaned.replace(/\s*,\s*/g, ", ").replace(/,\s*,+/g, ",").replace(/,\s*$/g, "").trim();

  return cleaned;
}

/**
 * Generate full paper opening narration with optional abstract
 */
export function generatePaperOpening(
  frontmatter: FrontMatter,
  options: {
    includeTitle?: boolean;
    includeAuthorAffiliation?: boolean;
    includeAbstract?: boolean;
    abstractStyle?: "full" | "components" | "summary"; // "summary" = first sentence only
  } = {}
): string {
  const {
    includeTitle = true,
    includeAuthorAffiliation = true,
    includeAbstract = false,
    abstractStyle = "components",
  } = options;

  const sections: string[] = [];

  // Add title
  if (includeTitle && frontmatter.title.cleaned) {
    sections.push(`${frontmatter.title.cleaned}.`);
    // Add pause after title
    sections.push("\n\n");
  }

  // Add author and affiliation
  if (includeAuthorAffiliation) {
    const authorNarration = generateAuthorAffiliationNarration(frontmatter.authors);
    if (authorNarration) {
      sections.push(authorNarration);
      sections.push("\n\n");
    }
  }

  // Add abstract if requested
  if (includeAbstract && frontmatter.abstract.raw) {
    if (abstractStyle === "components" && frontmatter.abstract.hasStructuredFormat && frontmatter.abstract.components.length > 0) {
      // Use structured format with component labels
      for (const component of frontmatter.abstract.components) {
        sections.push(`${component.label}: ${component.text}`);
        sections.push("\n\n");
      }
    } else if (abstractStyle === "summary") {
      // Use only first sentence
      const firstSentence = frontmatter.abstract.raw.match(/^[^.!?]+[.!?]/)?.[0] || frontmatter.abstract.raw;
      sections.push(firstSentence);
      sections.push("\n\n");
    } else {
      // Use full abstract
      sections.push(frontmatter.abstract.raw);
      sections.push("\n\n");
    }
  }

  return sections.join("").trim();
}

/**
 * Narration for paper with optional sections
 * Supports partial extraction for specific use cases
 */
export function formatFrontMatterForNarration(
  frontmatter: FrontMatter,
  style: "minimal" | "standard" | "full" = "standard"
): string {
  if (style === "minimal") {
    // Just author and affiliation
    return generateAuthorAffiliationNarration(frontmatter.authors);
  }

  if (style === "standard") {
    // Title, then author and affiliation
    return generateFrontMatterNarration(frontmatter, true);
  }

  // "full" style: title, author, affiliation, and abstract
  return generatePaperOpening(frontmatter, {
    includeTitle: true,
    includeAuthorAffiliation: true,
    includeAbstract: true,
    abstractStyle: "components",
  });
}
