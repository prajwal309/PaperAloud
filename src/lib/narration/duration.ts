import { timeline } from "../speech/buffering";
import { speechSegments } from "../speech/segments";
import { introductionSegment } from "../speech/introduction";
import type { DocumentMetadata, ScientificDocument } from "../document-schema";
import { extractConclusionNarration } from "./conclusion";
import { hasAccessibleFullText } from "./prepare";
import type { NarrationDocument } from "./types";

export function estimateNarrationSeconds(document: NarrationDocument, metadata?: DocumentMetadata): number {
  const segments = speechSegments(document);
  if (metadata && segments.length) {
    const introduction = introductionSegment(metadata, document.documentId);
    introduction.sectionId = segments[0].sectionId;
    introduction.sectionTitle = segments[0].sectionTitle;
    segments.unshift(introduction);
  }
  return timeline(segments, new Map()).total;
}

export function estimateAvailableDurations(document: ScientificDocument, prepared: NarrationDocument): {
  full?: number;
  conclusion?: number;
} {
  const conclusion = extractConclusionNarration(document).narration;
  return {
    full: hasAccessibleFullText(prepared) ? estimateNarrationSeconds(prepared, document.metadata) : undefined,
    conclusion: conclusion.sections.length ? estimateNarrationSeconds(conclusion) : undefined,
  };
}

export function formatDurationEstimate(seconds: number, estimated = true): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${estimated ? "~" : ""}${minutes} min`;
}
