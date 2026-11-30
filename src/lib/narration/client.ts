import type { ScientificDocument } from "../document-schema";
import { cacheNarration, getCachedNarration, narrationCacheKey } from "./cache";
import type { NarrationDocument, NarrationOptions } from "./types";

type WorkerResponse = { result: NarrationDocument } | { error: string };

export function prepareNarrationInWorker(
  document: ScientificDocument,
  signal: AbortSignal,
  includeCaptions = false,
  onCacheWarning?: (message: string) => void,
): Promise<NarrationDocument> {
  if (signal.aborted) return Promise.reject(new DOMException("Cancelled", "AbortError"));

  const options: NarrationOptions = {
    includeReferences: false,
    includeAcknowledgments: true,
    includeFigureCaptions: includeCaptions,
    includeTableCaptions: includeCaptions,
    includeTableRows: includeCaptions,
  };
  const key = narrationCacheKey(document, options);
  return getCachedNarration(key)
    .catch((error: unknown) => {
      onCacheWarning?.(error instanceof Error ? error.message : "Narration cache is unavailable.");
      return undefined;
    })
    .then((cached) => {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (cached) return cached;
      return new Promise<NarrationDocument>((resolve, reject) => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url));
    const cleanup = () => {
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    };
    const cancel = () => {
      cleanup();
      reject(new DOMException("Cancelled", "AbortError"));
    };

    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      cleanup();
      if ("error" in event.data) {
        reject(new Error(event.data.error));
        return;
      }
      void cacheNarration(key, event.data.result).catch((error: unknown) => {
        onCacheWarning?.(error instanceof Error ? error.message : "Narration could not be cached.");
      });
      resolve(event.data.result);
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error("Narration preparation worker failed."));
    };
    worker.postMessage({ document, options });
      });
    });
}
