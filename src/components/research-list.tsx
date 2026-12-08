"use client";

import Link from "next/link";
import { ChevronDown, Cloud, ExternalLink, Files, Globe, Headphones, Orbit, Sun, Telescope } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Publication, ResearchTopic } from "../lib/research";
import { formatListingDate, paperDateLabel } from "../lib/listing-dates";
import { normalizeListeningPaper } from "../lib/listening/policy";
import { listeningTotal, orderPublications, publicationDay } from "../lib/research-list-order";
import { estimateAbstractDuration, metadataDocument } from "../lib/narration/abstract";
import { getCachedDuration, getDurationRevision, subscribeToDurationChanges } from "../lib/narration/duration-cache";
import { AuthorList } from "./author-list";
import { useSpeechPlayer } from "./speech-player";
import { ListeningModes } from "./listening-modes";

function PaperListeningModes({ paper }: { paper: Publication }) {
  const { listenPaper, player } = useSpeechPlayer();
  const abstractSeconds = useMemo(() => estimateAbstractDuration(metadataDocument(paper)), [paper]);
  const calculating = player.documentId === paper.id && /^(?:Retrieving paper|Preparing (?:narration|conclusion|abstract|audio))/.test(player.status);
  return (
    <ListeningModes
      documentId={paper.id}
      player={player}
      durations={{
        full: getCachedDuration(paper.id, "full"),
        abstract: getCachedDuration(paper.id, "abstract") ?? (abstractSeconds ? { seconds: abstractSeconds, estimated: true } : undefined),
        conclusion: getCachedDuration(paper.id, "conclusion"),
      }}
      calculatingModes={calculating ? (player.mode === "abstract" ? ["abstract"] : ["full", "conclusion"]) : []}
      onListen={(mode) => listenPaper(paper, mode)}
    />
  );
}

const filters = [
  { label: "All Papers", icon: Files },
  { label: "Exoplanet Atmospheres", icon: Cloud },
  { label: "Detection and Characterization", icon: Telescope },
  { label: "Planet Formation", icon: Orbit },
  { label: "Stellar Astrophysics", icon: Sun },
  { label: "Habitability", icon: Globe },
] satisfies { label: ResearchTopic; icon: typeof Files }[];

export function ResearchList({ papers, listeningTotals }: {
  papers: Publication[];
  listeningTotals: Record<string, number>;
}) {
  useSyncExternalStore(subscribeToDurationChanges, getDurationRevision, () => 0);
  const [topic, setTopic] = useState<ResearchTopic>("All Papers");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sort, setSort] = useState<"popularity" | "chronology">("popularity");
  const [date, setDate] = useState("");
  const [updatedTotals, setUpdatedTotals] = useState<Record<string, number>>({});
  const totals = useMemo(() => {
    const merged = { ...listeningTotals };
    for (const [id, count] of Object.entries(updatedTotals)) merged[id] = Math.max(count, merged[id] ?? 0);
    return merged;
  }, [listeningTotals, updatedTotals]);
  const dates = useMemo(() => [...new Set(papers.map(publicationDay).filter(Boolean))].sort().reverse(), [papers]);

  useEffect(() => {
    const ids = new Set(papers.map(({ arxivId }) => normalizeListeningPaper(arxivId)));
    const requests = new Map<string, AbortController>();
    async function refresh(event: Event) {
      const id = normalizeListeningPaper((event as CustomEvent<string>).detail);
      if (!id || !ids.has(id)) return;
      requests.get(id)?.abort();
      const controller = new AbortController();
      requests.set(id, controller);
      try {
        const response = await fetch(`/api/listening?paper=${encodeURIComponent(id)}`, {
          credentials: "omit",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const { count } = await response.json();
        if (!controller.signal.aborted && Number.isSafeInteger(count) && count >= 0) {
          setUpdatedTotals((current) => ({ ...current, [id]: Math.max(count, current[id] ?? 0) }));
        }
      } catch {
        // A failed refresh leaves the last displayed total in place.
      } finally {
        if (requests.get(id) === controller) requests.delete(id);
      }
    }
    window.addEventListener("paperaloud:listen-counted", refresh);
    return () => {
      window.removeEventListener("paperaloud:listen-counted", refresh);
      requests.forEach((request) => request.abort());
    };
  }, [papers]);

  const { ordered: visible, mostPlayed } = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const matching = papers.filter((paper) => {
      const matchesTopic = topic === "All Papers" || paper.topic === topic;
      const matchesSearch =
        !normalized ||
        paper.title.toLowerCase().includes(normalized) ||
        paper.authors.some((author) => author.toLowerCase().includes(normalized));
      return matchesTopic && matchesSearch && (!date || publicationDay(paper) === date);
    });
    return orderPublications(matching, totals, sort);
  }, [papers, topic, query, date, totals, sort]);

  return (
    <section>
      <div className="mb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-sans text-xl font-medium tracking-[-0.02em]">Browse Papers</h2>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search title or author"
            aria-label="Search publications"
            className="h-10 w-full border-0 border-b border-[var(--line)] bg-transparent px-0 text-sm outline-none focus:border-[var(--accent)] sm:max-w-xs"
          />
        </div>
        <div className="mt-3 flex max-w-full flex-wrap items-center gap-x-5 gap-y-1">
          {filters.map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={`filter-button text-sm ${topic === label ? "active" : ""}`}
              onClick={() => setTopic(label)}
              aria-pressed={topic === label}
            >
              <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-x-4 gap-y-2">
          <select className="paper-list-select" aria-label="Filter by publication date" value={date}
            onChange={(event) => { setDate(event.target.value); setLimit(20); }}>
            <option value="">All dates</option>
            {dates.map((day) => <option value={day} key={day}>{formatListingDate(day)}</option>)}
          </select>
          <select className="paper-list-select" aria-label="Sort papers" value={sort}
            onChange={(event) => setSort(event.target.value === "chronology" ? "chronology" : "popularity")}>
            <option value="popularity">Popularity</option>
            <option value="chronology">Chronology</option>
          </select>
        </div>
      </div>

      {visible.slice(0, limit).map((paper) => {
        const count = listeningTotal(paper, totals);
        const isMostPlayed = paper.id === mostPlayed;
        const isExpanded = expanded === paper.id;
        return (
          <article className={`paper-row${isMostPlayed ? " paper-row-most-played" : ""}`} key={paper.id}>
            <div className="grid gap-4 md:grid-cols-[112px_minmax(0,1fr)]">
              <time className="col-start-1 row-start-1 pt-1 text-xs leading-5 text-[var(--muted)] md:col-start-1 md:row-start-1" dateTime={paper.listingDate ?? paper.submitted}>
                {paperDateLabel(paper.listingDate, paper.submitted)}
              </time>
              <div className="col-start-1 row-start-2 min-w-0 md:col-start-2 md:row-start-1">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">
                  {paper.topic}
                </p>
                <div className="paper-title-row">
                  <h3 className="max-w-3xl font-sans text-[21px] font-medium leading-[1.28] tracking-[-0.01em] md:text-[23px]">
                    <Link href={`/publication/${encodeURIComponent(paper.id)}`} className="hover:underline">
                      {paper.title}
                    </Link>
                  </h3>
                  <span className="paper-listening-count" aria-live="polite">
                    <Headphones size={16} strokeWidth={1.7} aria-hidden="true" />
                    <span>{count.toLocaleString("en-US")}</span>
                    <span className="sr-only"> listening points{isMostPlayed ? ", Most Played" : ""}</span>
                  </span>
                </div>
                <AuthorList authors={paper.authors} />
                {isExpanded && (
                  <p className="mt-4 max-w-3xl text-sm leading-7 text-[var(--ink)]">{paper.abstract}</p>
                )}
                <div className="mt-4"><PaperListeningModes paper={paper} /></div>
                <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-[var(--muted)]">
                  <span>arXiv:{paper.arxivId}</span>
                  <button
                    className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[var(--muted)]"
                    onClick={() => setExpanded(isExpanded ? null : paper.id)}
                    aria-expanded={isExpanded}
                  >
                    {isExpanded ? "Close abstract" : "View abstract"}
                    <ChevronDown size={13} className={isExpanded ? "rotate-180" : ""} />
                  </button>
                  <a className="inline-flex items-center gap-1 hover:text-[var(--ink)]" href={paper.absUrl} target="_blank" rel="noreferrer">
                    Original <ExternalLink size={12} />
                  </a>
                </div>
              </div>
            </div>
          </article>
        );
      })}

      {visible.length === 0 && (
        <p className="py-12 text-sm text-[var(--muted)]">No publications match this search.</p>
      )}
      {limit < visible.length && (
        <button
          className="primary-button mt-7"
          onClick={() => setLimit((value) => value + 20)}
        >
          Load more
        </button>
      )}
    </section>
  );
}
