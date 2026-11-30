import type { SpeechSegment } from "./segments";

export function bufferTarget(realTimeFactor: number): number {
  return Math.min(60, Math.max(30, 30 + 15 * realTimeFactor));
}

export function segmentDuration(segment: SpeechSegment, actual?: number): number {
  return actual ?? Math.max(1, segment.text.trim().split(/\s+/).length / 2.5);
}

export function timeline(segments: SpeechSegment[], durations: ReadonlyMap<number, number>) {
  const lengths = segments.map((segment, index) => segmentDuration(segment, durations.get(index)));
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
