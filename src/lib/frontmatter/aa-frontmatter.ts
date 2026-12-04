/**
 * A&A (Astronomy & Astrophysics) front-matter extraction
 * Handles title, author, affiliation extraction specific to A&A manuscripts
 */

import type {
  Affiliation,
  Author,
  TitleMetadata,
  AbstractMetadata,
  FrontMatter,
  FrontMatterOptions,
  AbstractComponent,
} from "./types";

/**
 * Article-type labels that appear above A&A titles
 */
const AA_ARTICLE_LABELS = [
  "Letter to the Editor",
  "Research Article",
  "Astronomy & Astrophysics manuscript",
  "A&A proofs",
];

/**
 * Journal metadata patterns for A&A
 */
const AA_METADATA_PATTERNS = {
  manuscript: /(?:Astronomy\s*&\s*Astrophysics\s+)?(?:manuscript\s+)?(?:no\.|number)\s*([A-Za-z0-9\-]+)/i,
  arxiv: /arXiv[:/]?\s*([0-9.]+)(?:v\d+)?/i,
  received: /Received\s+(\d{1,2}\/\d{1,2}\/\d{4})/i,
  accepted: /(?:Accepted|Accepted in)\s+(\d{1,2}\/\d{1,2}\/\d{4})/i,
  journal: /©\s*(?:ESO|A&A)\s+(\d{4})/i,
};

/**
 * Remove A&A article-type labels from the beginning of text
 */
export function removeArticleTypeLabel(text: string): { cleaned: string; hasLabel: boolean } {
  let cleaned = text.trim();
  let hasLabel = false;

  for (const label of AA_ARTICLE_LABELS) {
    if (cleaned.toLowerCase().startsWith(label.toLowerCase())) {
      cleaned = cleaned.slice(label.length).trim();
      hasLabel = true;
      break;
    }
  }

  // Also handle multi-line labels by checking first few lines
  // This includes journal-specific patterns like "Astronomy & Astrophysics manuscript no. aa63744-26"
  const lines = cleaned.split(/\n/);
  if (lines.length > 1) {
    for (let i = 0; i < Math.min(5, lines.length); i++) {
      const line = lines[i].toLowerCase().trim();
      
      // Skip empty lines
      if (line.length === 0) {
        lines.splice(i, 1);
        i--;
        continue;
      }
      
      // Check for article labels
      if (AA_ARTICLE_LABELS.some((label) => line.includes(label.toLowerCase()))) {
        lines.splice(i, 1);
        hasLabel = true;
        i--;
        continue;
      }
      
      // Check for manuscript identifier pattern: "manuscript no. aa63744-26" or "no. aa63744-26"
      if (/(?:manuscript\s+)?no\.\s*[a-z0-9\-]+/.test(line) || /^no\.\s*[a-z0-9\-]+/.test(line)) {
        lines.splice(i, 1);
        hasLabel = true;
        i--;
        continue;
      }
      
      // Check for copyright/date lines that come before actual content
      if (/^©|^\d{4}-\d{2}-\d{2}/.test(line)) {
        lines.splice(i, 1);
        hasLabel = true;
        i--;
        continue;
      }
      
      // Stop after encountering actual content (non-metadata line)
      if (!/^©|^\d{4}-\d{2}-\d{2}|^no\.|^received|^accepted|^key\s+words/.test(line) && line.length > 10) {
        break;
      }
    }
    cleaned = lines.join("\n").trim();
  }

  return { cleaned, hasLabel };
}

/**
 * Extract title from A&A manuscript
 * Assumes article-type labels have been removed
 */
export function extractAATitle(text: string): TitleMetadata {
  const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return {
      raw: "",
      cleaned: "",
      confidence: "low",
      warnings: ["No text available for title extraction"],
    };
  }

  // Look for the first substantial line that isn't metadata
  let titleLines: string[] = [];
  let confidence: "high" | "medium" | "low" = "high";
  const warnings: string[] = [];

  for (const line of lines) {
    // Skip metadata lines
    if (/^©\s*|^Received\s+|^Accepted\s+|^doi:|^arXiv:|^Key words:|^Keywords:|^\d{4}-\d{2}-\d{2}/.test(line)) {
      break;
    }

    // Skip lines that look like author lists
    // Pattern: Name1[Number], Name2[Number], ... and Number
    if (/^[A-Z][\w\s\-'.,]*(?:\d+[,\s]*)+$/.test(line) && /\d/.test(line)) {
      break;
    }

    // This line is likely part of the title
    titleLines.push(line);

    // Title is typically 1-3 lines max
    if (titleLines.length >= 3) break;
  }

  const raw = titleLines.join(" ");
  const { cleaned, hasLabel } = removeArticleTypeLabel(raw);

  if (hasLabel) warnings.push("Removed article-type label from title");
  if (titleLines.length > 1) {
    confidence = "medium";
    warnings.push("Title spans multiple lines");
  }

  return {
    raw,
    cleaned,
    hasArticleTypeLabel: hasLabel,
    confidence,
    warnings,
  };
}

/**
 * Simplify affiliation by removing department, street address, postal codes
 */
export function simplifyAffiliation(affiliation: string): string {
  let simplified = affiliation.trim();

  // Remove email addresses
  simplified = simplified.replace(/\s*,?\s*e-?mail:\s*[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/i, "");

  // Remove department/school prefixes
  simplified = simplified.replace(/^(Department of|School of|Faculty of|Institute of|Laboratory of|Center for|Centre for)\s+/i, "");

  // Remove postal codes and addresses (patterns like "123 Main St", "12345", etc.)
  simplified = simplified.replace(/,?\s+\d{4,6}\s*,?\s+/g, ", ");
  simplified = simplified.replace(/,?\s+[A-Z]{2}\s+\d{5,6}(?:,|$)/g, "");

  // Remove "USA", "Chile", etc. if they appear after a comma with postal info
  simplified = simplified.replace(/,\s+(?:USA|UK|Chile|Spain|France|Germany|Australia|Canada|Japan|China|India)\s*$/i, "");

  // Clean up multiple commas and whitespace
  simplified = simplified.replace(/\s*,\s*/g, ", ").replace(/,\s*,+/g, ",").replace(/,\s*$/g, "").trim();

  return simplified;
}

/**
 * Extract institution name from affiliation
 */
export function extractInstitution(affiliation: string): string | undefined {
  // Split by commas to look at each part
  const parts = affiliation.split(/,/).map(p => p.trim());
  
  // Look for a part that contains "University" or "Institute" etc. (including Spanish/non-English)
  for (const part of parts) {
    if (/(University|Instituto|Institute|Observatory|Observatorio|Laboratory|Laboratório|Center|Centre|Universität|Universidad)/i.test(part)) {
      // Found a part with university keyword, return it as-is first
      // Only remove Department-specific prefixes (not Institute/Observatory/Laboratory)
      let result = part;
      if (/^Department of /i.test(result)) {
        result = result.replace(/^Department of /i, "").trim();
      } else if (/^Departamento de /i.test(result)) {
        result = result.replace(/^Departamento de /i, "").trim();
      }
      return result;
    }
  }

  return undefined;
}

/**
 * Parse author line from A&A format: "Name1 Superscript1, Name2 Superscript2, ..."
 * Returns array of authors with their affiliation indices
 */
export function parseAAAuthorLine(line: string): Array<{ name: string; affiliationIndices: number[] }> {
  // Remove common metadata patterns
  let cleaned = line.replace(/\b(et al|and colleagues|et alii)\b/i, "").trim();

  const authors: Array<{ name: string; affiliationIndices: number[] }> = [];

  // Split by ", " followed by capital letter or numbers
  const parts = cleaned.split(/,\s*(?=[A-Z0-9])/);

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    // Extract numbers at the end (affiliation indices)
    const nameMatch = trimmed.match(/^(.+?)(\d+(?:\s*,\s*\d+)*)$/);
    
    if (nameMatch) {
      const name = nameMatch[1].trim();
      const numPart = nameMatch[2];
      
      if (name && name.length > 1) {
        // Extract all numbers from the affiliation part
        const nums = numPart.match(/\d+/g) || [];
        const indices = nums.map(Number);

        authors.push({ 
          name, 
          affiliationIndices: indices.length > 0 ? indices : [authors.length + 1]
        });
      }
    } else {
      // No numbers found, treat as author without index
      const name = trimmed.trim();
      if (name && name.length > 1) {
        authors.push({ 
          name, 
          affiliationIndices: [authors.length + 1]
        });
      }
    }
  }

  return authors;
}

/**
 * Parse affiliation block from A&A format
 * Lines like "1 University of Chile, ..."
 */
export function parseAAAffiliationLines(lines: string[]): Map<number, string> {
  const affiliations = new Map<number, string>();

  for (const line of lines) {
    const match = line.match(/^(\d+)\s+(.+)$/);
    if (match) {
      affiliations.set(Number(match[1]), match[2].trim());
    }
  }

  return affiliations;
}

/**
 * Extract A&A abstract with component structure
 */
export function parseAAAbstract(text: string, options: FrontMatterOptions): AbstractMetadata {
  const components: AbstractComponent[] = [];
  let raw = text;
  let hasStructuredFormat = false;

  if (options.parseAbstractComponents) {
    // Look for structured abstract components
    const componentLabels = ["Context", "Aims", "Methods", "Results", "Conclusions"];

    // Try to split by component labels - look for "Label. text" or "Label: text"
    for (const label of componentLabels) {
      // Match "Label. " or "Label: " followed by text until next label or keywords
      const regex = new RegExp(
        `\\b${label}[.:]\\s+([^\\n]*?)(?=\\b(?:${componentLabels.join("|")})[\\.:]\\b|Key\\s+words|$)`,
        "i"
      );
      const match = text.match(regex);
      if (match) {
        components.push({ label, text: match[1].trim() });
        hasStructuredFormat = true;
      }
    }
  }

  // Extract keywords if present
  const keywordMatch = text.match(/Key\s+words[\s.:]+(.*?)(?=\n\n|$)/i);
  const keywords = keywordMatch
    ? keywordMatch[1].split(/–|–|\s+–\s+/).map((k) => k.trim()).filter(Boolean)
    : [];

  // Determine confidence
  let confidence: "high" | "medium" | "low" = "high";
  if (components.length === 0) confidence = "medium";
  if (!raw || raw.length < 50) confidence = "low";

  return {
    raw,
    components,
    hasStructuredFormat,
    keywords,
    confidence,
  };
}

/**
 * Extract front-matter from A&A manuscript text
 */
export function extractAAFrontMatter(
  text: string,
  options: FrontMatterOptions = {
    includeAffiliations: true,
    simplifyAffiliations: true,
    maxAuthorsToExtract: 10,
    parseAbstractComponents: true,
    detectJournalMetadata: true,
  }
): FrontMatter {
  // Extract metadata from original text first (before cleaning removes it)
  let manuscript: string | undefined;
  let arxivId: string | undefined;
  let receivedDate: string | undefined;
  let acceptedDate: string | undefined;

  if (options.detectJournalMetadata) {
    const originalLines = text.split(/\n/).map((l) => l.trim());
    for (const line of originalLines) {
      const manuscriptMatch = line.match(AA_METADATA_PATTERNS.manuscript);
      if (manuscriptMatch) manuscript = manuscriptMatch[1];

      const arxivMatch = line.match(AA_METADATA_PATTERNS.arxiv);
      if (arxivMatch) arxivId = arxivMatch[1];

      const receivedMatch = line.match(AA_METADATA_PATTERNS.received);
      if (receivedMatch) receivedDate = receivedMatch[1];

      const acceptedMatch = line.match(AA_METADATA_PATTERNS.accepted);
      if (acceptedMatch) acceptedDate = acceptedMatch[1];
    }
  }

  // Now remove article-type labels and manuscript identifiers
  const { cleaned: cleanedText } = removeArticleTypeLabel(text);
  
  const lines = cleanedText.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const warnings: string[] = [];

  // Find section boundaries
  let titleEndIdx = 0;
  let authorStartIdx = 0;
  let affiliationEndIdx = 0;
  let abstractStartIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    // Abstract starts with "ABSTRACT" or similar
    if (/^(?:ABSTRACT|Abstract|SUMMARY|Summary)/.test(line)) {
      abstractStartIdx = i;
      break;
    }

    // Authors line: contains multiple names separated by commas and ends with numbers
    // Pattern: "Name1, Name2, Name3 and Name4" followed by affiliation numbers
    if (!authorStartIdx && /,/.test(line) && /^[A-Z]/.test(line) && !/^[A-Z][^,]*(?:,\s+[A-Z])*$/.test(line)) {
      // Not purely a list of commas - likely authors with numbers
      if (!/©|doi:|arXiv/.test(line)) {
        titleEndIdx = i;
        authorStartIdx = i;
      }
    }
    
    // Affiliation lines start with numbers followed by space and capital letter
    if (authorStartIdx > 0 && /^\d+\s+[A-Z]/.test(line)) {
      if (!affiliationEndIdx) affiliationEndIdx = i;
    } else if (affiliationEndIdx > 0 && !/^\d+\s+/.test(line) && !/^[A-Z].*(?:,\s*[A-Z]|and\s+[A-Z])/.test(line)) {
      break;
    }
  }

  // Extract title - take lines before authors
  const titleText = lines.slice(0, titleEndIdx || authorStartIdx || Math.min(5, lines.length)).join(" ");
  const title = extractAATitle(titleText);

  // Extract authors
  let authors: Author[] = [];
  if (authorStartIdx > 0 && authorStartIdx < lines.length) {
    const authorLine = lines[authorStartIdx];
    const parsedAuthors = parseAAAuthorLine(authorLine);

    // Parse affiliation block
    const affiliationEndLine = affiliationEndIdx + 5 || authorStartIdx + 15;
    const affiliationLines = lines.slice(authorStartIdx + 1, Math.min(affiliationEndLine, lines.length));
    const affiliationMap = parseAAAffiliationLines(affiliationLines);

    authors = parsedAuthors.slice(0, options.maxAuthorsToExtract).map((auth, _idx) => {
      const affiliations: Affiliation[] = [];

      for (const affIdx of auth.affiliationIndices) {
        const rawAff = affiliationMap.get(affIdx);
        if (rawAff) {
          const simplified = options.simplifyAffiliations ? simplifyAffiliation(rawAff) : rawAff;
          const institution = extractInstitution(simplified);
          affiliations.push({
            raw: rawAff,
            institution,
          });
        }
      }

      return {
        name: auth.name,
        affiliations,
      };
    });
  }

  // Extract abstract
  let abstractText = "";
  if (abstractStartIdx > 0) {
    const abstractLines = lines.slice(abstractStartIdx + 1);
    // Find end of abstract (before Introduction section)
    const abstractEndIdx = abstractLines.findIndex((l) => /^(?:1\s+)?(?:Introduction|introduction)/.test(l));
    abstractText = abstractLines.slice(0, abstractEndIdx > 0 ? abstractEndIdx : undefined).join(" ");
  }

  const abstract = parseAAAbstract(abstractText, options);

  // Calculate overall confidence
  let confidence: "high" | "medium" | "low" = "high";
  if (authors.length === 0 || !title.cleaned) confidence = "low";
  else if (authors.length < 2 || abstract.confidence === "low") confidence = "medium";

  if (authors.length > options.maxAuthorsToExtract) {
    warnings.push(`Only extracted first ${options.maxAuthorsToExtract} authors`);
  }

  return {
    title,
    authors,
    journal: "Astronomy & Astrophysics",
    journalType: "aa",
    manuscript,
    receivedDate,
    acceptedDate,
    abstract,
    arxivId,
    confidence,
    warnings,
  };
}
