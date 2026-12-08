import { cache } from "react";
import { cachedArxiv } from "./arxiv-cache";
import { parseArxivAtom } from "./arxiv-atom";
import { articleId, parseArxivRss } from "./arxiv-rss";
import { parseRecentListing, type ListingDates } from "./listing-dates";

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

const RSS_URL = "https://rss.arxiv.org/rss/astro-ph.EP";
const LISTING_URL = "https://arxiv.org/list/astro-ph.EP/recent?show=500";
const ATOM_URL = "https://export.arxiv.org/api/query";
const HISTORY_URL = `${ATOM_URL}?search_query=cat%3Aastro-ph.EP&max_results=250&sortBy=submittedDate&sortOrder=descending`;

const readRss = cachedArxiv("recent-rss", "application/rss+xml", (xml) => {
  const papers = parseArxivRss(xml);
  if (!papers.length) throw new Error("No arXiv announcements");
  return { papers, updatedAt: new Date().toISOString() };
});
const readListing = cachedArxiv("listing-dates", "text/html", parseRecentListing);
const readHistory = cachedArxiv("history", "application/atom+xml", (xml) => {
  const papers = parseArxivAtom(xml);
  if (!papers.length) throw new Error("No historical arXiv papers");
  return { papers, updatedAt: new Date().toISOString() };
});
const lookupPaper = cachedArxiv("paper", "application/atom+xml", parseArxivAtom);
const readMissingAnnouncements = cachedArxiv("missing-announcements", "application/atom+xml", (xml) => {
  const papers = parseArxivAtom(xml);
  if (!papers.length) throw new Error("No additional arXiv announcements");
  return { papers, updatedAt: new Date().toISOString() };
});

function withTopic(paper: Omit<Publication, "topic">): Publication {
  return { ...paper, topic: classifyTopic(paper.title, paper.abstract) };
}

const readAnnouncements = cache(async () => {
  const [rss, listing] = await Promise.allSettled([readRss(RSS_URL), readListing(LISTING_URL)]);
  const recent = rss.status === "fulfilled" ? rss.value : undefined;
  const dates: ListingDates = listing.status === "fulfilled" ? { ...listing.value } : {};
  for (const paper of recent?.papers ?? []) {
    if (!dates[paper.arxivId] || paper.listingDate > dates[paper.arxivId]) dates[paper.arxivId] = paper.listingDate;
  }
  return { recent, dates };
});

const readFeed = cache(async () => {
  const [{ recent, dates }, history] = await Promise.all([
    readAnnouncements(), readHistory(HISTORY_URL).catch(() => undefined),
  ]);
  const byId = new Map(history?.papers.map((paper) => [paper.arxivId, paper]));
  for (const paper of recent?.papers ?? []) {
    const prior = byId.get(paper.arxivId);
    const metadata = prior && (prior.arxivVersion ?? 0) > (paper.arxivVersion ?? 0) ? prior : paper;
    byId.set(paper.arxivId, { ...prior, ...metadata, announceType: paper.announceType, announcedAt: paper.announcedAt });
  }

  // Replacements and cross-lists can have old submission dates outside the category query.
  const missing = Object.keys(dates).filter((id) => !byId.has(id)).slice(0, 250).sort();
  let additionalUpdatedAt: string | undefined;
  if (missing.length) {
    const params = new URLSearchParams({ id_list: missing.join(","), max_results: String(missing.length) });
    const batch = await readMissingAnnouncements(`${ATOM_URL}?${params}`).catch(() => undefined);
    for (const paper of batch?.papers ?? []) byId.set(paper.arxivId, paper);
    additionalUpdatedAt = batch?.updatedAt;
  }

  // Preserve announcement order within a date. Older Atom-only entries retain submission order.
  const order = [...new Set([...(recent?.papers.map((paper) => paper.arxivId) ?? []), ...Object.keys(dates), ...byId.keys()])];
  const papers = order.flatMap((id) => {
    const paper = byId.get(id);
    return paper ? [withTopic({ ...paper, listingDate: dates[id] })] : [];
  }).sort((a, b) => (b.listingDate ?? b.submitted ?? "").slice(0, 10)
    .localeCompare((a.listingDate ?? a.submitted ?? "").slice(0, 10)));

  return { papers, dates, updatedAt: recent?.updatedAt ?? history?.updatedAt ?? additionalUpdatedAt };
});

export async function fetchListingDates(): Promise<ListingDates> {
  const { dates } = await readAnnouncements();
  if (!Object.keys(dates).length) throw new Error("arXiv listing dates are unavailable");
  return dates;
}

export async function fetchPublications(maxResults?: number) {
  const { papers, updatedAt } = await readFeed();
  if (!updatedAt) throw new Error("arXiv research feed is unavailable");
  return { papers: maxResults === undefined ? papers : papers.slice(0, maxResults), updatedAt };
}

export const fetchPublication = cache(async (requestedId: string): Promise<Publication | null> => {
  const match = articleId(requestedId);
  if (!match || match[0] !== requestedId) return null;
  const [, id, version] = match;
  const { papers, dates } = await readFeed();
  const paper = papers.find((entry) => entry.arxivId === id && (!version || entry.arxivVersion === Number(version)));
  if (paper) return paper;

  const results = await lookupPaper(`${ATOM_URL}?id_list=${encodeURIComponent(requestedId)}&max_results=1`);
  const result = results.find((entry) => entry.arxivId === id && (!version || entry.arxivVersion === Number(version)));
  return result ? withTopic({ ...result, listingDate: dates[id] }) : null;
});
