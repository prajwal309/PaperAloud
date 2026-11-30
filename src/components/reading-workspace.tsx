"use client";

import { useEffect, useMemo, useState } from "react";
import katex from "katex";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ExternalLink, Search, Trash2 } from "lucide-react";
import type { Publication } from "@/lib/research";
import type { ScientificDocument } from "@/lib/document-schema";
import { cacheDocument, removeCachedDocument, getUploadedPdf, removeUploadedPdf } from "@/lib/document-cache";
import { extractPdfDocument } from "@/lib/pdf-extractor";
import { NarrationPreparation } from "./narration-preparation";
import { loadPublication } from "@/lib/load-publication";
import { useSpeechPlayer } from "./speech-player";
import type { NarrationMode } from "@/lib/summarization/types";
import { estimateFullNarrationSeconds, formatDurationEstimate } from "@/lib/summarization/duration";

type Props = {
  publication: Publication;
  uploadId?: string;
};

export function ReadingWorkspace({ publication, uploadId }: Props) {
  const [document, setDocument] = useState<ScientificDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [speechWarning, setSpeechWarning] = useState("");
  const [query, setQuery] = useState("");
  const [fontSize, setFontSize] = useState(17);
  const [tocOpen, setTocOpen] = useState(true);
  const [narrationSelection, setNarrationSelection] = useState<{ documentId: string; mode: NarrationMode }>({
    documentId: "",
    mode: "full",
  });
  const narrationMode = narrationSelection.documentId === document?.id ? narrationSelection.mode : "full";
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
        <p className="author-list mt-3" title={publication.authors.join(", ")}>{publication.authors.join(", ")}</p>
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
        <fieldset className="mt-5 max-w-3xl">
          <legend className="eyebrow mb-2">Choose a narration</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 border border-[var(--line)] bg-[var(--surface)] p-4 has-[:checked]:border-[var(--burgundy)]">
              <input
                type="radio"
                name="narration-mode"
                value="full"
                checked={narrationMode === "full"}
                onChange={() => setNarrationSelection({ documentId: document.id, mode: "full" })}
                className="mt-1 accent-[var(--burgundy)]"
              />
              <span>
                <span className="block text-sm font-medium">Full Narration</span>
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  Complete paper · {formatDurationEstimate(estimateFullNarrationSeconds(document))}
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 border border-[var(--line)] bg-[var(--surface)] p-4 has-[:checked]:border-[var(--burgundy)]">
              <input
                type="radio"
                name="narration-mode"
                value="summary"
                checked={narrationMode === "summary"}
                onChange={() => setNarrationSelection({ documentId: document.id, mode: "summary" })}
                className="mt-1 accent-[var(--burgundy)]"
              />
              <span>
                <span className="block text-sm font-medium">Research Summary</span>
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  {player.mode === "summary" && player.summaryReady && player.title === document.metadata.title && player.timing
                    ? formatDurationEstimate(player.timing.total)
                    : "~3–5 min"} · AI-generated
                </span>
              </span>
            </label>
          </div>
          {narrationMode === "summary" && (
            <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
              Generated locally from the accessible paper text. First use downloads about 165 MiB to this device; the model is cached for later use. Verify important claims and values against the source.
            </p>
          )}
        </fieldset>
        <button className="primary-button mt-4" onClick={() => listenDocument(document, narrationMode)}>
          Listen to {narrationMode === "full" ? "full narration" : "research summary"}
        </button>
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
