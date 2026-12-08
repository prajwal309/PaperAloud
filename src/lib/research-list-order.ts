import { normalizeListeningPaper } from "./listening/policy";
import type { Publication } from "./research";

export function publicationDay(paper: Publication): string {
  return (paper.listingDate || paper.submitted || "").slice(0, 10);
}

export function listeningTotal(paper: Publication, totals: Readonly<Record<string, number>>): number {
  const id = normalizeListeningPaper(paper.arxivId);
  return id ? totals[id] ?? 0 : 0;
}

function newestFirst(a: Publication, b: Publication): number {
  return publicationDay(b).localeCompare(publicationDay(a)) ||
    (b.submitted || "").localeCompare(a.submitted || "");
}

export function orderPublications(
  papers: Publication[],
  totals: Readonly<Record<string, number>>,
  sort: "popularity" | "chronology",
) {
  const popularity = (a: Publication, b: Publication) =>
    listeningTotal(b, totals) - listeningTotal(a, totals) || newestFirst(a, b);
  const ordered = papers.toSorted(sort === "popularity" ? popularity : newestFirst);
  const leader = sort === "popularity" ? ordered[0] : papers.reduce<Publication | undefined>(
    (best, paper) => !best || popularity(paper, best) < 0 ? paper : best, undefined,
  );
  return {
    ordered,
    mostPlayed: leader && listeningTotal(leader, totals) > 0 ? leader.id : undefined,
  };
}
