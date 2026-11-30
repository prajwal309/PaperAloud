import { describe, expect, it } from "vitest";
import { audioIntegrity, summarize } from "./benchmark";

describe("benchmark measurements", () => {
  it("reports distribution statistics and handles empty samples", () => {
    expect(summarize([])).toBeNull();
    expect(summarize([4, 1, 3, 2])).toEqual({
      count: 4, mean: 2.5, median: 2.5, standardDeviation: Math.sqrt(1.25), p95: 4,
    });
  });

  it("identifies invalid and clipped samples", () => {
    expect(audioIntegrity(new Float32Array([0, 1, -1, NaN]))).toEqual({
      peak: 1, rms: Math.sqrt(0.5), nonFinite: 1, clipped: 2, samples: 4,
    });
  });
});
