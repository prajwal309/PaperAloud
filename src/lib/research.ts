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
  submitted: string;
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

export async function fetchPublications(maxResults = 50): Promise<{ papers: Publication[]; updatedAt: string }> {
  const url =
    `https://export.arxiv.org/api/query?search_query=cat:astro-ph.EP` +
    `&start=0&max_results=${maxResults}&sortBy=submittedDate&sortOrder=descending`;
  const response = await fetch(url, {
    next: { revalidate: 3600 },
    headers: { "User-Agent": "PaperAloud/1.0 (academic research reader)" },
  });

  if (!response.ok) throw new Error(`arXiv returned ${response.status}`);

  const xml = await response.text();
  const entries = xml.match(/<entry[\s\S]*?<\/entry>/g) ?? [];
  const papers = entries.map((entry) => {
    const absUrl = (entry.match(/<id>([\s\S]*?)<\/id>/)?.[1] ?? "").trim();
    const arxivId = absUrl.replace(/^https?:\/\/arxiv\.org\/abs\//, "").replace(/v\d+$/, "");
    const title = getTag(entry, "title");
    const abstract = getTag(entry, "summary");
    const submitted = getTag(entry, "published");
    const authors = [...entry.matchAll(/<author[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g)].map(
      (match) => decoder(match[1]),
    );

    return {
      id: arxivId,
      arxivId,
      title,
      authors,
      submitted,
      abstract,
      topic: classifyTopic(title, abstract),
      pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
      absUrl: absUrl || `https://arxiv.org/abs/${arxivId}`,
    };
  });

  const feedDate = response.headers.get("date");
  return {
    papers,
    updatedAt: feedDate ? new Date(feedDate).toISOString() : (papers[0]?.submitted ?? "1970-01-01T00:00:00.000Z"),
  };
}

export async function fetchPublication(id: string): Promise<Publication | null> {
  const { papers } = await fetchPublications(100);
  return papers.find((paper) => paper.arxivId === id || paper.id === id) ?? null;
}
