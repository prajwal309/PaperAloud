import { afterEach, describe, expect, it, vi } from "vitest";
import { isSpeechPerformanceRecording, speechPerformance, startSpeechPerformance, stopSpeechPerformance, subscribeSpeechPerformance } from "./performance";

afterEach(() => {
  stopSpeechPerformance();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("speech performance capture", () => {
  it("captures only while enabled in development and returns a snapshot", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubGlobal("window", {});
    speechPerformance({ stage: "start", session: 1 });
    const listener = vi.fn();
    const unsubscribe = subscribeSpeechPerformance(listener);
    startSpeechPerformance();
    speechPerformance({ stage: "start", session: 2 });
    const events = stopSpeechPerformance();
    speechPerformance({ stage: "start", session: 3 });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ stage: "start", session: 2 });
    expect(isSpeechPerformanceRecording()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("does not capture in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("window", {});
    startSpeechPerformance();
    speechPerformance({ stage: "start", session: 1 });
    expect(stopSpeechPerformance()).toEqual([]);
  });
});
