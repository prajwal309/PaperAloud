import { afterEach, describe, expect, it, vi } from "vitest";
import { formatListingDate, parseRecentListing } from "./listing-dates";
import { fetchPublications } from "./research";

const listing = `
<dl id='articles'>
  <h3>Mon, 30 Nov 2026 (showing 2 of 2 entries )</h3>
  <dt><a href ="/abs/2611.37822" title="Abstract">arXiv:2611.37822</a></dt>
  <dt><a href ="/abs/2611.37819" title="Abstract">arXiv:2611.37819</a></dt>
</dl>
<dl id='articles'>
  <h3>Thu, 26 Nov 2026 (showing 1 of 1 entries )</h3>
  <dt><a href="/abs/2611.30000v1">arXiv:2611.30000</a></dt>
</dl>`;

function entry(id: string, submitted: string, updated = submitted) {
  return `<entry><id>http://arxiv.org/abs/${id}v1</id><title>Paper ${id}</title>
    <summary>Planet formation</summary><published>${submitted}</published><updated>${updated}</updated>
    <author><name>Example Author</name></author></entry>`;
}

afterEach(() => vi.unstubAllGlobals());

describe("arXiv listing dates", () => {
  it("uses the official dated groups rather than deriving dates from submissions", () => {
    expect(parseRecentListing(listing)).toEqual({
      "2611.37822": "2026-11-30",
      "2611.37819": "2026-11-30",
      "2611.30000": "2026-11-26",
    });
  });

  it("does not invent dates when arXiv changes its listing markup", () => {
    expect(() => parseRecentListing("<html>unavailable</html>")).toThrow();
    expect(() => parseRecentListing("<dl id='articles'><h3>New submissions</h3></dl>")).toThrow();
  });

  it("formats listing calendar dates identically across timezones and DST changes", () => {
    const original = process.env.TZ;
    try {
      for (const zone of ["America/Los_Angeles", "America/New_York", "UTC", "Asia/Tokyo"]) {
        process.env.TZ = zone;
        expect(formatListingDate("2026-11-30")).toBe("Nov 30, 2026");
        expect(formatListingDate("2026-03-09", "long")).toBe("March 9, 2026");
      }
    } finally {
      process.env.TZ = original;
    }
  });

  it("sorts by listing order, batch-fetches missing delayed papers, and retains original metadata", async () => {
    const requests: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      requests.push(input);
      if (input.includes("/list/")) return new Response(listing);
      if (input.includes("id_list=")) {
        return new Response(`<feed>${entry("2611.37822", "2026-11-27T17:49:54Z")}</feed>`);
      }
      return new Response(`<feed>
        ${entry("2611.37819", "2026-11-27T17:00:00Z", "2026-11-29T18:00:00Z")}
        ${entry("2611.30000", "2026-11-20T12:00:00Z")}
        ${entry("2611.20000", "2026-11-19T12:00:00Z")}
      </feed>`, { headers: { date: "Mon, 30 Nov 2026 12:00:00 GMT" } });
    }));

    const { papers } = await fetchPublications(4);
    expect(papers.map((paper) => [paper.id, paper.listingDate])).toEqual([
      ["2611.37822", "2026-11-30"],
      ["2611.37819", "2026-11-30"],
      ["2611.30000", "2026-11-26"],
      ["2611.20000", undefined],
    ]);
    expect(papers[0].submitted).toBe("2026-11-27T17:49:54Z");
    expect(papers[1].revisedAt).toBe("2026-11-29T18:00:00Z");
    expect(papers[1].announcedAt).toBeUndefined();
    expect(requests.filter((url) => url.includes("id_list="))).toHaveLength(1);
    expect(requests.find((url) => url.includes("id_list="))).toContain("id_list=2611.37822");
  });

  it("surfaces listing failures instead of treating submission dates as listing dates", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string) =>
      input.includes("/list/") ? new Response("", { status: 503 }) : new Response("<feed></feed>"),
    ));
    await expect(fetchPublications()).rejects.toThrow("arXiv listing returned 503");
  });

  it("reads only the first author's affiliation from arXiv metadata", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string) => input.includes("/list/")
      ? new Response(listing)
      : new Response(`<feed>
          <entry><id>http://arxiv.org/abs/2611.37822v1</id><title>Paper</title><summary>Research</summary>
            <author><name>Full First Name</name><arxiv:affiliation>First University</arxiv:affiliation><arxiv:affiliation>Second University</arxiv:affiliation></author>
            <author><name>Second Author</name><arxiv:affiliation>Other Institute</arxiv:affiliation></author></entry>
          <entry><id>http://arxiv.org/abs/2611.37819v1</id><title>Paper</title><summary>Research</summary>
            <author><name>First Author</name></author><author><name>Second Author</name><arxiv:affiliation>Other Institute</arxiv:affiliation></author></entry>
        </feed>`)));
    const { papers } = await fetchPublications(2);
    expect(papers[0].authors[0]).toBe("Full First Name");
    expect(papers[0].firstAuthorAffiliation).toBe("First University");
    expect(papers[1].firstAuthorAffiliation).toBeUndefined();
  });
});
