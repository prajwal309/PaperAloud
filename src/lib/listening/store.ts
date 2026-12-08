export { postgresConfigured as listeningConfigured, postgresDatabase as listeningDatabase } from "../postgres";

const loggedAt = new Map<string, number>();
export function reportListeningProblem(action: string, reason: string) {
  const now = Date.now();
  const key = `${action}:${reason}`;
  if (now - (loggedAt.get(key) ?? -Infinity) < 30_000) return;
  loggedAt.set(key, now);
  console.warn("listening.rejected", { action, reason });
}

export function listeningDatabaseReason(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "42P01" || code === "42883" || code === "3F000") return "database_migration_required";
  if (typeof code !== "string" || /^(?:08|28|53|57P0)/.test(code) ||
      ["ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "EPIPE"].includes(code)) {
    return "database_connectivity";
  }
  return "database_transaction_failed";
}
