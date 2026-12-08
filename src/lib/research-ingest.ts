import { fetchArxiv } from "./arxiv-client";
import { parseArxivAtom } from "./arxiv-atom";
import { articleId, parseArxivRss } from "./arxiv-rss";
import { parseRecentListing } from "./listing-dates";
import { classifyTopic, type Publication } from "./publication";

const rssUrl = "https://rss.arxiv.org/rss/astro-ph.EP";
const atomUrl = "https://export.arxiv.org/api/query";
const listingUrl = "https://arxiv.org/list/astro-ph.EP/recent?show=500";
const atomLimit = 250;

function date(value?: string) {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}

export type FeedOptions = { pages?: number; ids?: string[]; scheduled?: boolean };

export async function collectResearch(options: FeedOptions = {}): Promise<Publication[]> {
  const papers = new Map<string, Omit<Publication, "topic">>();
  const latest = new Map<string, Omit<Publication, "topic">>();
  function matching(candidate: Omit<Publication, "topic">) {
    const id = candidate.arxivId.toLowerCase();
    return candidate.arxivVersion === undefined ? latest.get(id) : papers.get(`${id}:${candidate.arxivVersion}`);
  }
  function collect(candidate: Omit<Publication, "topic">) {
    const id = candidate.arxivId.toLowerCase();
    if (!candidate.title.trim() || !candidate.abstract.trim()) return;
    const key = `${id}:${candidate.arxivVersion ?? 0}`;
    const existing = papers.get(key);
    const versionedId = candidate.arxivVersion ? `${id}v${candidate.arxivVersion}` : id;
    const merged = {
      ...existing,
      ...candidate,
      id,
      arxivId: id,
      authors: candidate.authors.length ? candidate.authors : existing?.authors ?? [],
      categories: candidate.categories?.length ? candidate.categories : existing?.categories,
      submitted: date(candidate.submitted) ?? existing?.submitted,
      revisedAt: date(candidate.revisedAt) ?? existing?.revisedAt,
      firstAuthorAffiliation: candidate.firstAuthorAffiliation ?? existing?.firstAuthorAffiliation,
      absUrl: `https://arxiv.org/abs/${versionedId}`,
      pdfUrl: `https://arxiv.org/pdf/${versionedId}`,
    };
    papers.set(key, merged);
    if ((latest.get(id)?.arxivVersion ?? 0) <= (merged.arxivVersion ?? 0)) latest.set(id, merged);
  }

  async function atom(params: Record<string, string>) {
    const results = await fetchArxiv(`${atomUrl}?${new URLSearchParams(params)}`, "application/atom+xml", parseArxivAtom);
    return results;
  }

  if (options.ids?.length) {
    const ids = [...new Set(options.ids)];
    for (const id of ids) {
      if (articleId(id)?.[0] !== id) throw new Error("Invalid requested arXiv ID");
    }
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const results = await atom({ id_list: batch.join(","), max_results: String(batch.length) });
      for (const result of results) collect(result);
      for (const id of batch) {
        const match = articleId(id)!;
        if (!results.some((paper) => paper.arxivId.toLowerCase() === match[1].toLowerCase() &&
          (!match[2] || paper.arxivVersion === Number(match[2])))) throw new Error("Requested arXiv metadata was incomplete");
      }
    }
  } else {
    const rss = await fetchArxiv(rssUrl, "application/rss+xml", parseArxivRss);
    if (!rss.length && options.scheduled) return [];
    for (let i = 0; i < (options.pages ?? 1); i++) {
      const results = await atom({
        search_query: "cat:astro-ph.EP", start: String(i * atomLimit), max_results: String(atomLimit),
        sortBy: "lastUpdatedDate", sortOrder: "descending",
      });
      if (!results.length && i === 0) throw new Error("No valid arXiv Atom metadata");
      for (const result of results) collect(result);
      if (results.length < atomLimit) break;
    }

    // Cross-lists and replacements can be missing from the rolling Atom query.
    const missing = [...new Set(rss.filter((paper) => !matching(paper))
      .map(({ arxivId, arxivVersion }) => arxivVersion ? `${arxivId}v${arxivVersion}` : arxivId))];
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      const results = await atom({ id_list: batch.join(","), max_results: String(batch.length) });
      for (const result of results) collect(result);
      if (batch.some((id) => {
        const [, canonical, version] = articleId(id)!;
        return !results.some((paper) => paper.arxivId.toLowerCase() === canonical.toLowerCase() &&
          (!version || paper.arxivVersion === Number(version)));
      })) throw new Error("arXiv announcement enrichment was incomplete");
    }

    // Add authoritative listing days during backfill without assigning the
    // current announcement to a revision that wasn't in the RSS.
    if (!options.scheduled) {
      const dates = await fetchArxiv(listingUrl, "text/html", parseRecentListing).catch(() => undefined);
      if (dates) {
        for (const [id, paper] of latest) {
          if (dates[id]) paper.listingDate = dates[id];
        }
      }
    }

    for (const paper of rss) {
      const stored = matching(paper);
      // Atom has structured authors and metadata. Only add RSS announcement fields
      // once we have the same revision, so an older RSS cannot regress content.
      if (stored) Object.assign(stored, {
        listingDate: paper.listingDate,
        announcedAt: paper.announcedAt,
        announceType: paper.announceType,
      });
      else collect(paper);
    }
  }

  if (!papers.size) throw new Error("No valid arXiv papers to publish");
  return [...papers.values()].map((paper) => ({ ...paper, topic: classifyTopic(paper.title, paper.abstract) }));
}

type FeedWriter = Pick<import("pg").Client, "query">;

export async function updateResearchFeed(database: FeedWriter, options?: FeedOptions) {
  const observedAt = new Date().toISOString();
  const papers = await collectResearch(options);
  if (!papers.length) return { examined: 0, changed: 0 };
  const { rows: [{ changed }] } = await database.query<{ changed: number }>(
    "SELECT paperaloud_research.publish($1::jsonb, $2::timestamptz) AS changed",
    [JSON.stringify(papers), observedAt],
  );
  return { examined: papers.length, changed };
}
