import { describe, expect, it, vi } from "vitest";
import { cacheDuration, getCachedDuration, subscribeToDurationChanges } from "./duration-cache";

describe("narration duration cache", () => {
  it("keeps full-paper and conclusion durations independent and notifies subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToDurationChanges(listener);
    cacheDuration("paper", "full", { seconds: 600, estimated: true });
    cacheDuration("paper", "conclusion", { seconds: 240, estimated: false });

    expect(getCachedDuration("paper", "full")).toEqual({ seconds: 600, estimated: true });
    expect(getCachedDuration("paper", "conclusion")).toEqual({ seconds: 240, estimated: false });
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("ignores invalid durations", () => {
    cacheDuration("invalid", "full", { seconds: Number.NaN, estimated: true });
    expect(getCachedDuration("invalid", "full")).toBeUndefined();
  });
});
