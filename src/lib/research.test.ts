import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatListingDate } from "./listing-dates";
import { parseArxivRss } from "./arxiv-rss";
import { metadataDocument } from "./narration/abstract";
import { parseArxivAtom } from "./arxiv-atom";

beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", undefined);
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", undefined);
  vi.stubEnv("CRON_SECRET", undefined);
  vi.resetModules();
});

afterEach(() => {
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

vi.mock("next/cache", () => ({
  unstable_cache: (load: (url: string) => Promise<unknown>, _key: string[], options: { revalidate: number }) => {
    const entries = new Map<string, { value: unknown; expires: number }>();
    return async (url: string) => {
      const entry = entries.get(url);
      if (entry && entry.expires > Date.now()) return entry.value;
      try {
        const value = await load(url);
        entries.set(url, { value, expires: Date.now() + options.revalidate * 1000 });
        return value;
      } catch (error) {
        if (entry) return entry.value;
        throw error;
      }
    };
  },
}));

const listing = `<dl id="articles">
  <h3>Fri, 27 Nov 2026 (showing 1 of 1 entries)</h3>
  <dt><a href ="/abs/2611.22222">arXiv:2611.22222</a></dt>
</dl>`;

function atom(id = "2611.22222v3") {
  return `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:ax="http://arxiv.org/schemas/atom">
    <entry><id>http://arxiv.org/abs/${id}</id><title>Historic &amp; stellar paper</title>
    <published>2026-10-01T23:00:00Z</published><updated>2026-11-25T01:00:00Z</updated>
    <summary>Historic abstract.</summary><author><name>García, Ana</name><ax:affiliation>University</ax:affiliation></author>
    <author><name>Another Author</name></author><category term="astro-ph.EP"/></entry>
  </feed>`;
}

function mockFeed(rssSource = () => new Response(feed)) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === rssUrl) return rssSource();
    if (url.startsWith("https://arxiv.org/list/")) return new Response(listing);
    const id = new URL(url).searchParams.get("id_list");
    return new Response(atom(id ?? undefined));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

it("parses versioned legacy Atom identifiers and preserves exact author names and dates", () => {
  expect(parseArxivAtom(atom("astro-ph/0601001v3"))[0]).toMatchObject({
    arxivId: "astro-ph/0601001", arxivVersion: 3, title: "Historic & stellar paper",
    authors: ["García, Ana", "Another Author"], firstAuthorAffiliation: "University",
    submitted: "2026-10-01T23:00:00Z", revisedAt: "2026-11-25T01:00:00Z",
    categories: ["astro-ph.EP"], abstract: "Historic abstract.",
  });
});

it("shares the hourly cache across feed consumers without Redis and deduplicates cold requests", async () => {
  vi.useFakeTimers();
  const upstream = mockFeed();
  const { fetchPublications, fetchListingDates, fetchPublication } = await import("./research");
  const pending = Promise.all([
    fetchPublications(1), fetchPublications(), fetchListingDates(), fetchPublication("2611.22222"),
  ]);
  await vi.advanceTimersByTimeAsync(6000);
  const [home, discover, dates, historic] = await pending;
  expect(home.papers.map((paper) => paper.arxivId)).toEqual(["2611.37822"]);
  expect(discover.papers).toHaveLength(4);
  expect(dates["2611.22222"]).toBe("2026-11-27");
  expect(historic).toMatchObject({ listingDate: "2026-11-27", submitted: "2026-10-01T23:00:00Z" });
  expect(metadataDocument(discover.papers[0]).metadata).toMatchObject({ abstract: "Planet formation with $r < 3$.", version: "v1" });
  expect(upstream).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(3592000);
  expect(await fetchPublications()).toEqual(discover);
  expect(upstream).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(8000);
  const refresh = fetchPublications();
  await vi.advanceTimersByTimeAsync(6000);
  await refresh;
  expect(upstream).toHaveBeenCalledTimes(6);
});

it("looks up paper URLs outside the historical browse window without inventing a listing date", async () => {
  vi.useFakeTimers();
  const upstream = mockFeed();
  const { fetchPublication } = await import("./research");
  const lookup = fetchPublication("astro-ph/0601001v3");
  await vi.advanceTimersByTimeAsync(9000);
  expect(await lookup).toMatchObject({ arxivId: "astro-ph/0601001", arxivVersion: 3, listingDate: undefined });
  expect(upstream.mock.calls.at(-1)?.[0]).toContain("id_list=astro-ph%2F0601001v3");
  await expect(fetchPublication("https://arxiv.org/abs/2611.22222")).resolves.toBeNull();
});

it.each([403, 429, 500, 200, "timeout"])("keeps the valid RSS value across a failed refresh (%s)", async (status) => {
  vi.useFakeTimers();
  let fail = false;
  const upstream = mockFeed(() => {
    if (!fail) return new Response(feed);
    if (status === "timeout") throw new DOMException("Timed out", "TimeoutError");
    return new Response(status === 200 ? rss("") : "error", { status: Number(status), headers: { "Retry-After": "90" } });
  });
  const { fetchPublications } = await import("./research");
  const first = fetchPublications();
  await vi.advanceTimersByTimeAsync(6000);
  const original = await first;
  fail = true;
  await vi.advanceTimersByTimeAsync(3600000);
  const refresh = fetchPublications();
  await vi.advanceTimersByTimeAsync(6000);
  expect(await refresh).toEqual(original);
  expect(upstream.mock.calls.filter(([url]) => url === rssUrl)).toHaveLength(2);
  expect(await fetchPublications()).toEqual(original);
  expect(upstream.mock.calls.filter(([url]) => url === rssUrl)).toHaveLength(2);
});

it("uses historical metadata when RSS fails on a cold cache", async () => {
  vi.useFakeTimers();
  mockFeed(() => new Response(null, { status: 403 }));
  const { fetchPublications, fetchListingDates } = await import("./research");
  const load = fetchPublications();
  await vi.advanceTimersByTimeAsync(6000);
  expect((await load).papers[0]).toMatchObject({ arxivId: "2611.22222", listingDate: "2026-11-27" });
  expect(await fetchListingDates()).toEqual({ "2611.22222": "2026-11-27" });
});
