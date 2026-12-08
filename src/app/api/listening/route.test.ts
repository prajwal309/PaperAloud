import { Pool } from "pg";
import { disposablePostgres } from "../../../../tests/postgres-test.mjs";
import { importLegacyListening } from "../../../../db/import-listening.mjs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { listeningIdentity, listeningMac } from "../../../lib/listening/identity";
import { normalizeListeningPaper } from "../../../lib/listening/policy";
import { listeningDatabase } from "../../../lib/listening/store";

const secret = "test-only-listening-secret-with-32-bytes";
const ip = "192.0.2.1";
const paper = "2601.00001";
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
  vi.stubEnv("DATABASE_URL_POOLED", undefined);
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
  vi.stubEnv("DATABASE_URL_POOLED", "postgresql://unused");
  const id = "a".repeat(32);
  const fake = `${id}.${Date.now() + 10_000}.${"A".repeat(43)}`;
  const expired = `${id}.${Date.now() - 1}.${"A".repeat(43)}`;
  expect((await post({ action: "heartbeat", token: fake })).status).toBe("invalid");
  expect((await post({ action: "heartbeat", token: expired })).status).toBe("expired");
});

it("reports missing configuration without logging network addresses or secrets", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("PAPERALOUD_LISTENING_SECRET", undefined);
  expect((await post({ action: "start" })).status).toBe("unavailable");
  expect(warn).toHaveBeenCalledExactlyOnceWith("listening.rejected", {
    action: "setup", reason: "secret_missing_or_short",
  });
});

it("reports missing database configuration as unavailable", async () => {
  expect(await post({ action: "start" })).toEqual({ status: "unavailable" });
  expect((await GET(new Request(`https://paperaloud.test/api/listening?paper=${paper}`))).status).toBe(503);
});

const postgresBin = process.env.PAPERALOUD_TEST_POSTGRES_BIN;

describe.skipIf(!postgresBin)("listening transactions on disposable PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof disposablePostgres>>;
  let admin: Pool;
  let runtime: Pool;
  const visitor = listeningMac(secret, "visitor", ip);

  beforeAll(async () => {
    database = await disposablePostgres(postgresBin!);
    admin = new Pool({ connectionString: database.url });
    vi.stubEnv("DATABASE_URL_POOLED", database.url);
    runtime = listeningDatabase();
  }, 30_000);

  afterAll(async () => {
    await runtime?.end();
    await admin?.end();
    await database?.close();
  });

  beforeEach(async () => {
    vi.stubEnv("DATABASE_URL_POOLED", database.url);
    await admin.query(`TRUNCATE paperaloud_listening.scores, paperaloud_listening.credits,
      paperaloud_listening.sessions, paperaloud_listening.rate_windows, paperaloud_listening.challenges`);
  });

  async function backdate(token: string, age: number, sinceHeartbeat = age) {
    const now = Date.now();
    await admin.query(`UPDATE paperaloud_listening.sessions
      SET issued_ms = $2, last_ms = $3, expires_ms = $3::bigint + 60000 WHERE id = $1`,
    [token.split(".")[0], now - age, now - sinceHeartbeat]);
  }

  const start = (body = {}, address = ip) => post({ action: "start", ...body }, address);
  const beat = (token: string, wall: number, body = {}, address = ip) =>
    post({ action: "heartbeat", token, sequence: 1, wall, media: wall, ...body }, address);
  const total = async () => (await admin.query("SELECT points FROM paperaloud_listening.scores WHERE paper=$1", [paper])).rows[0]?.points ?? null;
  async function playAbstract(token: string, body = {}, address = ip) {
    await backdate(token, 4400, 4400);
    expect((await beat(token, 4000, body, address)).status).toBe("pending");
    await backdate(token, 10_100, 6100);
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
    const { rows: [credit] } = await admin.query("SELECT expires_ms - credited_ms AS window FROM paperaloud_listening.credits");
    expect(credit.window).toBe("86400000");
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
    await admin.query("UPDATE paperaloud_listening.credits SET expires_ms = 0 WHERE mode = 'abstract'");
    const renewed = await start();
    await playAbstract(renewed.token);
    expect((await beat(renewed.token, 10_000, { sequence: 2 })).count).toBe(6);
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
    expect((await admin.query("SELECT count(*) FROM paperaloud_listening.sessions")).rows[0].count).toBe("1");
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

    await admin.query("TRUNCATE paperaloud_listening.sessions, paperaloud_listening.rate_windows");
    await admin.query(`INSERT INTO paperaloud_listening.credits
      SELECT $1, i::text, 'abstract', $2::bigint, $2::bigint + 86400000 FROM generate_series(1, 12) AS i`,
    [visitor, Date.now()]);
    expect((await start()).status).toBe("challenge");
    const automated = await Promise.all(Array.from({ length: 30 }, () => start()));
    expect(automated.some(({ status }) => status === "limited")).toBe(true);
    expect(await total()).toBeNull();
  });
  it("rolls back credit and progress when the score write fails", async () => {
    const current = await start();
    await playAbstract(current.token);
    await admin.query("INSERT INTO paperaloud_listening.scores (paper, points) VALUES ($1, 9007199254740991)", [paper]);
    expect((await beat(current.token, 10_000, { sequence: 2 })).status).toBe("unavailable");
    expect((await admin.query("SELECT count(*) FROM paperaloud_listening.credits")).rows[0].count).toBe("0");
    await admin.query("DELETE FROM paperaloud_listening.scores");
    expect((await beat(current.token, 10_000, { sequence: 2 })).count).toBe(1);
  });

  it("cancels a session and purges expired rows without touching scores", async () => {
    const current = await start();
    expect((await post({ action: "cancel", token: current.token })).status).toBe("closed");
    expect((await beat(current.token, 3000)).status).toBe("expired");
    const stale = await start();
    await backdate(stale.token, 120_000, 120_000);
    await admin.query("UPDATE paperaloud_listening.maintenance SET next_ms=0");
    await admin.query("INSERT INTO paperaloud_listening.scores (paper, points) VALUES ($1, 4)", [paper]);
    await admin.query("SELECT paperaloud_listening.cleanup()");
    expect((await admin.query("SELECT count(*) FROM paperaloud_listening.sessions")).rows[0].count).toBe("0");
    expect(await total()).toBe("4");
  });

  it("imports legacy totals without overwriting new credits and preserves legacy deduplication", async () => {
    const totalKey = `paperaloud:listening:v1:total:${paper}`;
    const creditKey = `paperaloud:listening:v1:visitor:${visitor}:dedup:${paper}:abstract`;
    const redis = async ([command, , , pattern]: string[]) => command === "MGET" ? ["7"]
      : ["0", [pattern.includes(":total:") ? totalKey : creditKey]];
    const ttl = async () => [60000];
    await importLegacyListening(admin, redis, ttl);
    await admin.query("UPDATE paperaloud_listening.scores SET points=points+3");
    await importLegacyListening(admin, redis, ttl);
    expect(await total()).toBe("10");
    expect((await start()).status).toBe("duplicate");
  });

});
