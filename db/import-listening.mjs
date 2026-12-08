import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

const prefix = "paperaloud:listening:v1:";
const totalPrefix = `${prefix}total:`;
const paperPattern = /^(?:\d{4}\.\d{4,5}|[a-z][a-z-]*(?:\.[a-z]{2})?\/\d{7})$/;
const dedupPattern = /^paperaloud:listening:v1:visitor:([A-Za-z0-9_-]{43}):dedup:([^:]+):(abstract|conclusion|full)$/;

async function* scan(redis, pattern) {
  let cursor = "0";
  do {
    const [next, keys] = await redis(["SCAN", cursor, "MATCH", pattern, "COUNT", "200"]);
    cursor = String(next);
    for (let offset = 0; offset < keys.length; offset += 200) yield [...new Set(keys.slice(offset, offset + 200))];
  } while (cursor !== "0");
}

export async function importLegacyListening(client, redis, readTtls) {
  let totals = 0;
  let deduplicationRecords = 0;
  for await (const keys of scan(redis, `${totalPrefix}*`)) {
    const values = await redis(["MGET", ...keys]);
    const rows = keys.flatMap((key, index) => {
      const paper = key.slice(totalPrefix.length);
      const points = Number(values[index]);
      if (!paperPattern.test(paper) || !Number.isSafeInteger(points) || points < 0) throw new Error("Invalid legacy total");
      return values[index] === null || points === 0 ? [] : [{ paper, points }];
    });
    await client.query(`
      INSERT INTO paperaloud_listening.scores AS s (paper, points, legacy_points)
      SELECT paper, points, points FROM jsonb_to_recordset($1::jsonb) AS entry(paper text, points bigint)
      ON CONFLICT (paper) DO UPDATE SET points = s.points + excluded.legacy_points - s.legacy_points,
        legacy_points = excluded.legacy_points
      WHERE excluded.legacy_points > s.legacy_points
    `, [JSON.stringify(rows)]);
    totals += rows.length;
  }

  for await (const keys of scan(redis, `${prefix}visitor:*:dedup:*`)) {
    const observedAt = Date.now();
    const ttls = await readTtls(keys);
    const rows = keys.flatMap((key, index) => {
      const entry = dedupPattern.exec(key);
      const ttl = Number(ttls[index]);
      if (!entry || !paperPattern.test(entry[2]) || !Number.isInteger(ttl) || ttl === -1 || ttl > 86400000) {
        throw new Error("Invalid legacy deduplication record");
      }
      return ttl <= 0 ? [] : [{ visitor: entry[1], paper: entry[2], mode: entry[3], expires_ms: observedAt + ttl }];
    });
    await client.query(`
      INSERT INTO paperaloud_listening.credits AS c (visitor, paper, mode, credited_ms, expires_ms)
      SELECT visitor, paper, mode, expires_ms - 86400000, expires_ms
      FROM jsonb_to_recordset($1::jsonb) AS entry(visitor text, paper text, mode text, expires_ms bigint)
      WHERE expires_ms > floor(extract(epoch FROM clock_timestamp()) * 1000)
      ON CONFLICT (visitor, paper, mode) DO UPDATE SET credited_ms = excluded.credited_ms,
        expires_ms = excluded.expires_ms WHERE excluded.expires_ms > c.expires_ms
    `, [JSON.stringify(rows)]);
    deduplicationRecords += rows.length;
  }
  return { totals, deduplicationRecords };
}

async function main() {
  const direct = process.env.DATABASE_URL;
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!/^postgres(?:ql)?:\/\//.test(direct ?? "") || !redisUrl?.startsWith("https://") || !token) {
    throw new Error("Import requires the direct DATABASE_URL and legacy Upstash REST settings");
  }
  if (new URL(direct).hostname === "pooled.db.prisma.io") throw new Error("Import requires the direct database URL");

  async function rest(path, payload) {
    const result = await fetch(redisUrl.replace(/\/$/, "") + path, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000), redirect: "error",
    });
    if (!result.ok) throw new Error("Legacy Redis request failed");
    return result.json();
  }
  function unpack(response) {
    if (response.error || !Object.hasOwn(response, "result")) throw new Error("Legacy Redis command failed");
    return response.result;
  }

  const client = new Client({ connectionString: direct, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const summary = await importLegacyListening(client, async (cmd) => unpack(await rest("", cmd)),
      async (keys) => (await rest("/pipeline", keys.map((key) => ["PTTL", key]))).map(unpack));
    console.log("Legacy listening import completed", summary);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch(() => {
    console.error("Legacy listening import failed. Check the direct PostgreSQL URL, migrations, and legacy Redis credentials. Rerunning is safe.");
    process.exitCode = 1;
  });
}
