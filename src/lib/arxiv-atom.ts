import { SaxesParser } from "saxes";
import { articleId } from "./arxiv-rss";
import type { Publication } from "./research";

const ATOM = "http://www.w3.org/2005/Atom";
const ARXIV = "http://arxiv.org/schemas/atom";
type AtomPaper = Omit<Publication, "topic">;

export function parseArxivAtom(xml: string): AtomPaper[] {
  const parser = new SaxesParser({ xmlns: true });
  const names: string[] = [];
  const papers: AtomPaper[] = [];
  let entry: Record<string, string> = {};
  let authors: string[] = [];
  let categories: string[] = [];
  let text = "";
  let isFeed = false;
  let hasError = false;

  parser.on("doctype", () => { throw new Error("arXiv Atom must not contain a DOCTYPE"); });
  parser.on("opentag", ({ local, uri, attributes }) => {
    names.push(uri === ATOM ? local : uri === ARXIV ? `arxiv:${local}` : "");
    text = "";
    if (names.length === 1) isFeed = names[0] === "feed";
    if (names.join("/") === "feed/entry") {
      entry = {};
      authors = [];
      categories = [];
    }
    if (names.join("/") === "feed/entry/category" && attributes.term?.value) {
      categories.push(attributes.term.value);
    }
  });
  const append = (value: string) => { text += value; };
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", () => {
    const path = names.join("/");
    const value = text.replace(/\s+/g, " ").trim();
    if (path === "feed/entry/author/name" && value) authors.push(value);
    if (path === "feed/entry/author/arxiv:affiliation" && authors.length === 1) entry.affiliation ??= value;
    if (names.length === 3 && path.startsWith("feed/entry/")) entry[names[2]] = value;
    if (path === "feed/entry") {
      const match = articleId(entry.id ?? "");
      if (entry.id?.includes("/api/errors")) hasError = true;
      if (match && entry.title && entry.summary) {
        const [, id, version] = match;
        papers.push({
          id, arxivId: id, arxivVersion: version ? Number(version) : undefined,
          title: entry.title, abstract: entry.summary, authors, categories,
          firstAuthorAffiliation: entry.affiliation || undefined,
          submitted: entry.published || undefined, revisedAt: entry.updated || undefined,
          absUrl: `https://arxiv.org/abs/${id}${version ? `v${version}` : ""}`,
          pdfUrl: `https://arxiv.org/pdf/${id}`,
        });
      }
    }
    names.pop();
    text = "";
  });
  parser.write(xml).close();
  if (!isFeed || hasError) throw new Error("Invalid arXiv Atom feed");
  return papers;
}
