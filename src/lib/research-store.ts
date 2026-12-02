import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const SNAPSHOT_KEY = "paperaloud:arxiv:v1:snapshot";
const RETRY_KEY = "paperaloud:arxiv:v1:retry-after";
const LEASE_KEY = "paperaloud:arxiv:v1:refresh-lease";
// Outlasts the refresh route's 60-second execution budget, including a killed invocation.
const LEASE_SECONDS = 65;

export class ResearchStoreError extends Error {
  constructor(readonly code: "not_configured" | "unavailable" | "http_error" | "command_failed", readonly status?: number) {
    super(code === "not_configured" ? "PaperAloud Redis is not configured" : "PaperAloud Redis request failed");
  }
}

export function redisConfigured(): boolean {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  return Boolean(url?.startsWith("https://") && process.env.UPSTASH_REDIS_REST_TOKEN);
}

function localCacheEnabled(): boolean {
  return process.env.NODE_ENV === "development" && !process.env.VERCEL &&
    !process.env.UPSTASH_REDIS_REST_URL && !process.env.UPSTASH_REDIS_REST_TOKEN;
}

function localPath(name: string): string {
  return join(process.cwd(), ".cache", "paperaloud-arxiv", name);
}

async function readLocal(name: string): Promise<string | null> {
  try {
    return await readFile(localPath(name), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeLocal(name: string, value: string): Promise<void> {
  await mkdir(localPath(""), { recursive: true });
  const temporary = localPath(randomUUID());
  try {
    await writeFile(temporary, value);
    await rename(temporary, localPath(name));
  } finally {
    await rm(temporary, { force: true });
  }
}

async function redis(command: (string | number)[]): Promise<string | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token || !redisConfigured()) throw new ResearchStoreError("not_configured");

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new ResearchStoreError("unavailable");
  }
  if (!response.ok) throw new ResearchStoreError("http_error", response.status);
  const data = await response.json().catch(() => null);
  const result = data?.result;
  if (data?.error || (result !== null && typeof result !== "string")) {
    throw new ResearchStoreError("command_failed");
  }
  return result;
}

export function readStoredSnapshot(): Promise<string | null> {
  if (localCacheEnabled()) return readLocal("snapshot.json");
  return redis(["GET", SNAPSHOT_KEY]);
}

export async function isRefreshDeferred(): Promise<boolean> {
  if (localCacheEnabled()) return Number(await readLocal("retry-after")) > Date.now();
  return (await redis(["GET", RETRY_KEY])) !== null;
}

export async function deferRefresh(seconds: number): Promise<void> {
  if (localCacheEnabled()) {
    await writeLocal("retry-after", String(Date.now() + seconds * 1000));
    return;
  }
  if (await redis(["SET", RETRY_KEY, "1", "EX", seconds]) !== "OK") {
    throw new Error("PaperAloud Redis did not acknowledge Retry-After");
  }
}

let localLeaseUntil = 0;

export async function claimRefresh(): Promise<boolean> {
  if (localCacheEnabled()) {
    if (localLeaseUntil > Date.now()) return false;
    localLeaseUntil = Date.now() + LEASE_SECONDS * 1000;
    return true;
  }
  const result = await redis(["SET", LEASE_KEY, "1", "NX", "EX", LEASE_SECONDS]);
  if (result !== null && result !== "OK") throw new ResearchStoreError("command_failed");
  return result === "OK";
}

export async function saveSnapshot(snapshot: string): Promise<void> {
  if (localCacheEnabled()) {
    await writeLocal("snapshot.json", snapshot);
    return;
  }
  if (await redis(["SET", SNAPSHOT_KEY, snapshot]) !== "OK") {
    throw new Error("PaperAloud Redis did not acknowledge the snapshot");
  }
}
