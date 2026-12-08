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

it("sends a fixed snapshot while steady audio advances and retries an unchanged heartbeat", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push(body);
    if (body.action === "start") {
      await new Promise((resolve) => setTimeout(resolve, 1800));
      return Response.json({ status: "started", token: "test-token" });
    }
    if (requests.length === 2) return Response.json({ status: "unavailable" }, { status: 503 });
    return Response.json({ status: "pending" });
  }));
  const meter = createListeningMeter("2601.00002", "abstract", vi.fn())!;
  void meter.start();
  for (let frame = 0; frame < 30; frame++) {
    await vi.advanceTimersByTimeAsync(200);
    meter.rendered(200, 200, 20);
  }
  expect(requests[1]).toMatchObject({ action: "heartbeat", sequence: 1, wall: 3000, media: 3000 });
  expect(requests[2]).toEqual(requests[1]);
});

it("stops retrying after three attempts and does not retry a rate-limit response", async () => {
  vi.useFakeTimers();
  const failed = vi.fn().mockRejectedValue(new Error("connection lost"));
  vi.stubGlobal("fetch", failed);
  const attempt = createListeningMeter("2601.00002", "abstract", vi.fn())!.start();
  await vi.advanceTimersByTimeAsync(2000);
  await attempt;
  expect(failed).toHaveBeenCalledTimes(3);
  expect(new Set(failed.mock.calls.map(([, options]) => options.body)).size).toBe(1);

  const limited = vi.fn().mockResolvedValue(Response.json({ status: "limited" }, { status: 429 }));
  vi.stubGlobal("fetch", limited);
  await createListeningMeter("2601.00002", "abstract", vi.fn())!.start();
  expect(limited).toHaveBeenCalledTimes(1);
});
