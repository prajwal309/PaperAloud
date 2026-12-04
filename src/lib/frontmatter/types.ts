/**
 * Front-matter extraction types for scientific manuscripts
 * Handles title, author, affiliation, and abstract metadata
 */

export type JournalType = "aa" | "apj" | "mnras" | "aj" | "pasp" | "arxiv" | "unknown";

/**
 * Affiliation information for an author
 */
export type Affiliation = {
  raw: string; // Original text from PDF
  institution?: string; // University/Institute name
  country?: string; // Country if identifiable
};

/**
 * Author information
 */
export type Author = {
  name: string; // Full author name
  affiliations: Affiliation[]; // All affiliations listed for this author
  isCorrespondingAuthor?: boolean;
  email?: string;
};

/**
 * Title information with metadata
 */
export type TitleMetadata = {
  raw: string; // Raw extracted text
  cleaned: string; // Title without article-type labels or watermarks
  hasArticleTypeLabel?: boolean; // Whether "Letter to the Editor" etc. was removed
  confidence: "high" | "medium" | "low";
  warnings: string[];
};

/**
 * Structured abstract with component sections
 */
export type AbstractComponent = {
  label: string; // "Context", "Aims", "Methods", "Results", "Conclusions"
  text: string;
};

/**
 * Abstract metadata
 */
export type AbstractMetadata = {
  raw: string; // Full abstract text
  components: AbstractComponent[]; // Structured components if identifiable
  hasStructuredFormat: boolean; // True if Context/Aims/Methods/Results/Conclusions detected
  keywords: string[]; // Keywords if present
  confidence: "high" | "medium" | "low";
};

/**
 * Extracted front-matter from a manuscript
 */
export type FrontMatter = {
  title: TitleMetadata;
  authors: Author[]; // All authors
  journal?: string; // Journal name if identifiable
  journalType: JournalType;
  manuscript?: string; // Manuscript identifier (e.g., "aa63744-26")
  receivedDate?: string; // Submission/received date
  acceptedDate?: string; // Acceptance date
  abstract: AbstractMetadata;
  arxivId?: string; // arXiv identifier if present
  confidence: "high" | "medium" | "low"; // Overall extraction confidence
  warnings: string[]; // Warnings about ambiguous extractions
};

/**
 * Front-matter extraction result with diagnostics
 */
export type FrontMatterExtractionResult = {
  success: boolean;
  frontmatter?: FrontMatter;
  error?: string;
  diagnostics?: {
    sourceType: "latex" | "html" | "text" | "metadata";
    processingTime: number;
    pagesExamined: number;
  };
};

/**
 * Options for front-matter extraction
 */
export type FrontMatterOptions = {
  includeAffiliations: boolean; // Whether to extract full affiliations
  simplifyAffiliations: boolean; // Remove dept names, addresses, emails
  maxAuthorsToExtract: number; // Limit on number of authors to process
  parseAbstractComponents: boolean; // Try to identify Context/Aims/Methods/Results/Conclusions
  detectJournalMetadata: boolean; // Look for journal-specific identifiers
};
