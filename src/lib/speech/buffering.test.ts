import { describe, expect, it } from "vitest";
import { bufferedRanges, bufferTarget, chapterInfo, locateTime, segmentDuration, timeline } from "./buffering";
import type { SpeechSegment } from "./segments";

const segments: SpeechSegment[] = ["one two", "three four five six"].map((text, index) => ({
  id: String(index), sourceId: String(index), sectionId: "section", sectionTitle: "Section", text, warnings: [],
}));

describe("progressive playback timing", () => {
  it("bounds the adaptive buffer between 30 and 60 seconds", () => {
    expect(bufferTarget(0)).toBe(30);
    expect(bufferTarget(1)).toBe(45);
    expect(bufferTarget(5)).toBe(60);
  });

  it("uses generated durations where known and locates estimated seeks", () => {
    const result = timeline(segments, new Map([[0, 3]]));
    expect(result.actual).toBe(3);
    expect(result.total).toBeCloseTo(4.6);
    expect(locateTime(result.lengths, 3.5)).toEqual({ index: 1, offset: 0.5 });
    expect(locateTime(result.lengths, 100)).toEqual({ index: 1, offset: result.lengths[1] });
  });

  it("includes sentence, paragraph, and section pauses in text-based estimates", () => {
    const first = { ...segments[0], text: "First finding. Second finding.\n\nThird finding." };
    const nextSection = { ...segments[1], sectionId: "next" };
    expect(segmentDuration(first)).toBeCloseTo(2.92);
    expect(timeline([segments[0], nextSection], new Map()).total).toBeCloseTo(3);
  });

  it("shows only segments actually buffered, at their timeline positions", () => {
    expect(bufferedRanges([4, 3, 5, 2], new Set([1, 3]))).toEqual([
      { start: 4, length: 3 },
      { start: 12, length: 2 },
    ]);
  });

  it("reports chapter durations and states without treating skipped content as completed", () => {
    const timing = timeline(segments, new Map([[0, 3]]));
    expect(chapterInfo(0, 2, timing, new Set([0]), new Set([1]), null)).toEqual({
      duration: 4.6, estimated: true, status: "available",
    });
    expect(chapterInfo(1, 2, timing, new Set(), new Set(), 1).status).toBe("generating");
    expect(chapterInfo(1, 2, timing, new Set(), new Set(), null).status).toBe("ungenerated");
    expect(chapterInfo(0, 1, timing, new Set(), new Set(), null).status).toBe("not buffered");
    expect(chapterInfo(0, 1, timing, new Set([0]), new Set(), null)).toEqual({
      duration: 3, estimated: false, status: "completed",
    });
  });
});
