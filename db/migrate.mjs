import { readFile, readdir } from "node:fs/promises";
import { Client } from "pg";

const migrations = new URL("./migrations/", import.meta.url);
const url = process.env.DATABASE_URL;
function isDirect(value) {
  try {
    const parsed = new URL(value);
    return ["postgres:", "postgresql:"].includes(parsed.protocol) && parsed.hostname !== "pooled.db.prisma.io";
  } catch {
    return false;
  }
}

if (!isDirect(url)) {
  console.error("Set DATABASE_URL to the direct PostgreSQL connection URL.");
  process.exitCode = 1;
} else {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('paperaloud_listening_migrations'))");
    await client.query("CREATE TABLE IF NOT EXISTS public.paperaloud_schema_migrations (filename text PRIMARY KEY)");
    const { rows } = await client.query("SELECT filename FROM public.paperaloud_schema_migrations");
    const applied = new Set(rows.map(({ filename }) => filename));
    for (const filename of (await readdir(migrations)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort()) {
      if (applied.has(filename)) continue;
      await client.query(await readFile(new URL(filename, migrations), "utf8"));
      await client.query("INSERT INTO public.paperaloud_schema_migrations VALUES ($1)", [filename]);
    }
    await client.query("COMMIT");
    console.log("Listening database migrations are up to date.");
  } catch (error) {
    console.error("Listening database migration failed", { code: error.code ?? "connection_error" });
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
