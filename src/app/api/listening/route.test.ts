import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { listeningIdentity, listeningMac } from "../../../lib/listening/identity";
import { normalizeListeningPaper } from "../../../lib/listening/policy";
import { listeningTotalKey } from "../../../lib/listening/store";

const secret = "test-only-listening-secret-with-32-bytes";
const ip = "192.0.2.1";
const paper = "2601.00001";
const run = promisify(execFile);
type ApiResult = { status: string; token: string; image?: string; count?: number };

function request(body: object, address = ip) {
  return new Request("https://paperaloud.test/api/listening", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-vercel-forwarded-for": address,
      "x-forwarded-for": "198.51.100.99",
    },
    body: JSON.stringify({ paper, mode: "abstract", ...body }),
  });
}

async function post(body: object, address = ip): Promise<ApiResult> {
  return (await POST(request(body, address))).json();
}

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("PAPERALOUD_LISTENING_SECRET", secret);
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.test");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("canonicalizes versioned arXiv IDs, including legacy IDs", () => {
  expect(normalizeListeningPaper("arXiv:hep-th/9901001v12")).toBe("hep-th/9901001");
  expect(normalizeListeningPaper("arXiv:math.GT/0309136v2")).toBe("math.gt/0309136");
  expect(normalizeListeningPaper("2601.00001v2")).toBe(paper);
  expect(normalizeListeningPaper("upload-123")).toBeNull();
});

it("accepts only platform IP metadata and canonicalizes mapped IPv6", () => {
  const id = listeningIdentity(request({}), secret);
  expect(id).toBe(listeningMac(secret, "visitor", ip));
  expect(listeningIdentity(request({}, "::ffff:c000:201"), secret)).toBe(id);
  expect(listeningIdentity(request({}, "2001:db8::1"), secret))
    .toBe(listeningIdentity(request({}, "2001:0db8:0:0:0:0:0:1"), secret));
  expect(listeningIdentity(request({}, "192.0.2.1, 192.0.2.2"), secret)).toBeNull();
  vi.stubEnv("VERCEL", undefined);
  expect(listeningIdentity(request({}), secret)).toBeNull();
});

it("rejects fabricated or expired tokens before contacting Redis", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const id = "a".repeat(32);
  const fake = `${id}.${Date.now() + 10_000}.${"A".repeat(43)}`;
  const expired = `${id}.${Date.now() - 1}.${"A".repeat(43)}`;
  expect((await post({ action: "heartbeat", token: fake })).status).toBe("invalid");
  expect((await post({ action: "heartbeat", token: expired })).status).toBe("expired");
  expect(fetch).not.toHaveBeenCalled();
});

it("reports missing configuration without logging network addresses or secrets", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("PAPERALOUD_LISTENING_SECRET", undefined);
  expect((await post({ action: "start" })).status).toBe("unavailable");
  expect(warn).toHaveBeenCalledExactlyOnceWith("listening.rejected", {
    action: "setup", reason: "secret_missing_or_short",
  });
});

it("reports an unavailable store without exposing details", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private network details")));
  expect(await post({ action: "start" })).toEqual({ status: "unavailable" });
});

const redisBin = process.env.PAPERALOUD_TEST_REDIS_BIN;

describe.skipIf(!redisBin)("listening transactions on a disposable Redis instance", () => {
  let directory: string;
  let socket: string;
  let server: ChildProcess;
  const visitor = listeningMac(secret, "visitor", ip);
  const scope = `paperaloud:listening:v1:visitor:${visitor}:`;

  async function redis(...args: (string | number)[]) {
    const { stdout } = await run(join(redisBin!, "redis-cli"), ["-s", socket, "--json", ...args.map(String)]);
    return JSON.parse(stdout);
  }

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "paperaloud-listens-"));
    socket = join(directory, "db.sock");
    server = spawn(join(redisBin!, "redis-server"), ["--port", "0", "--unixsocket", socket, "--save", "", "--appendonly", "no"], { stdio: "ignore" });
    await vi.waitFor(async () => expect(await redis("PING")).toBe("PONG"), { timeout: 5000 });
  });

  afterAll(async () => {
    server?.kill();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await redis("FLUSHDB");
    vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
      const args = JSON.parse(String(init.body)) as (string | number)[];
      return Response.json({ result: await redis(...args) });
    });
  });

  async function backdate(token: string, age: number, sinceHeartbeat = age, address = ip) {
    const [seconds, micros] = await redis("TIME");
    const now = Number(seconds) * 1000 + Math.floor(Number(micros) / 1000);
    const identity = listeningMac(secret, "visitor", address);
    await redis("HSET", `paperaloud:listening:v1:visitor:${identity}:session:${token.split(".")[0]}`,
      "issued", now - age, "last", now - sinceHeartbeat);
  }

  const start = (body = {}, address = ip) => post({ action: "start", ...body }, address);
  const beat = (token: string, wall: number, body = {}, address = ip) =>
    post({ action: "heartbeat", token, sequence: 1, wall, media: wall, ...body }, address);
  const total = () => redis("GET", listeningTotalKey(paper));
  async function playAbstract(token: string, body = {}, address = ip) {
    await backdate(token, 4400, 4400, address);
    expect((await beat(token, 4000, body, address)).status).toBe("pending");
    await backdate(token, 10_100, 6100, address);
  }

  it("counts concurrent tabs once across versions and refreshes", async () => {
    const tabs = await Promise.all([start(), start({ paper: `${paper}v9` })]);
    await Promise.all([
      playAbstract(tabs[0].token),
      playAbstract(tabs[1].token, { paper: `${paper}v9` }),
    ]);
    const results = await Promise.all([
      beat(tabs[0].token, 10_000, { sequence: 2 }),
      beat(tabs[1].token, 10_000, { paper: `${paper}v9`, sequence: 2 }),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual(["counted", "duplicate"]);
    expect((await start()).status).toBe("duplicate");
    const credited = tabs[results.findIndex(({ status }) => status === "counted")];
    expect((await beat(credited.token, 10_000)).status).toBe("replay");
    expect(await total()).toBe("1");
    expect(await redis("PTTL", `${scope}dedup:${paper}:abstract`)).toBeGreaterThan(86_390_000);
    expect(await redis("PTTL", listeningTotalKey(paper))).toBe(-1);
    expect(await (await GET(new Request(`https://paperaloud.test/api/listening?paper=${paper}v2`))).json()).toEqual({ count: 1 });
  });

  it("uses independent categories, weights full narration, and accepts a new vote after dedup expires", async () => {
    const abstract = await start();
    const conclusion = await start({ mode: "conclusion" });
    const full = await start({ mode: "full" });
    await playAbstract(abstract.token);
    await playAbstract(conclusion.token, { mode: "conclusion" });
    await backdate(full.token, 3000);
    expect((await beat(abstract.token, 10_000, { sequence: 2 })).status).toBe("counted");
    expect((await beat(conclusion.token, 10_000, { mode: "conclusion", sequence: 2 })).status).toBe("counted");
    expect((await beat(full.token, 3000, { mode: "full" })).status).toBe("pending");
    for (let sequence = 2; sequence <= 20; sequence++) {
      await backdate(full.token, sequence * 3000 + 50, 3000);
      const result = await beat(full.token, sequence * 3000, { mode: "full", sequence });
      expect(result.status).toBe(sequence < 20 ? "pending" : "counted");
    }
    expect(await total()).toBe("5");
    const dedup = `${scope}dedup:${paper}:abstract`;
    await redis("PEXPIRE", dedup, 1);
    await vi.waitFor(async () => expect(await redis("EXISTS", dedup)).toBe(0));
    expect((await start()).status).toBe("started");
  });

  it("binds tokens to an address and category, including when a VPN changes egress", async () => {
    const vpn = "192.0.2.2";
    const current = await start();
    await playAbstract(current.token);
    expect((await beat(current.token, 10_000, {}, vpn)).status).toBe("invalid");
    expect((await beat(current.token, 10_000, { mode: "conclusion" })).status).toBe("invalid");
    expect((await beat(current.token, 10_000, { sequence: 2 })).status).toBe("counted");
    expect((await start()).status).toBe("duplicate");
    const other = await start({}, vpn);
    await playAbstract(other.token, {}, vpn);
    expect((await beat(other.token, 10_000, { sequence: 2 }, vpn)).status).toBe("counted");
    expect(await total()).toBe("2");
  });

  it("rejects accelerated, replayed, discontinuous, and out-of-order heartbeats", async () => {
    const fast = await start();
    expect((await beat(fast.token, 10_000)).status).toBe("invalid");
    const current = await start();
    await backdate(current.token, 3000);
    expect((await beat(current.token, 3000, { sequence: 2 })).status).toBe("replay");
    expect((await beat(current.token, 3000)).status).toBe("pending");
    expect((await beat(current.token, 3000, { media: 2999 })).status).toBe("replay");
    await backdate(current.token, 70_000, 61_000);
    expect((await beat(current.token, 6000, { sequence: 2 })).status).toBe("expired");
    expect(await total()).toBeNull();
  });

  it("retries session creation and the exact committed heartbeat without adding points again", async () => {
    const requestId = "cc1f138c-fa88-4ae1-bbcd-f6f0cfade81d";
    const original = await start({ requestId });
    expect(await start({ requestId })).toEqual(original);
    expect(await redis("ZCARD", `${scope}active`)).toBe(1);
    await backdate(original.token, 4000);
    expect((await beat(original.token, 3000)).status).toBe("pending");
    expect((await beat(original.token, 3000)).status).toBe("pending");
    await backdate(original.token, 10_100, 100);
    const credit = { sequence: 2, media: 17_000 };
    expect(await beat(original.token, 10_000, credit)).toEqual({ status: "counted", count: 1 });
    expect(await beat(original.token, 10_000, credit)).toEqual({ status: "counted", count: 1 });
    expect((await start({ requestId })).count).toBe(1);
    expect(await total()).toBe("1");
  });

  it("tolerates compressed arrivals, long pauses, and supported playback speeds", async () => {
    const result = await start();
    await backdate(result.token, 4000);
    expect((await beat(result.token, 3000, { media: 1500 })).status).toBe("pending");
    await backdate(result.token, 35_000, 31_000);
    expect((await beat(result.token, 6000, { sequence: 2, media: 7500 })).status).toBe("pending");
    await backdate(result.token, 36_000, 100);
    const credit = { sequence: 3, media: 11_500 };
    expect(await beat(result.token, 10_000, credit)).toEqual({ status: "counted", count: 1 });
    expect(await beat(result.token, 10_000, credit)).toEqual({ status: "counted", count: 1 });
    expect((await beat(result.token, 10_000, { ...credit, media: 11_501 })).status).toBe("replay");
    expect(await total()).toBe("1");
  });

  it("requires at least 80% for a declared short duration", async () => {
    const current = await start();
    await backdate(current.token, 3500);
    expect((await beat(current.token, 3100, { duration: 4000 })).status).toBe("pending");
    expect((await beat(current.token, 3200, { duration: 4000, sequence: 2 })).status).toBe("counted");
    expect(await total()).toBe("1");
  });

  it("challenges excessive simultaneous sessions and high vote frequency, and caps automated starts", async () => {
    for (let i = 0; i < 3; i++) expect((await start()).status).toBe("started");
    const challenge = await start();
    expect(challenge.status).toBe("challenge");
    expect(challenge.image).toMatch(/^data:image\/bmp;base64,/);
    const nonce = challenge.token.split(".").slice(0, 2).join(".");
    const answer = Array.from(Buffer.from(listeningMac(secret, "challenge-answer", `${visitor}:${nonce}`), "base64url")
      .subarray(0, 6), (byte) => byte % 10).join("");
    expect((await start({ challengeToken: challenge.token, answer })).status).toBe("started");
    expect((await start({ challengeToken: challenge.token, answer })).status).toBe("invalid");

    await redis("DEL", `${scope}active`, `${scope}rate:start`);
    const [seconds] = await redis("TIME");
    for (let i = 0; i < 12; i++) await redis("ZADD", `${scope}votes`, Number(seconds) * 1000, i);
    expect((await start()).status).toBe("challenge");
    const automated = await Promise.all(Array.from({ length: 30 }, () => start()));
    expect(automated.some(({ status }) => status === "limited")).toBe(true);
    expect(await total()).toBeNull();
  });
});
