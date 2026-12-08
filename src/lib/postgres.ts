import { Pool } from "pg";

export function postgresConfigured() {
  return /^postgres(?:ql)?:\/\//.test(process.env.DATABASE_URL_POOLED ?? "");
}

const runtime = globalThis as typeof globalThis & { paperAloudPool?: Pool };

export function postgresDatabase() {
  if (!postgresConfigured()) throw new Error("PostgreSQL is not configured");
  if (!runtime.paperAloudPool) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL_POOLED,
      max: 2,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 2000,
      query_timeout: 4000,
      allowExitOnIdle: true,
    });
    pool.on("error", () => console.warn("postgres.pool_error", { reason: "database_connectivity" }));
    runtime.paperAloudPool = pool;
  }
  return runtime.paperAloudPool;
}
