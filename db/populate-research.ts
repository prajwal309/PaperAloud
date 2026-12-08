import { Client } from "pg";
import { updateResearchFeed } from "../src/lib/research-ingest";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url || !/^postgres(?:ql)?:\/\//.test(url) || new URL(url).hostname === "pooled.db.prisma.io") {
    throw new Error("Set DATABASE_URL to the direct PostgreSQL connection");
  }

  let pages = 1;
  let ids: string[] | undefined;
  const args = process.argv.slice(2);
  if (args[0] === "--ids" && args.length > 1) ids = args.slice(1);
  else if (args[0] === "--pages" && args.length === 2 && /^[1-9]\d?$/.test(args[1])) pages = Number(args[1]);
  else if (args.length) throw new Error("Use --pages <1–99> or --ids <arXiv ID> ...");

  const client = new Client({ connectionString: url, connectionTimeoutMillis: 8000, query_timeout: 30000 });
  try {
    await client.connect();
    const result = await updateResearchFeed(client, { pages, ids });
    console.log("Research population completed", result);
  } finally {
    await client.end();
  }
}

main().catch((error: { code?: string }) => {
  console.error("Research population failed. Check the direct database URL, migrations, arXiv availability, and arguments.",
    { code: error.code ?? "population_failed" });
  process.exitCode = 1;
});
