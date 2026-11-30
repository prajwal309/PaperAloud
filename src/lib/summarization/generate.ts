import { normalizeScientificText } from "../narration/normalize";
import type { NarrationDocument, NarrationSection } from "../narration/types";
import { hasAccessibleFullText } from "../narration/prepare";
import type { ResearchSummary, SummaryGenerator, SummaryProgress, SummarySection } from "./types";

const MAX_CHUNK_CHARS = 1_000;
const MAX_EVIDENCE_CHARS = 1_300;
const MAX_MAP_TOKENS = 90;
const MAX_REDUCE_TOKENS = 140;
const MAX_SECTION_TOKENS = 150;

const SUMMARY_SECTIONS: readonly SummarySection[] = [
  {
    id: "central-idea",
    title: "Central idea",
    prompt: "Open with what the paper is fundamentally about and its most important finding. State the central scientific idea before giving background.",
  },
  {
    id: "motivation-question",
    title: "Motivation and research question",
    prompt: "Explain the scientific motivation and the specific problem or question the authors set out to address.",
  },
  {
    id: "methodology",
    title: "Methodology",
    prompt: "Describe how the authors investigated the question, including study design, data, methods, and important assumptions.",
  },
  {
    id: "major-findings",
    title: "Major findings and interpretation",
    prompt: "Continue the narrative with the most important measured or derived findings, preserving values, units, uncertainty, and the distinction between results and interpretation.",
  },
  {
    id: "novelty-limitations",
    title: "Novel contribution and limitations",
    prompt: "Explain what is new relative to prior work only when supported by the paper, then describe its stated limitations, uncertainty, and caveats. Do not invent either.",
  },
  {
    id: "implications",
    title: "Broader implications",
    prompt: "Conclude with the broader implications the authors support, without extending their claims.",
  },
];

function splitLongText(text: string, limit: number): string[] {
  const pieces: string[] = [];
  let remaining = text.trim();
  while (remaining.length > limit) {
    const prefix = remaining.slice(0, limit + 1);
    const sentenceEnd = [...prefix.matchAll(/[.!?]["'”’)]*\s+/g)].at(-1);
    const whitespaceEnd = prefix.lastIndexOf(" ");
    const boundary = sentenceEnd && sentenceEnd.index! > limit * 0.45
      ? sentenceEnd.index! + sentenceEnd[0].length
      : whitespaceEnd > 0
        ? whitespaceEnd
        : limit;
    pieces.push(remaining.slice(0, boundary).trim());
    remaining = remaining.slice(boundary).trim();
  }
  if (remaining) pieces.push(remaining);
  return pieces;
}

export function summarySourceChunks(document: NarrationDocument, limit = MAX_CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const section of document.sections) {
    if (section.kind === "references" || section.kind === "acknowledgments") continue;
    for (const segment of section.segments) {
      const text = segment.narrationText.trim();
      if (!text) continue;
      for (const part of splitLongText(text, limit - section.title.length - 16)) {
        const labeled = `Section: ${section.title}\n${part}`;
        if (current && current.length + labeled.length + 2 > limit) {
          chunks.push(current);
          current = "";
        }
        current = current ? `${current}\n\n${labeled}` : labeled;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function report(progress: (value: SummaryProgress) => void, value: SummaryProgress): void {
  progress(value);
}

function assertActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Summary generation was cancelled.", "AbortError");
}

async function generateText(
  generator: SummaryGenerator,
  prompt: string,
  maxTokens: number,
  signal?: AbortSignal,
): Promise<string> {
  assertActive(signal);
  const result = (await generator(prompt, maxTokens)).trim();
  assertActive(signal);
  if (!result) throw new Error("The local summarization model returned an empty result.");
  return result;
}

function groupNotes(notes: string[], limit: number): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const note of notes) {
    if (current.length && size + note.length + 2 > limit) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(note);
    size += note.length + (current.length > 1 ? 2 : 0);
  }
  if (current.length) groups.push(current);
  return groups;
}

function normalizeSummaryText(text: string): string {
  return normalizeScientificText(text, []).text.trim();
}

export async function generateResearchSummary(
  source: NarrationDocument,
  generator: SummaryGenerator,
  progress: (value: SummaryProgress) => void = () => undefined,
  signal?: AbortSignal,
  onSection?: (section: NarrationSection) => void,
): Promise<ResearchSummary> {
  if (!hasAccessibleFullText(source)) {
    throw new Error("The accessible full text is unavailable; an abstract-only summary cannot be generated.");
  }

  const chunks = summarySourceChunks(source);
  if (!chunks.length) throw new Error("No prepared paper text is available to summarize.");

  const notes: string[] = [];
  for (let index = 0; index < chunks.length; index += 1) {
    assertActive(signal);
    report(progress, { stage: "reading-paper", completed: index + 1, total: chunks.length });
    notes.push(await generateText(
      generator,
      `Read this excerpt from a scientific paper. Record only information supported by the excerpt. Preserve named methods, important numerical results with units and uncertainty, assumptions, and caveats. Distinguish reported results from the authors' interpretations. Keep the note concise.\n\n${chunks[index]}`,
      MAX_MAP_TOKENS,
      signal,
    ));
  }

  let evidence = notes;
  while (evidence.length > 1 || (evidence[0]?.length ?? 0) > MAX_EVIDENCE_CHARS) {
    const groups = groupNotes(evidence, MAX_EVIDENCE_CHARS);
    if (groups.length === 1 && groups[0].length === 1) break;
    const reduced: string[] = [];
    for (let index = 0; index < groups.length; index += 1) {
      assertActive(signal);
      report(progress, { stage: "condensing-evidence", completed: index + 1, total: groups.length });
      reduced.push(await generateText(
        generator,
        `Combine these evidence notes from different parts of one scientific paper. Preserve concrete findings, numbers, uncertainty, methods, and stated limitations. Remove repetition, but do not add facts or turn author interpretation into measured results.\n\n${groups[index].join("\n\n")}`,
        MAX_REDUCE_TOKENS,
        signal,
      ));
    }
    if (reduced.length >= evidence.length) {
      throw new Error("The local model could not condense the paper evidence.");
    }
    evidence = reduced;
  }

  const evidenceText = evidence.join("\n\n");
  const sections: NarrationSection[] = [];
  for (let index = 0; index < SUMMARY_SECTIONS.length; index += 1) {
    const section = SUMMARY_SECTIONS[index];
    report(progress, { stage: "writing-sections", completed: index + 1, total: SUMMARY_SECTIONS.length });
    const previousNarrative = sections
      .flatMap((item) => item.segments)
      .map((item) => item.narrationText)
      .join("\n\n");
    const generated = await generateText(
      generator,
      `Write the next concise, scientifically rigorous paragraph of a coherent spoken research summary, about 75 to 110 words. ${section.prompt} Use only the evidence below. Preserve key quantitative details and qualifications. If the accessible text does not support a detail, say so plainly rather than guessing. Do not repeat earlier information, add a heading, or use a bullet list.${previousNarrative ? `\n\nNarrative so far:\n${previousNarrative}` : ""}\n\nEvidence:\n${evidenceText}`,
      MAX_SECTION_TOKENS,
      signal,
    );
    const text = normalizeSummaryText(generated);
    if (!text) throw new Error(`The local model produced no usable ${section.title.toLowerCase()} text.`);
    const narrationSection: NarrationSection = {
      id: `${source.documentId}-summary-${section.id}`,
      title: section.title,
      kind: "other",
      speakHeading: false,
      segments: [{
        id: `${source.documentId}-summary-${section.id}-segment`,
        sourceId: `${source.documentId}-summary-${section.id}`,
        sourceIds: [],
        originalText: generated,
        narrationText: text,
        warnings: [],
      }],
    };
    sections.push(narrationSection);
    onSection?.(narrationSection);
  }

  const narration: NarrationDocument = {
    documentId: `${source.documentId}:summary`,
    sections,
    warnings: [{
      code: "extraction-warning",
      message: "This summary was generated locally by an AI model from the accessible, prepared paper text. Verify important claims, values, and caveats against the source.",
    }],
  };
  const wordCount = sections
    .flatMap((section) => section.segments)
    .reduce((count, segment) => count + segment.narrationText.split(/\s+/).filter(Boolean).length, 0);
  report(progress, { stage: "writing-sections", completed: SUMMARY_SECTIONS.length, total: SUMMARY_SECTIONS.length });
  return { narration, wordCount };
}
