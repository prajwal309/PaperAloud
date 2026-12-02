import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatListingDate } from "./listing-dates";
import { parseArxivRss } from "./arxiv-rss";
import { metadataDocument } from "./narration/abstract";
import vercelConfig from "../../vercel.json";

const redisUrl = "https://redis.example.test";
const snapshotKey = "paperaloud:arxiv:v1:snapshot";
let research: typeof import("./research");

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-30T07:00:00Z"));
  vi.stubEnv("UPSTASH_REDIS_REST_URL", redisUrl);
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-redis-token");
  vi.stubEnv("CRON_SECRET", "test-cron-secret");
  vi.resetModules();
  research = await import("./research");
});

afterEach(() => {
  vi.doUnmock("next/server");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const rssUrl = "https://rss.arxiv.org/rss/astro-ph.EP";
const announcement = "Mon, 30 Nov 2026 00:00:00 -0500";

function item(id: string, date = announcement, title = `Paper ${id}`, type = "new") {
  return `<item>
    <title>${title}</title>
    <link>https://arxiv.org/abs/${id.replace(/v\d+$/, "")}</link>
    <guid isPermaLink="false">oai:arXiv.org:${id}</guid>
    <description><![CDATA[arXiv:${id} Announce Type: ${type}
      Abstract: Planet formation with $r < 3$.]]></description>
    <category>astro-ph.EP</category>
    <category>astro-ph.SR</category>
    <au:creator>Ana Garc&#237;a, Tom &amp; Co.</au:creator>
    <au:creator>Third Author</au:creator>
    <ar:announce_type>${type}</ar:announce_type>
    ${date ? `<pubDate>${date}</pubDate>` : ""}
  </item>`;
}

function rss(items: string, date = announcement) {
  return `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:au="http://purl.org/dc/elements/1.1/" xmlns:ar="http://arxiv.org/schemas/atom">
    <channel><pubDate>${date}</pubDate>${items}</channel>
  </rss>`;
}

const feed = rss(item("2611.37822v1") + item("2611.37819v1", "", "Dust &amp; planets") +
  item("2611.30000v1", "Thu, 26 Nov 2026 00:00:00 -0500", "Older paper", "cross"));

describe("arXiv RSS parsing", () => {
  it("reads official metadata by namespace and preserves publisher order", () => {
    const [first, second, older] = parseArxivRss(feed);
    expect(first).toMatchObject({
      id: "2611.37822",
      arxivId: "2611.37822",
      arxivVersion: 1,
      authors: ["Ana García", "Tom & Co.", "Third Author"],
      categories: ["astro-ph.EP", "astro-ph.SR"],
      announceType: "new",
      abstract: "Planet formation with $r < 3$.",
      absUrl: "https://arxiv.org/abs/2611.37822v1",
      listingDate: "2026-11-30",
      announcedAt: "2026-11-30T05:00:00.000Z",
    });
    expect(first.submitted).toBeUndefined();
    expect(second).toMatchObject({ id: "2611.37819", title: "Dust & planets", listingDate: "2026-11-30" });
    expect(older).toMatchObject({ id: "2611.30000", announceType: "cross", listingDate: "2026-11-26" });
  });

  it("uses the stated calendar date even when its UTC timestamp falls the next day", () => {
    const [paper] = parseArxivRss(rss(item("astro-ph/0601001v3", "Thu, 26 Nov 2026 23:55:00 -0500")));
    expect(paper.listingDate).toBe("2026-11-26");
    expect(paper.announcedAt).toBe("2026-11-27T04:55:00.000Z");
    expect(paper.arxivId).toBe("astro-ph/0601001");
    expect(formatListingDate(paper.listingDate)).toBe("Nov 26, 2026");
  });

  it("rejects malformed XML and ignores categories from other namespaces", () => {
    expect(() => parseArxivRss("<rss><channel></rss>")).toThrow();
    const [paper] = parseArxivRss(rss(item("2611.37822").replace("</item>", "<au:category>ignored</au:category></item>")));
    expect(paper.categories).toEqual(["astro-ph.EP", "astro-ph.SR"]);
  });
});

function mockServices(upstream: (url: string) => Response | Promise<Response>) {
  const store = new Map<string, { value: string; expires?: number }>();
  const arxiv = vi.fn(upstream);
  const commands: (string | number)[][] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url !== redisUrl) return arxiv(url);
    expect(init?.headers).toMatchObject({ Authorization: "Bearer test-redis-token" });
    const command = JSON.parse(String(init?.body)) as (string | number)[];
    commands.push(command);
    const [action, key, value, ...options] = command.map(String);
    const previous = store.get(key);
    const stored = previous?.expires && previous.expires <= Date.now() ? undefined : previous;
    if (action === "GET") return Response.json({ result: stored?.value ?? null });
    expect(action).toBe("SET");
    if (options.includes("NX") && stored) return Response.json({ result: null });
    const expiry = options.indexOf("EX");
    store.set(key, { value, expires: expiry < 0 ? undefined : Date.now() + Number(options[expiry + 1]) * 1000 });
    return Response.json({ result: "OK" });
  }));
  return { store, arxiv, commands };
}

function healthyArxiv(url: string) {
  expect(url).toBe(rssUrl);
  return new Response(feed);
}

describe("production health", () => {
  it("distinguishes missing configuration, an empty database, and an initialized snapshot", async () => {
    const { arxiv } = mockServices(healthyArxiv);
    vi.doMock("next/server", () => ({ connection: async () => {} }));
    const { GET } = await import("../app/api/health/route");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", undefined);
    const missing = await GET();
    expect(missing.status).toBe(503);
    expect(await missing.json()).toEqual({
      redis: "not_configured", snapshotAvailable: false, lastSuccessfulArxivRefresh: null,
    });
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-redis-token");
    const empty = await GET();
    expect(empty.status).toBe(503);
    expect(await empty.json()).toEqual({
      redis: "connected", snapshotAvailable: false, lastSuccessfulArxivRefresh: null,
    });
    expect(arxiv).not.toHaveBeenCalled();
    await research.refreshPublications();
    const healthy = await GET();
    expect(healthy.status).toBe(200);
    expect(healthy.headers.get("cache-control")).toBe("no-store");
    expect(await healthy.json()).toEqual({
      redis: "connected", snapshotAvailable: true, lastSuccessfulArxivRefresh: new Date().toISOString(),
    });
  });

  it("redacts Redis authentication failures from the health response and logs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => new Response("test-redis-token", { status: 401 })));
    vi.doMock("next/server", () => ({ connection: async () => {} }));
    const { GET } = await import("../app/api/health/route");
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      redis: "unavailable", snapshotAvailable: false, lastSuccessfulArxivRefresh: null,
    });
    expect(warn).toHaveBeenCalledExactlyOnceWith("research.health.failed", {
      source: "redis", code: "http_error", status: 401,
    });
  });
});

describe("scheduled arXiv refresh", () => {
  it("recovers from a network rejection and malformed RSS on the same UTC day", async () => {
    const { arxiv } = mockServices(healthyArxiv);
    arxiv.mockRejectedValueOnce(new Error("network failure"))
      .mockImplementationOnce(() => new Response("<rss><channel></rss>"));
    await expect(research.refreshPublications()).rejects.toThrow("RSS request failed or timed out");
    await vi.advanceTimersByTimeAsync(65000);
    await expect(research.refreshPublications()).rejects.toThrow("malformed RSS");
    await vi.advanceTimersByTimeAsync(65000);
    expect(await research.refreshPublications()).toEqual({ refreshed: true, count: 3 });
  });

  it("schedules one Vercel trigger at 07:00 UTC on weekdays", () => {
    expect(vercelConfig.crons).toEqual([{ path: "/api/refresh-arxiv", schedule: "0 7 * * 1-5" }]);
  });

  it("requires the configured bearer secret before accessing Redis or arXiv", async () => {
    const { commands, arxiv } = mockServices(healthyArxiv);
    const { GET } = await import("../app/api/refresh-arxiv/route");
    const url = "https://paperaloud.example.test/api/refresh-arxiv";
    expect((await GET(new Request(url))).status).toBe(401);
    expect((await GET(new Request(url, { headers: { Authorization: "Bearer wrong" } }))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", undefined);
    expect((await GET(new Request(url, { headers: { Authorization: "Bearer undefined" } }))).status).toBe(401);
    expect(commands).toHaveLength(0);
    expect(arxiv).not.toHaveBeenCalled();
  });

  it("deduplicates simultaneous workers and later duplicate deliveries via Redis", async () => {
    const { arxiv, commands } = mockServices(healthyArxiv);
    const { GET } = await import("../app/api/refresh-arxiv/route");
    vi.resetModules();
    const secondWorker = (await import("../app/api/refresh-arxiv/route")).GET;
    const request = new Request("https://paperaloud.example.test/api/refresh-arxiv", {
      headers: { Authorization: "Bearer test-cron-secret" },
    });

    const pending = Promise.all([GET(request), secondWorker(request)]);
    await vi.advanceTimersByTimeAsync(3000);
    const results = await Promise.all((await pending).map((response) => response.json()));
    expect(results).toContainEqual({ refreshed: true, count: 3 });
    expect(results).toContainEqual({ refreshed: false });
    expect(await (await GET(request)).json()).toEqual({ refreshed: false });
    expect(arxiv).toHaveBeenCalledExactlyOnceWith(rssUrl);
    expect(commands.filter(([action, key]) => action === "SET" && key === snapshotKey)).toHaveLength(1);
  });

  it("serves the persistent snapshot across worker restarts and never fetches on a visitor cache miss", async () => {
    const { arxiv, store } = mockServices(healthyArxiv);
    await expect(research.fetchPublications()).rejects.toThrow("no successful arXiv snapshot");
    expect(arxiv).not.toHaveBeenCalled();
    const refresh = research.refreshPublications();
    await vi.advanceTimersByTimeAsync(3000);
    await refresh;
    expect(store.get(snapshotKey)?.expires).toBeUndefined();

    vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
    vi.resetModules();
    const reader = await import("./research");
    const [home, discover, dates, publication] = await Promise.all([
      reader.fetchPublications(1),
      reader.fetchPublications(2),
      reader.fetchListingDates(),
      reader.fetchPublication("2611.30000"),
    ]);
    expect(home.papers.map((paper) => paper.id)).toEqual(["2611.37822"]);
    expect(discover.papers.map((paper) => paper.id)).toEqual(["2611.37822", "2611.37819"]);
    expect(dates["2611.37822"]).toBe("2026-11-30");
    expect(publication?.id).toBe("2611.30000");
    expect(metadataDocument(discover.papers[0]).metadata).toMatchObject({
      abstract: "Planet formation with $r < 3$.",
      version: "v1",
    });
    expect(await reader.fetchPublications(1)).toEqual(home);
    expect(arxiv).toHaveBeenCalledExactlyOnceWith(rssUrl);
  });

  it.each([403, 429, 503, 200])("preserves the previous snapshot after a failed refresh with HTTP %s", async (status) => {
    const attemptTimes: number[] = [];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let failed = false;
    const { store, arxiv } = mockServices((url) => {
      if (!failed) return healthyArxiv(url);
      expect(url).toBe(rssUrl);
      attemptTimes.push(Date.now());
      return new Response(status === 200 ? rss("") : "upstream diagnostic", {
        status,
        headers: { "Retry-After": "4", "X-Request-Id": "test-request" },
      });
    });
    const initial = research.refreshPublications();
    await vi.advanceTimersByTimeAsync(3000);
    await initial;
    const snapshot = store.get(snapshotKey)?.value;

    failed = true;
    vi.setSystemTime(new Date("2026-12-01T07:00:00Z"));
    const { GET } = await import("../app/api/refresh-arxiv/route");
    const failure = GET(new Request("https://paperaloud.example.test/api/refresh-arxiv", {
      headers: { Authorization: "Bearer test-cron-secret" },
    }));
    await vi.advanceTimersByTimeAsync(15000);
    expect((await failure).status).toBe(status === 200 ? 200 : 503);
    expect(store.get(snapshotKey)?.value).toBe(snapshot);
    expect((await research.fetchPublications()).papers).toHaveLength(3);
    if (status === 200 || status === 403) {
      expect(attemptTimes).toHaveLength(1);
    } else {
      expect(attemptTimes).toHaveLength(3);
      expect(attemptTimes[1] - attemptTimes[0]).toBe(4000);
      expect(attemptTimes[2] - attemptTimes[1]).toBe(6000);
    }
    if (status !== 200) {
      expect(warn).toHaveBeenCalledWith("arxiv.rss.http_error", expect.objectContaining({
        status,
        attempt: 1,
        retryAfterMs: 4000,
      }));
    }
    const requests = arxiv.mock.calls.length;
    expect(await research.refreshPublications()).toEqual({ refreshed: false });
    expect(arxiv).toHaveBeenCalledTimes(requests);

    failed = false;
    await vi.advanceTimersByTimeAsync(65000);
    expect(await research.refreshPublications()).toEqual({ refreshed: true, count: 3 });
    expect(arxiv).toHaveBeenCalledTimes(requests + 1);
    await vi.advanceTimersByTimeAsync(65000);
    expect(await research.refreshPublications()).toEqual({ refreshed: false });
    expect(arxiv).toHaveBeenCalledTimes(requests + 1);
  });

  it("keeps seven distinct announcement days across holidays and deduplicates revised papers persistently", async () => {
    let currentFeed = "";
    const { arxiv, store } = mockServices(() => new Response(currentFeed));
    const dates = [2, 3, 4, 7, 8, 10, 11, 14];
    for (const [index, date] of dates.entries()) {
      const day = new Date(Date.UTC(2026, 11, date, 7));
      vi.setSystemTime(day);
      const announced = new Date(day.getTime() - 2 * 3600000).toUTCString();
      const id = `2612.${String(date).padStart(5, "0")}`;
      const sharedId = "2611.88888";
      const duplicates = index === 1
        ? item(`${sharedId}v1`, announced, "Original")
        : index === 2
          ? item(`${sharedId}v3`, announced, "Revised", "replace") +
            item(`${sharedId}v2`, announced, "Intermediate", "replace")
          : index === 7 ? item(`${sharedId}v2`, announced, "Earlier cross-list", "cross") : "";
      currentFeed = rss(item(id, announced) + duplicates, announced);
      expect((await research.refreshPublications()).refreshed).toBe(true);
    }

    vi.resetModules();
    const { papers } = await (await import("./research")).fetchPublications();
    expect(papers.map((paper) => paper.id)).toEqual([
      "2612.00014", "2611.88888", "2612.00011", "2612.00010",
      "2612.00008", "2612.00007", "2612.00004", "2612.00003",
    ]);
    expect(papers[1]).toMatchObject({
      title: "Revised",
      arxivVersion: 3,
      absUrl: "https://arxiv.org/abs/2611.88888v3",
      announceType: "cross",
      listingDate: "2026-12-14",
    });
    const archive = JSON.parse(store.get(snapshotKey)!.value);
    expect(archive.days).toHaveLength(7);
    expect(archive.days.flatMap((entry: { papers: unknown[] }) => entry.papers)).toHaveLength(8);
    expect(arxiv).toHaveBeenCalledTimes(8);
  });

  it("serves the previous deployment snapshot until RSS delivers usable papers", async () => {
    const { store, arxiv } = mockServices(() => new Response(rss("")));
    const [paper] = parseArxivRss(feed);
    const legacy = JSON.stringify({ papers: [{ ...paper, title: "Previous snapshot" }], dates: {}, updatedAt: announcement });
    store.set(snapshotKey, { value: legacy });

    expect((await research.fetchPublications()).papers[0].title).toBe("Previous snapshot");
    expect(arxiv).not.toHaveBeenCalled();
    expect(await research.refreshPublications()).toEqual({ refreshed: false });
    expect(store.get(snapshotKey)?.value).toBe(legacy);
  });

  it("honors a Retry-After date extending beyond the next scheduled refresh", async () => {
    const { arxiv } = mockServices(() => new Response("busy", { status: 503, headers: { "Retry-After": "Wed, 02 Dec 2026 02:00:00 GMT" } }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const pending = expect(research.refreshPublications()).rejects.toThrow("arXiv returned 503");
    await vi.advanceTimersByTimeAsync(3000);
    await pending;
    vi.setSystemTime(new Date("2026-12-01T07:00:00Z"));
    expect(await research.refreshPublications()).toEqual({ refreshed: false });
    expect(arxiv).toHaveBeenCalledExactlyOnceWith(rssUrl);
  });
});
