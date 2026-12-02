import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const SNAPSHOT_KEY = "paperaloud:arxiv:v1:snapshot";
const RETRY_KEY = "paperaloud:arxiv:v1:retry-after";
const CLAIM_TTL_SECONDS = 172800;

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
  if (!url?.startsWith("https://") || !token) throw new Error("PaperAloud Redis is not configured");

  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`PaperAloud Redis returned HTTP ${response.status}`);
  const { result, error } = await response.json();
  if (error || (result !== null && typeof result !== "string")) {
    throw new Error(`PaperAloud Redis ${command[0]} failed`);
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

export async function claimRefresh(day: string): Promise<boolean> {
  if (localCacheEnabled()) {
    await mkdir(localPath(""), { recursive: true });
    try {
      await writeFile(localPath(`refresh-${day}`), "", { flag: "wx" });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    }
  }
  const result = await redis(["SET", `paperaloud:arxiv:v1:refresh:${day}`, "1", "NX", "EX", CLAIM_TTL_SECONDS]);
  if (result !== null && result !== "OK") throw new Error("PaperAloud Redis did not acknowledge the refresh claim");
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
