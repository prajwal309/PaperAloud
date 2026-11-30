import { timeline } from "../speech/buffering";
import { speechSegments } from "../speech/segments";
import type { NarrationDocument } from "../narration/types";

export function estimateNarrationSeconds(document: NarrationDocument): number {
  const segments = speechSegments(document, 2400, { includeSectionHeadings: false });
  return timeline(segments, new Map()).total;
}

export function formatDurationEstimate(seconds: number, estimated = true): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${estimated ? "~" : ""}${minutes} min`;
}
