import { SaxesParser } from "saxes";
import type { Publication } from "./research";

const DUBLIN_CORE = "http://purl.org/dc/elements/1.1/";
const ARXIV = "http://arxiv.org/schemas/atom";
const ARTICLE_ID = /^(\d{4}\.\d{4,5}|[a-z][\w.-]*\/\d{7})(?:v([1-9]\d*))?$/i;
const FIELD_NAMES = new Set(["title", "link", "guid", "description", "pubDate", "category"]);

export type RssPublication = Omit<Publication, "topic"> & { listingDate: string; announcedAt: string };

type Field = { name: string; uri: string; text: string };
type Item = Map<string, string[]>;

export function articleId(raw: string) {
  return raw.replace(/^oai:arxiv\.org:|^arxiv:\s*|^https?:\/\/(?:www\.)?arxiv\.org\/abs\//i, "").match(ARTICLE_ID);
}

function publicationDate(value: string) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return;
  const zone = value.match(/([+-])(\d{2}):?(\d{2})$/);
  const offset = zone ? (zone[1] === "-" ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) : 0;
  return {
    announcedAt: new Date(timestamp).toISOString(),
    listingDate: new Date(timestamp + offset * 60000).toISOString().slice(0, 10),
  };
}

function parseItem(item: Item, channelDate: string): RssPublication | undefined {
  const first = (key: string) => item.get(key)?.[0] ?? "";
  const description = first("description");
  const preamble = description.match(/^arXiv:\s*(\S+)\s+Announce Type:\s*(\S+)\s+Abstract:\s*/i);
  const ids = [first("guid"), preamble?.[1] ?? "", first("link")].map(articleId);
  const id = ids.find((candidate) => candidate?.[2]) ?? ids.find(Boolean);
  const title = first("title");
  const dates = publicationDate(first("pubDate") || channelDate);
  if (!id || !title || !dates) return;
  const [, arxivId, version] = id;
  const versionedId = version ? `${arxivId}v${version}` : arxivId;
  return {
    id: arxivId,
    arxivId,
    arxivVersion: version ? Number(version) : undefined,
    title,
    authors: (item.get("creator") ?? []).flatMap((names) => names.split(",").map((name) => name.trim()).filter(Boolean)),
    categories: [...new Set(item.get("category") ?? [])],
    announceType: first("announce_type") || preamble?.[2],
    ...dates,
    abstract: description.slice(preamble?.[0].length ?? 0),
    absUrl: `https://arxiv.org/abs/${versionedId}`,
    pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
  };
}

export function parseArxivRss(xml: string): RssPublication[] {
  const parser = new SaxesParser({ xmlns: true });
  const path: string[] = [];
  const items: Item[] = [];
  let item: Item | undefined;
  let field: Field | undefined;
  let channelDate = "";
  let hasChannel = false;

  parser.on("doctype", () => { throw new Error("arXiv RSS must not contain a DOCTYPE"); });
  parser.on("opentag", ({ local, uri }) => {
    path.push(uri ? `{${uri}}${local}` : local);
    if (path[0] !== "rss" || path[1] !== "channel") return;
    if (path.length === 2) hasChannel = true;
    if (path.length === 3 && !uri && local === "item") item = new Map();
    if ((path.length === 3 && !uri && local === "pubDate") ||
        (path.length === 4 && item && (
          (!uri && FIELD_NAMES.has(local)) ||
          (uri === DUBLIN_CORE && local === "creator") ||
          (uri === ARXIV && local === "announce_type")
        ))) {
      field = { name: local, uri, text: "" };
    }
  });
  const appendText = (text: string) => { if (field) field.text += text; };
  parser.on("text", appendText);
  parser.on("cdata", appendText);
  parser.on("closetag", ({ local, uri }) => {
    if (field && path.length === (item ? 4 : 3) && field.name === local && field.uri === uri) {
      const value = field.text.replace(/\s+/g, " ").trim();
      if (value && item) item.set(local, [...(item.get(local) ?? []), value]);
      if (value && !item) channelDate = value;
      field = undefined;
    }
    if (path.length === 3 && item) {
      items.push(item);
      item = undefined;
    }
    path.pop();
  });
  parser.write(xml).close();

  if (!hasChannel) throw new Error("Invalid arXiv RSS channel");
  const papers = items.flatMap((entry) => {
    const paper = parseItem(entry, channelDate);
    return paper ? [paper] : [];
  });
  if (items.length && !papers.length) throw new Error("Invalid arXiv RSS announcements");
  return papers;
}
