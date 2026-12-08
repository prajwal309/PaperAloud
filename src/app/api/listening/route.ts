import { randomBytes } from "node:crypto";
import { makeListeningChallenge, verifyListeningChallenge } from "../../../lib/listening/challenge";
import { equalMac, listeningIdentity, listeningMac } from "../../../lib/listening/identity";
import { listeningModes, normalizeListeningPaper } from "../../../lib/listening/policy";
import { listeningConfigured, listeningPrefix, listeningRedis, listeningTotalKey } from "../../../lib/listening/store";
import { listeningTransaction } from "../../../lib/listening/transaction";


type Mode = keyof typeof listeningModes;
const status = (value: string, code = 200) => json({ status: value }, code);
const json = (value: object, code = 200) =>
  Response.json(value, { status: code, headers: { "Cache-Control": "no-store" } });

function modeOf(value: unknown): Mode | null {
  return typeof value === "string" && Object.hasOwn(listeningModes, value) ? value as Mode : null;
}

async function bodyOf(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type") !== "application/json" || !request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(2048);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > bytes.length) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, size);
      size += value.length;
    }
    const value = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function transact(operation: string, visitor: string, paper: string, mode: Mode, id: string,
  args: (number | string)[], challengeId = id) {
  const visitorKey = `${listeningPrefix}visitor:${visitor}:`;
  const keys = [
    `${visitorKey}session:${id}`,
    `${visitorKey}active`,
    `${visitorKey}rate:${operation}`,
    `${visitorKey}votes`,
    `${visitorKey}dedup:${paper}:${mode}`,
    listeningTotalKey(paper),
    `${visitorKey}challenge:${challengeId}`,
  ];
  const result = await listeningRedis(["EVAL", listeningTransaction, keys.length, ...keys, operation, id, ...args]);
  if (!Array.isArray(result) || typeof result[0] !== "string") throw new Error("Invalid listening transaction result");
  return result[0];
}

export async function GET(request: Request) {
  const paper = normalizeListeningPaper(new URL(request.url).searchParams.get("paper"));
  if (!paper) return status("invalid", 400);
  if (!listeningConfigured()) return status("unavailable", 503);
  try {
    const count = Number(await listeningRedis(["GET", listeningTotalKey(paper)]));
    if (!Number.isSafeInteger(count) || count < 0) return status("unavailable", 503);
    return json({ count });
  } catch {
    return status("unavailable", 503);
  }
}

export async function POST(request: Request) {
  const secret = process.env.PAPERALOUD_LISTENING_SECRET;
  if (!secret || secret.length < 32 || !listeningConfigured()) return status("unavailable", 503);
  const visitor = listeningIdentity(request, secret);
  if (!visitor) return status("unavailable", 503);
  const body = await bodyOf(request);
  const paper = normalizeListeningPaper(body?.paper);
  const mode = modeOf(body?.mode);
  if (!body || !paper || !mode) return status("invalid", 400);

  try {
    if (body.action === "start") {
      const challenge = verifyListeningChallenge(secret, visitor, body.challengeToken, body.answer);
      const id = randomBytes(16).toString("hex");
      const outcome = await transact("start", visitor, paper, mode, id,
        [challenge ? 1 : 0, challenge?.correct ? 1 : 0], challenge?.id);
      if (outcome === "challenge") return json({ status: outcome, ...makeListeningChallenge(secret, visitor) }, 429);
      if (outcome !== "started") return status(outcome, outcome === "limited" ? 429 : 200);
      const payload = `${id}.${Date.now() + 900_000}`;
      const signature = listeningMac(secret, "session", `${visitor}:${paper}:${mode}:${payload}`);
      return json({ status: "started", token: `${payload}.${signature}` });
    }

    if (body.action !== "heartbeat" && body.action !== "cancel") return status("invalid", 400);
    const match = typeof body.token === "string" && /^([a-f0-9]{32})\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(body.token);
    if (!match || Number(match[2]) <= Date.now()) return status("expired", 403);
    const expected = listeningMac(secret, "session", `${visitor}:${paper}:${mode}:${match[1]}.${match[2]}`);
    if (!equalMac(match[3], expected)) return status("invalid", 403);
    if (body.action === "cancel") return status(await transact("cancel", visitor, paper, mode, match[1], []));

    const { sequence, wall, media, duration = 0 } = body;
    if (!isInteger(sequence, 1, 1000) || !isInteger(wall, 1, 900_000) ||
      !isInteger(media, 1, 1_800_000) || !isInteger(duration, 0, 60_000)) return status("invalid", 400);
    const { milliseconds, weight } = listeningModes[mode];
    const outcome = await transact("heartbeat", visitor, paper, mode, match[1],
      [sequence, wall, media, duration, milliseconds, weight]);
    if (outcome === "unavailable") return status(outcome, 503);
    const code = outcome === "limited" ? 429 : ["invalid", "expired", "replay"].includes(outcome) ? 409 : 200;
    return status(outcome, code);
  } catch {
    return status("unavailable", 503);
  }
}

function isInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
