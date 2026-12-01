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
  submitted: string;
  listingDate?: string;
  announcedAt?: string;
  revisedAt?: string;
  abstract: string;
  topic: ResearchTopic;
  pdfUrl: string;
  absUrl: string;
};

const decoder = (value: string) =>
  value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

const getTag = (entry: string, name: string) => {
  const match = entry.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`));
  return match ? decoder(match[1]) : "";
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

export async function fetchListingDates(): Promise<ListingDates> {
  const response = await fetch("https://arxiv.org/list/astro-ph.EP/recent?show=2000", {
    next: { revalidate: 300 },
    headers: { "User-Agent": "PaperAloud/1.0 (academic research reader)" },
  });
  if (!response.ok) throw new Error(`arXiv listing returned ${response.status}`);
  return parseRecentListing(await response.text());
}

function parsePublications(xml: string, dates: ListingDates): Publication[] {
  const entries = xml.match(/<entry[\s\S]*?<\/entry>/g) ?? [];
  return entries.map((entry) => {
    const absUrl = (entry.match(/<id>([\s\S]*?)<\/id>/)?.[1] ?? "").trim();
    const arxivId = absUrl.replace(/^https?:\/\/arxiv\.org\/abs\//, "").replace(/v\d+$/, "");
    const title = getTag(entry, "title");
    const abstract = getTag(entry, "summary");
    const submitted = getTag(entry, "published");
    const authorEntries = [...entry.matchAll(/<author(?:\s[^>]*)?>([\s\S]*?)<\/author>/g)];
    const authors = authorEntries.map((match) => getTag(match[1], "name")).filter(Boolean);
    const firstAuthorAffiliation = authorEntries[0] ? getTag(authorEntries[0][1], "arxiv:affiliation") : "";

    return {
      id: arxivId,
      arxivId,
      title,
      authors,
      firstAuthorAffiliation: firstAuthorAffiliation || undefined,
      submitted,
      listingDate: dates[arxivId],
      revisedAt: getTag(entry, "updated") || undefined,
      abstract,
      topic: classifyTopic(title, abstract),
      pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
      absUrl: absUrl || `https://arxiv.org/abs/${arxivId}`,
    };
  });
}

async function fetchArxiv(url: string): Promise<Response> {
  const response = await fetch(url, {
    next: { revalidate: 300 },
    headers: { "User-Agent": "PaperAloud/1.0 (academic research reader)" },
  });
  if (!response.ok) throw new Error(`arXiv returned ${response.status}`);
  return response;
}

export async function fetchPublications(maxResults = 50): Promise<{ papers: Publication[]; updatedAt: string }> {
  const url =
    `https://export.arxiv.org/api/query?search_query=cat:astro-ph.EP` +
    `&start=0&max_results=${Math.max(100, maxResults)}&sortBy=submittedDate&sortOrder=descending`;
  const [response, dates] = await Promise.all([fetchArxiv(url), fetchListingDates()]);
  const papers = parsePublications(await response.text(), dates);
  const present = new Set(papers.map((paper) => paper.id));
  const missing = Object.keys(dates).slice(0, maxResults).filter((id) => !present.has(id));
  if (missing.length) {
    const batch = await fetchArxiv(
      `https://export.arxiv.org/api/query?id_list=${missing.join(",")}&max_results=${missing.length}`,
    );
    papers.push(...parsePublications(await batch.text(), dates));
  }

  const listingOrder = new Map(Object.keys(dates).map((id, index) => [id, index]));
  papers.sort((a, b) => (listingOrder.get(a.id) ?? Infinity) - (listingOrder.get(b.id) ?? Infinity));

  const feedDate = response.headers.get("date");
  return {
    papers: papers.slice(0, maxResults),
    updatedAt: feedDate && !Number.isNaN(Date.parse(feedDate)) ? new Date(feedDate).toISOString() : new Date().toISOString(),
  };
}

export async function fetchPublication(id: string): Promise<Publication | null> {
  const { papers } = await fetchPublications(100);
  return papers.find((paper) => paper.arxivId === id || paper.id === id) ?? null;
}

