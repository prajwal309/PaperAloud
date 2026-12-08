import { afterEach, expect, it, vi } from "vitest";
import { readListeningTotals } from "./totals";
import { listeningTotalKey } from "./store";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("loads one batch of canonical totals with missing totals left at zero", async () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.test");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only");
  const fetch = vi.fn().mockResolvedValue(Response.json({ result: ["7", null, "invalid"] }));
  vi.stubGlobal("fetch", fetch);
  expect(await readListeningTotals(["2612.00001", "2612.00001v2", "2612.00002", "2612.00003", "invalid"]))
    .toEqual({ "2612.00001": 7 });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual([
    "MGET", ...["2612.00001", "2612.00002", "2612.00003"].map(listeningTotalKey),
  ]);
});

it("keeps the feed usable when the store is unavailable", async () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.test");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("unreachable")));
  expect(await readListeningTotals(["2612.00001"])).toEqual({});
});
