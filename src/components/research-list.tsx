"use client";

import Link from "next/link";
import { Bookmark, ChevronDown, ExternalLink, Headphones } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { Publication, ResearchTopic } from "@/lib/research";
import { useLibrary } from "@/lib/library";
import { formatDurationEstimate } from "@/lib/narration/duration";
import { getCachedDuration, getDurationRevision, subscribeToDurationChanges } from "@/lib/narration/duration-cache";
import { AuthorList } from "./author-list";
import { useSpeechPlayer } from "./speech-player";

const filters: ResearchTopic[] = [
  "All Papers",
  "Exoplanet Atmospheres",
  "Detection and Characterization",
  "Planet Formation",
  "Stellar Astrophysics",
  "Habitability",
];

export function ResearchList({ papers }: { papers: Publication[] }) {
  useSyncExternalStore(subscribeToDurationChanges, getDurationRevision, () => 0);
  const [topic, setTopic] = useState<ResearchTopic>("All Papers");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const [expanded, setExpanded] = useState<string | null>(null);
  const { papers: saved, save } = useLibrary();
  const { listenPaper } = useSpeechPlayer();

  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return papers.filter((paper) => {
      const matchesTopic = topic === "All Papers" || paper.topic === topic;
      const matchesSearch =
        !normalized ||
        paper.title.toLowerCase().includes(normalized) ||
        paper.authors.some((author) => author.toLowerCase().includes(normalized));
      return matchesTopic && matchesSearch;
    });
  }, [papers, topic, query]);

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
          {filters.map((filter) => (
            <button
              key={filter}
              className={`filter-button text-sm ${topic === filter ? "active" : ""}`}
              onClick={() => setTopic(filter)}
            >
              {filter}
            </button>
          ))}
        </div>
      </div>

      {visible.slice(0, limit).map((paper) => {
        const isSaved = saved.some((item) => item.id === paper.id);
        const isExpanded = expanded === paper.id;
        const fullDuration = getCachedDuration(paper.id, "full");
        const conclusionDuration = getCachedDuration(paper.id, "conclusion");
        return (
          <article className="paper-row" key={paper.id}>
            <div className="grid grid-cols-[minmax(0,1fr)_38px] gap-4 md:grid-cols-[112px_minmax(0,1fr)_38px]">
              <time className="col-start-1 row-start-1 pt-1 text-xs leading-5 text-[var(--muted)] md:col-start-1 md:row-start-1" dateTime={paper.submitted}>
                {new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(
                  new Date(paper.submitted),
                )}
              </time>
              <div className="col-span-2 col-start-1 row-start-2 min-w-0 md:col-span-1 md:col-start-2 md:row-start-1">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">
                  {paper.topic}
                </p>
                <h3 className="max-w-3xl font-sans text-[21px] font-medium leading-[1.28] tracking-[-0.01em] md:text-[23px]">
                  <Link href={`/publication/${encodeURIComponent(paper.id)}`} className="hover:underline">
                    {paper.title}
                  </Link>
                </h3>
                <AuthorList authors={paper.authors} />
                {isExpanded && (
                  <p className="mt-4 max-w-3xl text-sm leading-7 text-[var(--ink)]">{paper.abstract}</p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className="primary-button min-h-10 gap-2" onClick={() => listenPaper(paper, "full")}>
                    <Headphones size={15} /> Full Paper{fullDuration ? ` · ${formatDurationEstimate(fullDuration.seconds, fullDuration.estimated)}` : ""}
                  </button>
                  <button className="secondary-button min-h-10 gap-2" onClick={() => listenPaper(paper, "conclusion")}>
                    <Headphones size={15} /> Conclusion{conclusionDuration ? ` · ${formatDurationEstimate(conclusionDuration.seconds, conclusionDuration.estimated)}` : ""}
                  </button>
                </div>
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
              <button
                className="icon-button col-start-2 row-start-1 justify-self-end md:col-start-3 md:row-start-1"
                onClick={() => save(paper)}
                aria-label={isSaved ? "Remove from My Library" : "Save to My Library"}
                title={isSaved ? "Remove from library" : "Save to library"}
              >
                <Bookmark size={18} fill={isSaved ? "currentColor" : "none"} strokeWidth={1.6} />
              </button>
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
