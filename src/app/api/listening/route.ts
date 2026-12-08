import { createHmac, randomBytes } from "node:crypto";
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
  return { outcome: result[0], reason: typeof result[1] === "string" ? result[1] : undefined, value: result[2] };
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

// Aggregate rejection reasons only. Never attach request bodies, tokens,
// visitor identifiers, network addresses, Redis keys, or exception messages.
const loggedAt = new Map<string, number>();

function reportRejection(action: string, reason: string) {
  const now = Date.now();
  const key = `${action}:${reason}`;
  if (now - (loggedAt.get(key) ?? 0) < 30_000) return;
  loggedAt.set(key, now);
  console.warn("listening.rejected", { action, reason });
}

function reject(action: string, reason: string, outcome: string, code: number) {
  reportRejection(action, reason);
  return status(outcome, code);
}

export async function POST(request: Request) {
  const secret = process.env.PAPERALOUD_LISTENING_SECRET;
  if (!secret || secret.length < 32) return reject("setup", "secret_missing_or_short", "unavailable", 503);
  if (!listeningConfigured()) return reject("setup", "redis_not_configured", "unavailable", 503);
  const visitor = listeningIdentity(request, secret);
  if (!visitor) return reject("setup", "trusted_ip_unavailable", "unavailable", 503);
  const body = await bodyOf(request);
  const paper = normalizeListeningPaper(body?.paper);
  const mode = modeOf(body?.mode);
  const action = body?.action;
  if (!body || !paper || !mode || (action !== "start" && action !== "heartbeat" && action !== "cancel")) {
    return reject("request", "invalid_body", "invalid", 400);
  }

  try {
    if (action === "start") {
      const challenge = verifyListeningChallenge(secret, visitor, body.challengeToken, body.answer);
      const requestId = body.requestId;
      if (requestId !== undefined && (typeof requestId !== "string" || !/^[a-f0-9-]{36}$/.test(requestId))) {
        return reject(action, "invalid_request_id", "invalid", 400);
      }
      const id = requestId
        ? createHmac("sha256", secret).update(`start:${visitor}:${paper}:${mode}:${requestId}`).digest("hex").slice(0, 32)
        : randomBytes(16).toString("hex");
      const { outcome, reason, value } = await transact(action, visitor, paper, mode, id,
        [challenge ? 1 : 0, challenge?.correct ? 1 : 0], challenge?.id);
      if (reason) reportRejection(action, reason);
      if (outcome === "challenge") return json({ status: outcome, ...makeListeningChallenge(secret, visitor) }, 429);
      if (outcome === "duplicate") return json({ status: outcome, count: Number(value) });
      if (outcome !== "started") return status(outcome, outcome === "limited" ? 429 : 200);
      const payload = `${id}.${value}`;
      const signature = listeningMac(secret, "session", `${visitor}:${paper}:${mode}:${payload}`);
      return json({ status: "started", token: `${payload}.${signature}` });
    }

    const match = typeof body.token === "string" && /^([a-f0-9]{32})\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(body.token);
    if (!match || Number(match[2]) <= Date.now()) return reject(action, "token_missing_or_expired", "expired", 403);
    const expected = listeningMac(secret, "session", `${visitor}:${paper}:${mode}:${match[1]}.${match[2]}`);
    if (!equalMac(match[3], expected)) return reject(action, "token_signature", "invalid", 403);
    if (action === "cancel") return status((await transact(action, visitor, paper, mode, match[1], [match[2]])).outcome);

    const { sequence, wall, media, duration = 0 } = body;
    if (!isInteger(sequence, 1, 1000) || !isInteger(wall, 1, 900_000) ||
      !isInteger(media, 1, 1_800_000) || !isInteger(duration, 0, 60_000)) {
      return reject(action, "invalid_progress_fields", "invalid", 400);
    }
    const { milliseconds, weight } = listeningModes[mode];
    const { outcome, reason, value } = await transact(action, visitor, paper, mode, match[1],
      [match[2], sequence, wall, media, duration, milliseconds, weight]);
    if (reason) reportRejection(action, reason);
    if (outcome === "counted" || outcome === "duplicate") return json({ status: outcome, count: Number(value) });
    if (outcome === "unavailable") return status(outcome, 503);
    const code = outcome === "limited" ? 429 : ["invalid", "expired", "replay"].includes(outcome) ? 409 : 200;
    return status(outcome, code);
  } catch {
    return reject(action, "redis_request_failed", "unavailable", 503);
  }
}

function isInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
