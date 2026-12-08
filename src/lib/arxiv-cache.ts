import { unstable_cache } from "next/cache";

export const ARXIV_REVALIDATE_SECONDS = 3600;
const REQUEST_INTERVAL_MS = 3000;

let tail = Promise.resolve();
let nextRequestAt = 0;
const retryUntil = new Map<string, number>();
const inFlight = new Map<string, Promise<unknown>>();

function retryAfterMs(header: string | null) {
  if (!header) return 0;
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isSafeInteger(delay) ? Math.max(0, delay) : 0;
}

function userAgent() {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  const site = process.env.PAPERALOUD_SITE_URL || (host ? `https://${host}` : "http://localhost:3000");
  const contact = process.env.PAPERALOUD_ARXIV_CONTACT || "pniraula@mit.edu";
  return `PaperAloud/1.0 (${site}; contact: ${contact})`;
}

async function fetchArxiv<T>(url: string, accept: string, parse: (body: string) => T): Promise<T> {
  const origin = new URL(url).origin;
  const request = tail.then(async () => {
    // Healthy sources can still respond while another origin asks us to pause.
    if ((retryUntil.get(origin) ?? 0) > Date.now()) throw new Error("arXiv request deferred during upstream backoff");
    const delay = nextRequestAt - Date.now();
    if (delay > 0) await new Promise<void>((resolve) => setTimeout(resolve, delay));
    nextRequestAt = Date.now() + REQUEST_INTERVAL_MS;

    let response: Response;
    try {
      response = await fetch(url, {
        cache: "no-store",
        redirect: "error",
        headers: { Accept: accept, "User-Agent": userAgent() },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      retryUntil.set(origin, Date.now() + 30_000);
      throw new Error("arXiv request failed or timed out");
    }
    if (!response.ok) {
      const retry = retryAfterMs(response.headers.get("retry-after"));
      retryUntil.set(origin, Date.now() + Math.max(30_000, retry));
      await response.body?.cancel().catch(() => {});
      console.warn("arxiv.upstream.http_error", { origin, status: response.status, retryAfterMs: retry });
      throw new Error(`arXiv returned HTTP ${response.status}`);
    }

    try {
      return parse(await response.text());
    } catch {
      retryUntil.set(origin, Date.now() + 30_000);
      throw new Error("arXiv response could not be read or validated");
    }
  });
  // arXiv shares the one-connection, three-second limit across its legacy APIs.
  tail = request.then(() => {}, () => {});
  return request;
}

export function cachedArxiv<T>(name: string, accept: string, parse: (body: string) => T) {
  // The Data Cache keeps validated values across requests and deployments.
  // Throw on errors so a failed refresh cannot replace a successful entry.
  return unstable_cache(async (url: string) => {
    const key = `${name}:${url}`;
    const pending = inFlight.get(key) as Promise<T> | undefined;
    if (pending) return pending;
    const request = fetchArxiv(url, accept, parse);
    inFlight.set(key, request);
    try {
      return await request;
    } finally {
      inFlight.delete(key);
    }
  }, ["paperaloud-arxiv-v2", name], { revalidate: ARXIV_REVALIDATE_SECONDS });
}
