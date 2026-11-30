"use client";

import { useEffect, useRef, useState } from "react";
import type { ScientificDocument } from "@/lib/document-schema";
import type { NarrationDocument, NarrationOptions } from "@/lib/narration/types";
import { cacheNarration, getCachedNarration, narrationCacheKey } from "@/lib/narration/cache";

type WorkerResponse = { result: NarrationDocument } | { error: string };

export function NarrationPreparation({ document }: { document: ScientificDocument }) {
  const [options, setOptions] = useState<NarrationOptions>({
    includeReferences: false,
    includeAcknowledgments: true,
    includeFigureCaptions: false,
    includeTableCaptions: false,
    includeTableRows: false,
  });
  const [result, setResult] = useState<NarrationDocument | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const workerRef = useRef<Worker | null>(null);
  const preparationIdRef = useRef(0);

  useEffect(() => () => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  const cancel = () => {
    preparationIdRef.current += 1;
    workerRef.current?.terminate();
    workerRef.current = null;
    setProcessing(false);
  };

  const changeOption = (key: keyof NarrationOptions, checked: boolean) => {
    cancel();
    setResult(null);
    setError("");
    setOptions((current) => ({ ...current, [key]: checked }));
  };

  const prepare = async () => {
    cancel();
    const preparationId = preparationIdRef.current;
    setResult(null);
    setError("");
    const key = narrationCacheKey(document, options);
    const cached = await getCachedNarration(key).catch((caught: unknown) => {
      setError(caught instanceof Error ? `Narration cache is unavailable: ${caught.message}` : "Narration cache is unavailable.");
      return undefined;
    });
    if (preparationId !== preparationIdRef.current) return;
    if (cached) {
      setResult(cached);
      return;
    }
    try {
      const worker = new Worker(new URL("../lib/narration/worker.ts", import.meta.url));
      workerRef.current = worker;
      setProcessing(true);
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (workerRef.current !== worker) return;
        if ("error" in event.data) setError(event.data.error);
        else {
          void cacheNarration(key, event.data.result).catch((caught: unknown) => {
            setError(caught instanceof Error ? `Narration could not be cached: ${caught.message}` : "Narration could not be cached.");
          });
          setResult(event.data.result);
        }
        worker.terminate();
        workerRef.current = null;
        setProcessing(false);
      };
      worker.onerror = () => {
        if (workerRef.current !== worker) return;
        worker.terminate();
        workerRef.current = null;
        setProcessing(false);
        setError("The preparation worker failed. Please try again.");
      };
      worker.postMessage({ document, options });
    } catch (caught) {
      cancel();
      setError(caught instanceof Error ? caught.message : "Could not start narration preparation.");
    }
  };

  return (
    <section className="mt-12 border-t border-[var(--line)] pt-7" aria-labelledby="narration-heading">
      <p className="eyebrow">Scientific text processing</p>
      <h2 id="narration-heading" className="mt-2 text-xl font-medium">Narration preparation</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
        Prepare a local, reviewable text draft. No audio is generated or sent to a service.
      </p>
      <fieldset className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-sm text-[var(--ink)]">
        <legend className="mb-2 text-xs font-medium">Include in the draft</legend>
        {([
          ["includeReferences", "References"],
          ["includeAcknowledgments", "Acknowledgments"],
          ["includeFigureCaptions", "Figure captions"],
          ["includeTableCaptions", "Table captions"],
        ] as const).map(([key, label]) => (
          <label key={key} className="flex items-center gap-2">
            <input type="checkbox" checked={options[key]} onChange={(event) => changeOption(key, event.target.checked)} />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="button" className="primary-button" disabled={processing} onClick={prepare}>
          {processing ? "Preparing…" : "Prepare narration text"}
        </button>
        {processing && <button type="button" className="text-sm underline" onClick={cancel}>Cancel</button>}
        <span role="status" className="text-xs text-[var(--muted)]">
          {processing ? "Processing in a background worker." : result ? `${result.sections.length} sections prepared.` : ""}
        </span>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-[var(--burgundy)]">{error}</p>}
      {result && (
        <div className="mt-7 max-w-4xl">
          {result.warnings.map((warning, index) => (
            <p key={`${warning.code}-${index}`} className="mb-3 border-l-2 border-[var(--champagne)] pl-3 text-sm text-[var(--muted)]">
              {warning.message}{warning.expression ? ` ${warning.expression}` : ""}
            </p>
          ))}
          {result.sections.length === 0 && <p className="text-sm text-[var(--muted)]">No text was available for preparation.</p>}
          {result.sections.map((section) => (
            <section key={section.id} className="border-t border-[var(--line)] py-5">
              <h3 className="text-base font-medium text-[var(--burgundy)]">{section.title}</h3>
              {section.segments.map((segment) => (
                <div key={segment.id} className="mt-4">
                  <p className="text-sm leading-7">{segment.narrationText}</p>
                  {segment.warnings.map((warning, index) => (
                    <p key={`${warning.code}-${index}`} className="mt-2 text-xs leading-5 text-[var(--burgundy)]">
                      Review: {warning.message}{warning.expression ? ` ${warning.expression}` : ""}
                    </p>
                  ))}
                  <details className="mt-2 text-xs text-[var(--muted)]">
                    <summary className="cursor-pointer">Original text{segment.sourcePage ? ` · page ${segment.sourcePage}` : ""}</summary>
                    <p className="mt-2 whitespace-pre-wrap leading-5">{segment.originalText}</p>
                  </details>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
