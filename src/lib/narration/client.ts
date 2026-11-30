import type { ScientificDocument } from "../document-schema";
import { cacheNarration, getCachedNarration, narrationCacheKey } from "./cache";
import type { NarrationDocument, NarrationOptions } from "./types";

type WorkerResponse = { result: NarrationDocument } | { error: string };

export function prepareNarrationInWorker(
  document: ScientificDocument,
  signal: AbortSignal,
  includeCaptions = false,
): Promise<NarrationDocument> {
  if (signal.aborted) return Promise.reject(new DOMException("Cancelled", "AbortError"));

  const options: NarrationOptions = {
    includeReferences: false,
    includeAcknowledgments: false,
    includeFigureCaptions: includeCaptions,
    includeTableCaptions: includeCaptions,
    includeTableRows: includeCaptions,
  };
  const key = narrationCacheKey(document, options);
  const cached = getCachedNarration(key);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve, reject) => {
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
      cacheNarration(key, event.data.result);
      resolve(event.data.result);
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error("Narration preparation worker failed."));
    };
    worker.postMessage({ document, options });
  });
}
