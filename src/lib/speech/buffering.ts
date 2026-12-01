import type { SpeechSegment } from "./segments";

const ESTIMATED_WORDS_PER_SECOND = 2.5;
const SENTENCE_PAUSE_SECONDS = 0.12;
const PARAGRAPH_PAUSE_SECONDS = 0.28;
const SECTION_PAUSE_SECONDS = 0.4;

export function bufferTarget(realTimeFactor: number): number {
  return Math.min(60, Math.max(30, 30 + 15 * realTimeFactor));
}

export function segmentDuration(segment: SpeechSegment, actual?: number): number {
  if (actual !== undefined) return actual;
  const text = segment.text.trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  const sentences = text.match(/[.!?](?:["'”’)]*)(?=\s|$)/g)?.length ?? 0;
  const paragraphBreaks = text.match(/\n\s*\n/g)?.length ?? 0;
  return Math.max(
    1,
    words / ESTIMATED_WORDS_PER_SECOND +
      Math.max(0, sentences - 1) * SENTENCE_PAUSE_SECONDS +
      paragraphBreaks * PARAGRAPH_PAUSE_SECONDS,
  ) + (segment.pauseAfterSeconds ?? 0);
}

export function timeline(segments: SpeechSegment[], durations: ReadonlyMap<number, number>) {
  const lengths = segments.map((segment, index) => {
    const actual = durations.get(index);
    const sectionPause = actual === undefined && index > 0 &&
      segment.sectionId !== segments[index - 1].sectionId
      ? SECTION_PAUSE_SECONDS
      : 0;
    return segmentDuration(segment, actual) + sectionPause;
  });
  return {
    lengths,
    total: lengths.reduce((sum, length) => sum + length, 0),
    actual: [...durations.values()].reduce((sum, length) => sum + length, 0),
    estimated: segments.some((_, index) => !durations.has(index)),
    known: segments.map((_, index) => durations.has(index)),
  };
}

export function chapterInfo(
  start: number,
  end: number,
  timing: ReturnType<typeof timeline>,
  completed: ReadonlySet<number>,
  buffered: ReadonlySet<number>,
  generating: number | null,
) {
  const indexes = Array.from({ length: Math.max(0, end - start) }, (_, index) => start + index);
  const duration = indexes.reduce((sum, index) => sum + timing.lengths[index], 0);
  const estimated = indexes.some((index) => !timing.known[index]);
  const status = indexes.length > 0 && indexes.every((index) => completed.has(index))
    ? "completed"
    : generating !== null && generating >= start && generating < end
      ? "generating"
      : indexes.some((index) => buffered.has(index))
        ? "available"
        : indexes.some((index) => timing.known[index])
          ? "not buffered"
          : "ungenerated";
  return { duration, estimated, status };
}

export function locateTime(lengths: number[], time: number) {
  let remaining = Math.max(0, time);
  for (let index = 0; index < lengths.length; index++) {
    if (remaining < lengths[index] || index === lengths.length - 1) {
      return { index, offset: Math.min(remaining, lengths[index]) };
    }
    remaining -= lengths[index];
  }
  return { index: 0, offset: 0 };
}

export function bufferedRanges(lengths: readonly number[], buffered: ReadonlySet<number>) {
  const ranges: { start: number; length: number }[] = [];
  let start = 0;
  for (const [index, length] of lengths.entries()) {
    if (buffered.has(index)) ranges.push({ start, length });
    start += length;
  }
  return ranges;
}
