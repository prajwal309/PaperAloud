import type { ScientificDocument } from "../document-schema";
import { classifySection } from "../narration/prepare";
import type { DocumentSection } from "../document-schema";

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function estimateFullNarrationSeconds(document: ScientificDocument): number {
  let words = 0;
  let hasAbstractSection = false;
  const visit = (section: DocumentSection, parent: ReturnType<typeof classifySection> = "other") => {
    const kind = classifySection(section.title, parent);
    if (kind === "abstract") hasAbstractSection = true;
    if (kind !== "references" && kind !== "acknowledgments") {
      words += countWords(section.title);
      for (const paragraph of section.paragraphs) words += countWords(paragraph.text);
    }
    section.subsections.forEach((child) => visit(child, kind));
  };
  document.sections.forEach((section) => visit(section));
  document.appendices.forEach((section) => visit(section));
  if (!hasAbstractSection) words += countWords(document.metadata.abstract);
  return Math.max(60, words / 2.5);
}

export function formatDurationEstimate(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `~${minutes} min`;
}
