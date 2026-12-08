import { describe, expect, it } from "vitest";
import { formatListingDate } from "./listing-dates";
import { parseArxivRss } from "./arxiv-rss";
import { parseArxivAtom } from "./arxiv-atom";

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
    expect(() => parseArxivRss("<html></html>")).toThrow();
    expect(parseArxivRss(rss(""))).toEqual([]);
    const [paper] = parseArxivRss(rss(item("2611.37822").replace("</item>", "<au:category>ignored</au:category></item>")));
    expect(paper.categories).toEqual(["astro-ph.EP", "astro-ph.SR"]);
  });
});

function atom(id = "2611.22222v3") {
  return `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:ax="http://arxiv.org/schemas/atom">
    <entry><id>http://arxiv.org/abs/${id}</id><title>Historic &amp; stellar paper</title>
    <published>2026-10-01T23:00:00Z</published><updated>2026-11-25T01:00:00Z</updated>
    <summary>Historic abstract.</summary><author><name>García, Ana</name><ax:affiliation>University</ax:affiliation></author>
    <author><name>Another Author</name></author><category term="astro-ph.EP"/></entry>
  </feed>`;
}

it("parses versioned legacy Atom identifiers and preserves exact author names and dates", () => {
  expect(parseArxivAtom(atom("astro-ph/0601001v3"))[0]).toMatchObject({
    arxivId: "astro-ph/0601001", arxivVersion: 3, title: "Historic & stellar paper",
    authors: ["García, Ana", "Another Author"], firstAuthorAffiliation: "University",
    submitted: "2026-10-01T23:00:00Z", revisedAt: "2026-11-25T01:00:00Z",
    categories: ["astro-ph.EP"], abstract: "Historic abstract.",
  });
});
