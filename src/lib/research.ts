import { cache } from "react";
import { connection } from "next/server";
import { articleId } from "./arxiv-rss";
import type { ListingDates } from "./listing-dates";
import { postgresDatabase } from "./postgres";
import type { Publication } from "./publication";

export { classifyTopic } from "./publication";
export type { Publication, ResearchTopic } from "./publication";

type PaperRow = {
  metadata: Publication;
  announcement_date: string | null;
  submitted_at: Date | null;
};

function publication(row: PaperRow): Publication {
  return {
    ...row.metadata,
    listingDate: row.announcement_date ?? undefined,
    submitted: row.submitted_at?.toISOString(),
  };
}

// Limit the initial catalog payload while retaining older papers and revisions
// for their permanent publication and reading URLs.
const discoverLimit = 500;

export async function fetchPublications(maxResults = discoverLimit) {
  await connection();
  const { rows } = await postgresDatabase().query<PaperRow & { updated_at: Date; points: string | null }>(`
    SELECT recent.metadata, recent.announcement_date::text, recent.submitted_at,
      state.updated_at, score.points
    FROM paperaloud_research.feed_state AS state
    CROSS JOIN (
      SELECT * FROM (
        SELECT DISTINCT ON (arxiv_id) arxiv_id, metadata, announcement_date, submitted_at
        FROM paperaloud_research.versions
        ORDER BY arxiv_id DESC, version DESC
      ) AS latest
      ORDER BY coalesce(announcement_date, (submitted_at AT TIME ZONE 'UTC')::date) DESC NULLS LAST,
        submitted_at DESC NULLS LAST, arxiv_id DESC
      LIMIT $1
    ) AS recent
    LEFT JOIN paperaloud_listening.scores AS score ON score.paper = recent.arxiv_id
    WHERE state.singleton AND state.updated_at IS NOT NULL
    ORDER BY coalesce(recent.announcement_date, (recent.submitted_at AT TIME ZONE 'UTC')::date) DESC NULLS LAST,
      recent.submitted_at DESC NULLS LAST, recent.arxiv_id DESC
  `, [maxResults]);
  if (!rows.length) throw new Error("Research feed has no stored publications");
  return {
    papers: rows.map(publication),
    updatedAt: rows[0].updated_at.toISOString(),
    listeningTotals: Object.fromEntries(rows.flatMap(({ metadata, points }) =>
      points === null ? [] : [[metadata.arxivId, Number(points)]],
    )),
  };
}

export async function fetchListingDates(): Promise<ListingDates> {
  const { rows } = await postgresDatabase().query<{ arxiv_id: string; listing_date: string }>(`
    SELECT arxiv_id, max(announcement_date)::text AS listing_date
    FROM paperaloud_research.versions
    WHERE announcement_date IS NOT NULL GROUP BY arxiv_id
  `);
  return Object.fromEntries(rows.map(({ arxiv_id, listing_date }) => [arxiv_id, listing_date]));
}

export const fetchPublication = cache(async (requestedId: string): Promise<Publication | null> => {
  const match = articleId(requestedId);
  if (!match || match[0] !== requestedId) return null;
  const [, id, version] = match;
  if (version && (!Number.isSafeInteger(Number(version)) || Number(version) > 2147483647)) return null;
  await connection();
  const { rows: [paper] } = await postgresDatabase().query<PaperRow>(`
    SELECT metadata, announcement_date::text, submitted_at
    FROM paperaloud_research.versions
    WHERE arxiv_id = $1 AND ($2::integer IS NULL OR version = $2)
    ORDER BY version DESC LIMIT 1
  `, [id.toLowerCase(), version ?? null]);
  return paper ? publication(paper) : null;
});
