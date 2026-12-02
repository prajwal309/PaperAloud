export type ListingDates = Record<string, string>;

const months: Record<string, string> = {
  Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
  Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
};

export function parseRecentListing(html: string): ListingDates {
  const sections = [...html.matchAll(/<dl\s+id=['"]articles['"][^>]*>([\s\S]*?)<\/dl>/gi)];
  if (!sections.length) throw new Error("arXiv recent listing has no articles section");
  const dates: ListingDates = {};
  for (const [, articles] of sections) {
    let date: string | undefined;
    for (const match of articles.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>|<dt\b[^>]*>([\s\S]*?)<\/dt>/gi)) {
      if (match[1]) {
        const heading = match[1].match(/\b\d{1,2}\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\b/);
        if (!heading) throw new Error("Unrecognized arXiv listing date");
        const [day, month, year] = heading[0].split(/\s+/);
        date = `${year}-${months[month]}-${day.padStart(2, "0")}`;
        const parsed = new Date(`${date}T00:00:00Z`);
        if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
          throw new Error("Invalid arXiv listing date");
        }
      } else {
        const id = match[2]?.match(/href\s*=\s*["']\/abs\/([^"'?#]+)["']/i)?.[1]?.replace(/v\d+$/, "");
        if (!date || !id) throw new Error("Unrecognized arXiv listing entry");
        dates[id] ??= date;
      }
    }
  }
  if (!Object.keys(dates).length) throw new Error("arXiv recent listing contains no dated entries");
  return dates;
}

export function formatListingDate(date: string, style: "short" | "long" = "short"): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: style === "long" ? "long" : "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function paperDateLabel(listingDate?: string, submitted?: string, style: "short" | "long" = "short") {
  if (listingDate) return formatListingDate(listingDate, style);
  if (submitted && Number.isFinite(Date.parse(submitted))) {
    return `Submitted ${formatListingDate(new Date(submitted).toISOString().slice(0, 10), style)}`;
  }
  return "Listing date unavailable";
}
