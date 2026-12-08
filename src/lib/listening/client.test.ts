// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createListeningMeter } from "./client";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("starts without blocking render and sends cookie-free heartbeats from memory", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const now = vi.spyOn(performance, "now").mockReturnValue(0);
  const storage = vi.spyOn(Storage.prototype, "setItem");
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ status: "started", token: "test-token" }))
    .mockResolvedValueOnce(Response.json({ status: "counted" }));
  vi.stubGlobal("fetch", fetch);
  const meter = createListeningMeter("2601.00001v4", "abstract", vi.fn())!;
  const opening = meter.start();
  meter.rendered(2400, 2400, 3);
  expect(fetch).toHaveBeenCalledTimes(1);
  await opening;
  now.mockReturnValue(3100);
  await vi.advanceTimersByTimeAsync(3100);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [, options] of fetch.mock.calls) expect(options.credentials).toBe("omit");
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    action: "heartbeat", paper: "2601.00001", mode: "abstract",
    token: "test-token", sequence: 1, wall: 2400, media: 2400, duration: 3000,
  });
  expect(storage).not.toHaveBeenCalled();
});

it("keeps a suspicious session uncredited while the listener skips the challenge", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({
    status: "challenge", token: "test-challenge", image: "data:image/bmp;base64,test",
  }, { status: 429 }));
  vi.stubGlobal("fetch", fetch);
  const challenge = vi.fn();
  const meter = createListeningMeter("2601.00001", "conclusion", challenge)!;
  await meter.start();
  expect(challenge).toHaveBeenCalledWith({
    token: "test-challenge", image: "data:image/bmp;base64,test",
  });
  meter.rendered(12_000, 12_000, 0);
  meter.cancel();
  meter.finish();
  expect(fetch).toHaveBeenCalledTimes(1);
});
