import { normalizeListeningPaper } from "./policy";
import { listeningConfigured, listeningRedis, listeningTotalKey } from "./store";

export async function readListeningTotals(papers: readonly string[]): Promise<Record<string, number>> {
  if (!listeningConfigured()) return {};
  const ids = [...new Set(papers.map(normalizeListeningPaper).filter((id) => id !== null))];
  if (!ids.length) return {};

  try {
    const values = await listeningRedis(["MGET", ...ids.map(listeningTotalKey)]);
    if (!Array.isArray(values) || values.length !== ids.length) return {};
    return Object.fromEntries(ids.flatMap((id, index) => {
      const count = Number(values[index]);
      return Number.isSafeInteger(count) && count > 0 ? [[id, count]] : [];
    }));
  } catch {
    return {};
  }
}
