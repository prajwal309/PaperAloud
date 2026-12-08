import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { disposablePostgres } from "../../tests/postgres-test.mjs";
import { collectResearch, updateResearchFeed } from "./research-ingest";
import { fetchPublication, fetchPublications } from "./research";
import { GET } from "../app/api/cron/research/route";

const upstream = vi.hoisted(() => ({ fetchArxiv: vi.fn() }));
vi.mock("./arxiv-client", () => upstream);
vi.mock("next/server", () => ({ connection: async () => undefined }));

const paper = "2612.12345";
const historical = "2601.12345";
const secret = "safe-test-cron-secret";

function rss(version: number, title: string) {
  return [{ id: paper, arxivId: paper, arxivVersion: version, authors: ["RSS author"], categories: ["astro-ph.EP"],
    title, abstract: "An exoplanet atmosphere.", listingDate: "2026-12-08",
    announcedAt: "2026-12-08T01:00:00Z", absUrl: `https://arxiv.org/abs/${paper}v${version}`,
    pdfUrl: `https://arxiv.org/pdf/${paper}v${version}` }];
}
function atom(id: string, version: number, title: string) {
  return { ...rss(version, title)[0], id, arxivId: id, authors: ["Original Author"],
    submitted: "2026-01-15T12:00:00Z", listingDate: undefined, announcedAt: undefined };
}
function feed(version: number, title: string, includeHistory = false) {
  upstream.fetchArxiv.mockImplementation(async (url: string) => {
    if (url.includes("rss.arxiv")) return rss(version, title);
    if (url.includes("list/")) return {};
    return [atom(paper, version, title), ...(includeHistory ? [atom(historical, 1, "Historical paper")] : [])];
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  upstream.fetchArxiv.mockReset();
});

it("authorizes the cron before reading upstream or connecting to a database", async () => {
  vi.stubEnv("CRON_SECRET", secret);
  for (const authorization of ["Bearer wrong", secret]) {
    const response = await GET(new Request("https://paperaloud.test/api/cron/research", { headers: { authorization } }));
    expect(response.status).toBe(401);
  }
  expect(upstream.fetchArxiv).not.toHaveBeenCalled();
});

it("treats a valid empty announcement day as a no-op", async () => {
  upstream.fetchArxiv.mockResolvedValue([]);
  const query = vi.fn();
  expect(await updateResearchFeed({ query }, { scheduled: true })).toEqual({ examined: 0, changed: 0 });
  expect(upstream.fetchArxiv).toHaveBeenCalledTimes(1);
  expect(query).not.toHaveBeenCalled();
});

it("uses version-specific metadata and enriches an RSS cross-list outside the Atom window", async () => {
  upstream.fetchArxiv.mockImplementation(async (url: string) => {
    if (url.includes("rss.arxiv")) return rss(2, "RSS title");
    if (url.includes("id_list")) return [atom(paper, 2, "Version two")];
    return [atom(historical, 1, "Historical paper")];
  });
  const result = await collectResearch({ scheduled: true });
  expect(result.find(({ id }) => id === paper)).toMatchObject({
    title: "Version two", arxivVersion: 2, topic: "Exoplanet Atmospheres",
    listingDate: "2026-12-08", submitted: "2026-01-15T12:00:00.000Z",
  });
  expect(upstream.fetchArxiv.mock.calls[2][0]).toContain(`id_list=${paper}v2`);
});

const postgresBin = process.env.PAPERALOUD_TEST_POSTGRES_BIN;
describe.skipIf(!postgresBin)("stored research snapshots", () => {
  let instance: Awaited<ReturnType<typeof disposablePostgres>>;
  let db: Pool;

  beforeAll(async () => {
    instance = await disposablePostgres(postgresBin!);
    db = new Pool({ connectionString: instance.url });
  }, 30_000);

  afterAll(async () => {
    await db?.end();
    await instance?.close();
  });

  it("keeps history and revisions, shares listening scores, and advances the timestamp only when publishing", async () => {
    vi.stubEnv("DATABASE_URL_POOLED", instance.url);
    vi.stubEnv("CRON_SECRET", secret);
    const run = () => GET(new Request("https://paperaloud.test/api/cron/research", { headers: { authorization: `Bearer ${secret}` } }));
    feed(1, "Version one", true);
    expect((await run()).status).toBe(200);
    const first = await fetchPublications();
    expect(first.papers.map(({ id }) => id)).toEqual([paper, historical]);

    feed(1, "Version one", true);
    expect((await (await run()).json()).status).toBe("unchanged");
    expect((await fetchPublications()).updatedAt).toBe(first.updatedAt);

    upstream.fetchArxiv.mockRejectedValue(new Error("arXiv unavailable"));
    expect((await run()).status).toBe(503);
    upstream.fetchArxiv.mockClear();
    expect(await fetchPublications()).toEqual(first);
    expect(upstream.fetchArxiv).not.toHaveBeenCalled();

    await db.query("INSERT INTO paperaloud_listening.scores (paper, points) VALUES ($1, 3)", [paper]);
    feed(2, "Version two");
    expect((await (await run()).json()).status).toBe("updated");
    const latest = await fetchPublications();
    expect(latest.updatedAt > first.updatedAt).toBe(true);
    expect(latest.papers.map(({ title }) => title)).toEqual(["Version two", "Historical paper"]);
    expect(latest.listeningTotals).toEqual({ [paper]: 3 });
    expect((await fetchPublication(`${paper}v1`))?.title).toBe("Version one");
    expect((await fetchPublication(paper))?.title).toBe("Version two");
    expect(await fetchPublication("2612.99999")).toBeNull();
  });

  it("rolls back a batch and timestamp when one record fails validation", async () => {
    const { rows: [before] } = await db.query("SELECT * FROM paperaloud_research.feed_state");
    const batch = [atom("2612.77777", 1, "Valid"), atom("invalid", 1, "Invalid")];
    await expect(db.query("SELECT paperaloud_research.publish($1, clock_timestamp())", [JSON.stringify(batch)]))
      .rejects.toMatchObject({ code: "23514" });
    const { rows: [after] } = await db.query("SELECT * FROM paperaloud_research.feed_state");
    expect(after).toEqual(before);
    const { rowCount } = await db.query("SELECT 1 FROM paperaloud_research.versions WHERE arxiv_id='2612.77777'");
    expect(rowCount).toBe(0);
  });

  it("rejects an older observation without replacing a newer snapshot", async () => {
    feed(3, "Version three");
    await updateResearchFeed(db, { scheduled: true });
    const { rows: [{ changed }] } = await db.query("SELECT paperaloud_research.publish($1, '2000-01-01') AS changed",
      [JSON.stringify([atom(paper, 3, "Stale title")])]);
    expect(changed).toBe(0);
  });
});
