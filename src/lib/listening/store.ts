import { Pool } from "pg";

export function listeningConfigured() {
  return /^postgres(?:ql)?:\/\//.test(process.env.DATABASE_URL_POOLED ?? "");
}

const globalStore = globalThis as typeof globalThis & { paperAloudListeningPool?: Pool };

export function listeningDatabase() {
  if (!listeningConfigured()) throw new Error("Listening database is not configured");
  if (!globalStore.paperAloudListeningPool) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL_POOLED,
      max: 2,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 2000,
      query_timeout: 4000,
      allowExitOnIdle: true,
    });
    pool.on("error", () => reportListeningProblem("pool", "database_connectivity"));
    globalStore.paperAloudListeningPool = pool;
  }
  return globalStore.paperAloudListeningPool;
}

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
