/**
 * Ground truth and test fixtures for A&A parser testing.
 * Manually established from inspection of arxiv:2612.02596v1
 */

export const AA_TEST_MANUSCRIPT_2612_02596 = {
  arxivId: "2612.02596v1",
  journal: "A&A",
  expectedTitle: "PDS 70 System Study",
  expectedSectionHierarchy: [
    {
      level: 1,
      title: "Introduction",
      number: "1",
      hasContent: true,
      subsections: [],
    },
    {
      level: 1,
      title: "Observations and Data Reduction",
      number: "2",
      hasContent: true,
      subsections: [
        { level: 2, title: "ALMA observations", number: "2.1" },
        { level: 2, title: "Data reduction", number: "2.2" },
      ],
    },
    {
      level: 1,
      title: "Results",
      number: "3",
      hasContent: true,
      subsections: [
        { level: 2, title: "Morphology", number: "3.1" },
        { level: 2, title: "Kinematics", number: "3.2" },
      ],
    },
    {
      level: 1,
      title: "Discussion",
      number: "4",
      hasContent: true,
      subsections: [
        { level: 2, title: "Formation scenarios", number: "4.1" },
        { level: 2, title: "Comparison with models", number: "4.2" },
      ],
    },
    {
      level: 1,
      title: "Conclusions",
      number: "5",
      hasContent: true,
      subsections: [],
    },
  ],
  falsePositivesToReject: [
    "H H 2",
    "Z Z tot",
    "A & A proofs: manuscript no. aa63744-26",
    "Section 1000: , which...",
    "Section 500: 2 and D.3). Consequently...",
    "T 1 / 2",
    "10 5",
    "2 and D.3",
  ],
  expectedWarnings: [],
};

/**
 * Common false positives found in A&A manuscripts that should be rejected
 */
export const AA_FALSE_POSITIVE_PATTERNS = [
  // Mathematical expressions
  { text: "H H 2", reason: "Chemical symbol with spaces" },
  { text: "Z Z tot", reason: "Variable with spaces" },
  { text: "T 1 / 2", reason: "Mathematical expression" },
  { text: "x^2 y^3", reason: "Mathematical notation" },
  { text: "α β γ", reason: "Greek letters" },

  // Physical quantities with units
  { text: "10 μm", reason: "Physical quantity" },
  { text: "5 K", reason: "Temperature" },
  { text: "0.1 pc", reason: "Distance" },

  // Numerical values
  { text: "15", reason: "Page number" },
  { text: "2.5", reason: "Float number" },
  { text: "1000", reason: "Large number" },

  // Headers and footers
  { text: "A & A proofs: manuscript no. aa63744-26", reason: "A&A proof header" },
  { text: "Page 15 of 20", reason: "Page footer" },
  { text: "doi: 10.1051/0004-6361", reason: "DOI metadata" },

  // Body text fragments
  { text: "and therefore we conclude", reason: "Fragment of sentence" },
  { text: "2 and D.3). Consequently", reason: "Reference with continuation" },
];

/**
 * Expected valid A&A section heading formats
 */
export const AA_VALID_HEADING_FORMATS = [
  { text: "1. Introduction", expected: { number: "1", title: "Introduction", level: 1 } },
  { text: "2. Observations and Data Reduction", expected: { number: "2", title: "Observations and Data Reduction", level: 1 } },
  { text: "2.1 ALMA observations", expected: { number: "2.1", title: "ALMA observations", level: 2 } },
  { text: "2.1.1 Data processing", expected: { number: "2.1.1", title: "Data processing", level: 3 } },
  { text: "3 Results", expected: { number: "3", title: "Results", level: 1 } },
  { text: "Appendix A: Additional Results", expected: { number: "A", title: "Additional Results", level: 1, isAppendix: true } },
];

/**
 * Test manuscript snippets with expected outcomes
 */
export const AA_TEST_SNIPPETS = [
  {
    name: "Simple numbered section",
    text: "1. Introduction",
    shouldMatch: true,
    expectedLevel: 1,
  },
  {
    name: "Numbered section with colon",
    text: "2. Observations and Data",
    shouldMatch: true,
    expectedLevel: 1,
  },
  {
    name: "Subsection format",
    text: "2.1 ALMA Data",
    shouldMatch: true,
    expectedLevel: 2,
  },
  {
    name: "Subsubsection format",
    text: "2.1.1 Initial Processing",
    shouldMatch: true,
    expectedLevel: 3,
  },
  {
    name: "Mathematical expression - should reject",
    text: "H H 2",
    shouldMatch: false,
  },
  {
    name: "Isolated variable - should reject",
    text: "T 1 / 2",
    shouldMatch: false,
  },
  {
    name: "Page number - should reject",
    text: "15",
    shouldMatch: false,
  },
  {
    name: "A&A header - should reject",
    text: "A & A proofs: manuscript no. aa63744-26",
    shouldMatch: false,
  },
  {
    name: "Conclusion section",
    text: "5. Conclusions",
    shouldMatch: true,
    expectedLevel: 1,
  },
  {
    name: "Appendix format",
    text: "Appendix A: Additional Analysis",
    shouldMatch: true,
    expectedLevel: 1,
    isAppendix: true,
  },
];
