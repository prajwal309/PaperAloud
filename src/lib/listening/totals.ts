import { normalizeListeningPaper } from "./policy";
import { listeningConfigured, listeningDatabase, listeningDatabaseReason, reportListeningProblem } from "./store";

export async function readListeningTotals(papers: readonly string[]): Promise<Record<string, number> | null> {
  if (!listeningConfigured()) {
    reportListeningProblem("read", "database_not_configured");
    return null;
  }
  const ids = [...new Set(papers.map(normalizeListeningPaper).filter((id) => id !== null))];
  if (!ids.length) return {};

  try {
    const { rows } = await listeningDatabase().query<{ paper: string; points: string }>(
      "SELECT paper, points FROM paperaloud_listening.scores WHERE paper = ANY($1::text[])", [ids],
    );
    return Object.fromEntries(rows.map(({ paper, points }) => [paper, Number(points)]));
  } catch (error) {
    reportListeningProblem("read", listeningDatabaseReason(error));
    return null;
  }
}
