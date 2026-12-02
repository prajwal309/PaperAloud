import { cache } from "react";
import { claimRefresh, deferRefresh, isRefreshDeferred, readStoredSnapshot, ResearchStoreError, saveSnapshot } from "./research-store";
import { parseArxivRss } from "./arxiv-rss";
import type { ListingDates } from "./listing-dates";

export type ResearchTopic =
  | "All Papers"
  | "Exoplanet Atmospheres"
  | "Detection and Characterization"
  | "Planet Formation"
  | "Stellar Astrophysics"
  | "Habitability";

export type Publication = {
  id: string;
  arxivId: string;
  title: string;
  authors: string[];
  firstAuthorAffiliation?: string;
  submitted?: string;
  categories?: string[];
  announceType?: string;
  arxivVersion?: number;
  listingDate?: string;
  announcedAt?: string;
  revisedAt?: string;
  abstract: string;
  topic: ResearchTopic;
  pdfUrl: string;
  absUrl: string;
};

export function classifyTopic(title: string, abstract: string): ResearchTopic {
  const text = `${title} ${abstract}`.toLowerCase();
  if (/atmosphere|spectroscopy|transmission spectrum|emission spectrum/.test(text))
    return "Exoplanet Atmospheres";
  if (/formation|disk|migration|protoplanet/.test(text)) return "Planet Formation";
  if (/habitability|habitable zone|biosignature/.test(text)) return "Habitability";
  if (/stellar|host star|starspots|flare/.test(text)) return "Stellar Astrophysics";
  return "Detection and Characterization";
}

const REQUEST_INTERVAL_MS = 3000;
const MAX_INLINE_DELAY_MS = 12000;
const MAX_ATTEMPTS = 3;
const RSS_URL = "https://rss.arxiv.org/rss/astro-ph.EP";
const ARCHIVE_DAYS = 7;

type Feed = { papers: Publication[]; updatedAt: string };
type ArchiveDay = { date: string; papers: Publication[] };
type Archive = { days: ArchiveDay[]; updatedAt: string };
type StoredFeed = Archive | (Feed & { dates: ListingDates });

function preferVersion(first: Publication, other: Publication): Publication {
  if ((other.arxivVersion ?? 0) <= (first.arxivVersion ?? 0)) return first;
  return {
    ...other,
    listingDate: first.listingDate,
    announcedAt: first.announcedAt,
    announceType: first.announceType,
  };
}

function uniquePapers(papers: Publication[]): Publication[] {
  const byId = new Map<string, Publication>();
  for (const paper of papers) {
    const first = byId.get(paper.arxivId);
    byId.set(paper.arxivId, first ? preferVersion(first, paper) : paper);
  }
  return [...byId.values()];
}

function mergeAnnouncementDays(previous: ArchiveDay[], papers: Publication[]): ArchiveDay[] {
  const byDate = new Map<string, Publication[]>();
  for (const paper of papers) {
    if (!paper.listingDate) continue;
    const day = byDate.get(paper.listingDate);
    if (day) day.push(paper);
    else byDate.set(paper.listingDate, [paper]);
  }
  for (const day of previous) {
    const incoming = byDate.get(day.date);
    byDate.set(day.date, incoming ? [...incoming, ...day.papers] : day.papers);
  }
  const dates = [...byDate.keys()].sort((a, b) => b.localeCompare(a));
  const retained = new Map(dates.slice(0, ARCHIVE_DAYS).map((date) => [date, [] as Publication[]]));
  const unique = uniquePapers(dates.flatMap((date) => byDate.get(date) ?? []));
  for (const paper of unique) {
    if (paper.listingDate) retained.get(paper.listingDate)?.push(paper);
  }
  return [...retained].map(([date, papers]) => ({ date, papers }));
}

function retryAfterMs(header: string | null): number {
  if (!header) return 0;
  if (/^\d+$/.test(header)) {
    const seconds = Number(header);
    return Number.isSafeInteger(seconds * 1000) ? seconds * 1000 : 0;
  }
  const time = Date.parse(header);
  return Number.isNaN(time) ? 0 : Math.max(0, time - Date.now());
}

function userAgent(): string {
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  const website = process.env.PAPERALOUD_SITE_URL ||
    (productionHost ? `https://${productionHost}` : "http://localhost:3000");
  const contact = process.env.PAPERALOUD_ARXIV_CONTACT || "pniraula@mit.edu";
  return `PaperAloud/1.0 (${website}; contact: ${contact})`;
}

class ArxivRefreshError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export function researchErrorDetails(error: unknown) {
  if (error instanceof ResearchStoreError) return { source: "redis", code: error.code, status: error.status };
  if (error instanceof ArxivRefreshError) return { source: "arxiv", message: error.message, status: error.status };
  return { source: "snapshot", message: "Could not read or save the research snapshot" };
}

async function fetchRss(): Promise<string> {
  // Leave time for the bounded Redis operations within the route's 60-second budget.
  const deadline = Date.now() + 34000;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new ArxivRefreshError("arXiv refresh deadline exceeded");

    const response = await fetch(RSS_URL, {
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(10000, remaining)),
      headers: { "User-Agent": userAgent(), Accept: "application/rss+xml" },
    }).catch(() => {
      throw new ArxivRefreshError("arXiv RSS request failed or timed out");
    });
    if (response.ok) return response.text().catch(() => {
      throw new ArxivRefreshError("arXiv RSS response could not be read");
    });

    const retryAfter = retryAfterMs(response.headers.get("retry-after"));
    await response.body?.cancel().catch(() => {});
    console.warn("arxiv.rss.http_error", { status: response.status, attempt: attempt + 1, retryAfterMs: retryAfter });
    const error = new ArxivRefreshError(`arXiv returned ${response.status}`, response.status);
    const transient = response.status === 429 || response.status >= 500;
    const delay = Math.max(retryAfter, REQUEST_INTERVAL_MS * 2 ** attempt);
    if (!transient || attempt + 1 === MAX_ATTEMPTS ||
        delay > MAX_INLINE_DELAY_MS || Date.now() + delay >= deadline) {
      if (retryAfter > 0) await deferRefresh(Math.ceil(retryAfter / 1000));
      throw error;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
  }
  throw new ArxivRefreshError("arXiv retry attempts exhausted");
}

export async function readStoredFeed(): Promise<StoredFeed | null> {
  const stored = await readStoredSnapshot();
  if (!stored) return null;
  let feed: StoredFeed;
  try {
    feed = JSON.parse(stored) as StoredFeed;
  } catch {
    throw new Error("PaperAloud Redis contains an invalid arXiv snapshot");
  }
  if (!feed || typeof feed.updatedAt !== "string" || !Number.isFinite(Date.parse(feed.updatedAt))) {
    throw new Error("PaperAloud Redis contains an invalid arXiv snapshot timestamp");
  }
  const validShape = "days" in feed
    ? Array.isArray(feed.days) && feed.days.every((day) =>
      day && typeof day.date === "string" && Array.isArray(day.papers))
    : Array.isArray(feed.papers) && feed.dates && typeof feed.dates === "object";
  if (!validShape) throw new Error("PaperAloud Redis contains an invalid arXiv snapshot");
  return feed;
}

export async function refreshPublications(): Promise<{ refreshed: false } | { refreshed: true; count: number }> {
  const day = new Date().toISOString().slice(0, 10);
  if (await isRefreshDeferred()) {
    console.info("arxiv.refresh.deferred", { reason: "retry_after" });
    return { refreshed: false };
  }
  if (!(await claimRefresh())) {
    console.info("arxiv.refresh.deferred", { reason: "active_lease" });
    return { refreshed: false };
  }
  // An earlier invocation may have set Retry-After between the first check and lease acquisition.
  if (await isRefreshDeferred()) {
    console.info("arxiv.refresh.deferred", { reason: "retry_after" });
    return { refreshed: false };
  }
  const previous = await readStoredFeed();
  if (previous && new Date(previous.updatedAt).toISOString().startsWith(day)) return { refreshed: false };

  const xml = await fetchRss();
  let papers;
  try {
    papers = parseArxivRss(xml);
  } catch {
    throw new ArxivRefreshError("arXiv returned malformed RSS");
  }
  const received = papers.map((paper) => ({ ...paper, topic: classifyTopic(paper.title, paper.abstract) }));
  if (!received.length) {
    console.info("arxiv.refresh.empty_feed");
    return { refreshed: false };
  }

  const days = mergeAnnouncementDays(previous && "days" in previous ? previous.days : [], received);
  await saveSnapshot(JSON.stringify({ days, updatedAt: new Date().toISOString() }));
  return { refreshed: true, count: days.reduce((count, day) => count + day.papers.length, 0) };
}

const readSnapshot = cache(async (): Promise<Feed & { dates: ListingDates }> => {
  const stored = await readStoredFeed();
  if (!stored) throw new Error("PaperAloud has no successful arXiv snapshot yet");
  // Keep serving the previous deployment's snapshot until the first successful RSS refresh.
  if (!("days" in stored)) return stored;
  const papers = stored.days.flatMap((day) => day.papers);
  const dates = Object.fromEntries(papers.flatMap((paper) =>
    paper.listingDate ? [[paper.arxivId, paper.listingDate]] : []));
  return { papers, dates, updatedAt: stored.updatedAt };
});

export async function fetchListingDates(): Promise<ListingDates> {
  return (await readSnapshot()).dates;
}

export async function fetchPublications(maxResults?: number): Promise<Feed> {
  const { papers, updatedAt } = await readSnapshot();
  return { papers: maxResults === undefined ? papers : papers.slice(0, maxResults), updatedAt };
}

export async function fetchPublication(id: string): Promise<Publication | null> {
  const { papers } = await readSnapshot();
  return papers.find((paper) => paper.arxivId === id || paper.id === id) ?? null;
}
