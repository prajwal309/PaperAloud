"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import katex from "katex";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ExternalLink, Headphones, Search, Trash2 } from "lucide-react";
import type { Publication } from "@/lib/research";
import type { ScientificDocument } from "@/lib/document-schema";
import { cacheDocument, removeCachedDocument, getUploadedPdf, removeUploadedPdf } from "@/lib/document-cache";
import { extractPdfDocument } from "@/lib/pdf-extractor";
import { NarrationPreparation } from "./narration-preparation";
import { loadPublication } from "@/lib/load-publication";
import { useSpeechPlayer } from "./speech-player";
import { prepareNarrationInWorker } from "@/lib/narration/client";
import { getCachedSummary, summaryCacheKey } from "@/lib/summarization/cache";
import { cacheDuration, getCachedDuration, getDurationRevision, subscribeToDurationChanges } from "@/lib/summarization/duration-cache";
import { estimateNarrationSeconds, formatDurationEstimate } from "@/lib/summarization/duration";

type Props = {
  publication: Publication;
  uploadId?: string;
};

export function ReadingWorkspace({ publication, uploadId }: Props) {
  useSyncExternalStore(subscribeToDurationChanges, getDurationRevision, () => 0);
  const [document, setDocument] = useState<ScientificDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [speechWarning, setSpeechWarning] = useState("");
  const [query, setQuery] = useState("");
  const [fontSize, setFontSize] = useState(17);
  const [tocOpen, setTocOpen] = useState(true);
  const [durationError, setDurationError] = useState<{ documentId: string; message: string } | null>(null);
  const { listenDocument, preloadSpeech, player } = useSpeechPlayer();

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    void preloadSpeech().catch((caught: unknown) => {
      if (!cancelled) setSpeechWarning(`Speech model preloading failed; Listen will retry: ${caught instanceof Error ? caught.message : "unknown error"}`);
    });

    async function load() {
      try {
        setLoading(true);
        setError("");
        if (uploadId) {
          const uploaded = await getUploadedPdf(uploadId);
          if (!uploaded) throw new Error("This uploaded PDF is no longer available in browser storage.");
          const buffer = await uploaded.file.arrayBuffer();
          const extracted = await extractPdfDocument(buffer, {
            ...publication,
            id: uploadId,
            title: uploaded.name,
            authors: [],
            abstract: "",
          });
          extracted.adapter = "manual-pdf";
          await cacheDocument(extracted);
          if (!cancelled) setDocument(extracted);
          setLoading(false);
          return;
        }

        const extracted = await loadPublication(publication, controller.signal);
        if (!cancelled) setDocument(extracted);
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Document extraction failed.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [publication, preloadSpeech, uploadId]);

  useEffect(() => {
    if (!document) return;
    const controller = new AbortController();

    void prepareNarrationInWorker(document, controller.signal).then((prepared) => {
      if (controller.signal.aborted) return;
      const duration = { seconds: estimateNarrationSeconds(prepared), estimated: true };
      cacheDuration(document.id, "full", duration);
    }).catch((caught: unknown) => {
      if (!controller.signal.aborted) {
        setDurationError({
          documentId: document.id,
          message: caught instanceof Error ? caught.message : "The full-paper duration could not be estimated.",
        });
      }
    });

    void prepareNarrationInWorker(document, controller.signal, true).then((prepared) => {
      if (controller.signal.aborted) return;
      const summary = getCachedSummary(summaryCacheKey(prepared));
      if (!summary) return;
      const duration = { seconds: estimateNarrationSeconds(summary), estimated: true };
      cacheDuration(document.id, "summary", duration);
    }).catch((caught: unknown) => {
      if (!controller.signal.aborted) {
        setDurationError({
          documentId: document.id,
          message: caught instanceof Error ? caught.message : "The summary duration could not be estimated.",
        });
      }
    });

    return () => controller.abort();
  }, [document]);

  useEffect(() => {
    if (!document || player.documentId !== document.id || !player.timing) return;
    const duration = { seconds: player.timing.total, estimated: player.timing.estimated };
    cacheDuration(document.id, player.mode, duration);
  }, [document, player.documentId, player.mode, player.timing]);

  const searchableSections = useMemo(() => document?.sections ?? [], [document]);
  const visibleSections = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return searchableSections;
    return searchableSections.map((section) => ({
      ...section,
      paragraphs: section.paragraphs.filter((paragraph) =>
        `${section.title} ${paragraph.text}`.toLowerCase().includes(normalized),
      ),
    })).filter((section) => section.title.toLowerCase().includes(normalized) || section.paragraphs.length > 0);
  }, [query, searchableSections]);
  const fullDuration = document ? getCachedDuration(document.id, "full") : undefined;
  const summaryDuration = document ? getCachedDuration(document.id, "summary") : undefined;

  const removeCache = async () => {
    if (!uploadId) await removeCachedDocument(publication.id);
    else {
      await removeUploadedPdf(uploadId);
      await removeCachedDocument(uploadId);
    }
    setDocument(null);
  };

  return (
    <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-7 lg:px-8">
      <Link href={`/publication/${encodeURIComponent(publication.id)}`} className="inline-flex items-center gap-1 text-xs">
        <ChevronLeft size={14} /> Publication details
      </Link>
      <div className="mt-5 border-b border-[var(--line)] pb-5">
        <p className="eyebrow">{publication.topic}</p>
        <h1 className="mt-3 max-w-[900px] font-sans text-[28px] font-medium leading-[1.2] md:text-[36px]">{publication.title}</h1>
        <p className="author-list mt-3">{publication.authors.join(", ")}</p>
      </div>

      {loading && (
        <div className="mt-8 text-sm text-[var(--muted)]" role="status">Retrieving and structuring the publication…</div>
      )}
      {error && (
        <div className="mt-8 border border-[var(--line)] bg-[var(--surface)] p-5" role="alert">
          <p className="text-sm font-medium">Document extraction unsuccessful</p>
          <p className="mt-2 text-sm text-[var(--muted)]">{error}</p>
          <a className="mt-4 inline-flex items-center gap-1 text-sm" href={publication.absUrl} target="_blank" rel="noreferrer">
            Open original publication <ExternalLink size={13} />
          </a>
        </div>
      )}
      {speechWarning && <p className="mt-4 text-sm text-[var(--muted)]" role="status">{speechWarning}</p>}

      {document && (<>
        <div className="mt-5 grid max-w-3xl gap-3 sm:grid-cols-2">
          <button
            className="primary-button min-h-12 gap-2"
            onClick={() => listenDocument(document, "full")}
          >
            <Headphones size={17} />
            <span>Full Paper · {fullDuration ? formatDurationEstimate(fullDuration.seconds, fullDuration.estimated) : "Estimating…"}</span>
          </button>
          <button
            className="secondary-button min-h-12 gap-2"
            onClick={() => listenDocument(document, "summary")}
          >
            <Headphones size={17} />
            <span>Summary · {summaryDuration ? formatDurationEstimate(summaryDuration.seconds, summaryDuration.estimated) : "Duration unavailable"} <span className="font-normal">· AI-generated</span></span>
          </button>
        </div>
        <p className="mt-3 max-w-3xl text-xs leading-5 text-[var(--muted)]">
          The summary is generated on this device from accessible full-text content. Verify important claims, values, and caveats against the source.
        </p>
        {durationError?.documentId === document.id && <p className="mt-2 text-xs text-[var(--muted)]" role="status">{durationError.message}</p>}
        <div className="mt-6 grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)_190px]">
          <aside>
            <button className="flex w-full items-center justify-between border-b border-[var(--line)] py-3 text-sm font-medium" onClick={() => setTocOpen((open) => !open)}>
              Table of contents
              <ChevronDown size={16} className={tocOpen ? "rotate-180" : ""} />
            </button>
            {tocOpen && (
              <nav className="max-h-[65vh] overflow-y-auto py-3" aria-label="Document sections">
                {document.sections.map((section) => (
                  <a key={section.id} href={`#${section.id}`} className="block py-1.5 text-xs leading-5">
                    {section.title}
                  </a>
                ))}
              </nav>
            )}
          </aside>

          <article className="min-w-0">
            {document.warnings.length > 0 && (
              <div className="mb-6 border-l-2 border-[var(--champagne)] bg-[var(--surface)] px-4 py-3">
                {document.warnings.map((warning) => (
                  <p key={warning.code} className="text-xs leading-5 text-[var(--muted)]">{warning.message}</p>
                ))}
              </div>
            )}
            {visibleSections.map((section) => (
              <section id={section.id} key={section.id} className="scroll-mt-24 border-b border-[var(--line)] pb-8 pt-5">
                <h2 className="font-sans text-[21px] font-medium">{section.title}</h2>
                <div className="mt-4 space-y-5" style={{ fontSize }}>
                  {section.paragraphs.map((paragraph) => (
                    <p key={paragraph.id} className="leading-[1.72]">
                      {paragraph.text}
                    </p>
                  ))}
                </div>
              </section>
            ))}
            {document.figures.length > 0 && (
              <section className="border-b border-[var(--line)] py-7">
                <h2 className="text-sm font-semibold">Figures</h2>
                {document.figures.map((figure) => (
                  <details key={figure.id} className="mt-3 text-sm text-[var(--muted)]">
                    <summary>{figure.label ?? "Figure"}</summary>
                    <p className="mt-2 leading-7">{figure.caption}</p>
                  </details>
                ))}
              </section>
            )}
            {document.tables.length > 0 && (
              <section className="border-b border-[var(--line)] py-7">
                <h2 className="text-sm font-semibold">Tables</h2>
                {document.tables.map((table) => (
                  <details key={table.id} className="mt-3 text-sm text-[var(--muted)]">
                    <summary>{table.label ?? "Table"}</summary>
                    <p className="mt-2 leading-7">{table.caption}</p>
                  </details>
                ))}
              </section>
            )}
            {document.references.length > 0 && (
              <section className="py-7">
                <h2 className="text-sm font-semibold">References</h2>
                <ol className="mt-3 space-y-3 text-sm leading-7 text-[var(--muted)]">
                  {document.references.map((reference) => <li key={reference.id}>{reference.text}</li>)}
                </ol>
              </section>
            )}
            {document.mathExpressions.length > 0 && (
              <section className="py-7">
                <h2 className="text-sm font-semibold">Mathematical expressions</h2>
                {document.mathExpressions.slice(0, 12).map((expression, index) => (
                  <div
                    key={`math-${index}`}
                    className="mt-3 overflow-x-auto py-2"
                    dangerouslySetInnerHTML={{
                      __html: (() => {
                        try {
                          return katex.renderToString(expression, { throwOnError: false, displayMode: true });
                        } catch {
                          return expression;
                        }
                      })(),
                    }}
                  />
                ))}
              </section>
            )}
          </article>

          <aside className="lg:border-l lg:border-[var(--line)] lg:pl-5">
            <label className="block text-xs font-medium" htmlFor="document-search">
              <span className="mb-2 flex items-center gap-2"><Search size={13} /> Search document</span>
            </label>
            <input id="document-search" value={query} onChange={(event) => setQuery(event.target.value)} className="h-9 w-full border border-[var(--line)] bg-[var(--surface)] px-3 text-sm" />
            <div className="mt-5">
              <p className="text-xs font-medium">Reading size</p>
              <div className="mt-2 flex items-center gap-2">
                <button className="icon-button" onClick={() => setFontSize((size) => Math.max(14, size - 1))} aria-label="Decrease reading font size">A−</button>
                <span className="text-xs text-[var(--muted)]">{fontSize}px</span>
                <button className="icon-button" onClick={() => setFontSize((size) => Math.min(24, size + 1))} aria-label="Increase reading font size">A+</button>
              </div>
            </div>
            <a className="mt-5 inline-flex items-center gap-1 text-xs" href={publication.pdfUrl} target="_blank" rel="noreferrer">
              Original PDF <ExternalLink size={12} />
            </a>
            <button className="mt-5 flex items-center gap-2 text-xs text-[var(--muted)]" onClick={() => void removeCache()}>
              <Trash2 size={13} /> Remove cached document
            </button>
          </aside>
        </div>
        <NarrationPreparation key={`${document.id}-${document.extractedAt}`} document={document} />
      </>)}
    </main>
  );
}
