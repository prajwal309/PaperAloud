import type { NarrationDocument } from "../narration/types";
import type { NarrationSection } from "../narration/types";
import { cacheSummary, getCachedSummary, summaryCacheKey } from "./cache";
import type { SummaryProgress } from "./types";

type WorkerMessage =
  | { type: "progress"; requestId: number; progress: SummaryProgress }
  | { type: "section"; requestId: number; section: NarrationSection }
  | { type: "result"; requestId: number; result: { narration: NarrationDocument; wordCount: number } }
  | { type: "error"; requestId: number; error: string };

type PendingRequest = {
  resolve: (result: NarrationDocument) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: SummaryProgress) => void;
  onSection?: (section: NarrationSection) => void;
  signal: AbortSignal;
  cancel: () => void;
  cacheKey: string;
};

let worker: Worker | null = null;
let nextRequestId = 0;
const pending = new Map<number, PendingRequest>();

function failRequests(error: Error): void {
  for (const request of pending.values()) {
    request.signal.removeEventListener("abort", request.cancel);
    request.reject(error);
  }
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  instance.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const request = pending.get(event.data.requestId);
    if (!request) return;
    if (event.data.type === "progress") {
      request.onProgress?.(event.data.progress);
      return;
    }
    if (event.data.type === "section") {
      request.onSection?.(event.data.section);
      return;
    }
    pending.delete(event.data.requestId);
    request.signal.removeEventListener("abort", request.cancel);
    if (event.data.type === "error") request.reject(new Error(event.data.error));
    else {
      cacheSummary(request.cacheKey, event.data.result.narration);
      request.resolve(event.data.result.narration);
    }
  };
  instance.onerror = () => {
    instance.terminate();
    if (worker === instance) worker = null;
    failRequests(new Error("The local summarization worker failed. Please try again."));
  };
  worker = instance;
  return instance;
}

export function summarizeNarration(
  source: NarrationDocument,
  onProgress?: (progress: SummaryProgress) => void,
  signal?: AbortSignal,
  onSection?: (section: NarrationSection) => void,
): Promise<NarrationDocument> {
  const key = summaryCacheKey(source);
  const cached = getCachedSummary(key);
  if (cached) {
    cached.sections.forEach((section) => onSection?.(section));
    return Promise.resolve(cached);
  }
  if (signal?.aborted) return Promise.reject(new DOMException("Summary generation was cancelled.", "AbortError"));

  const instance = getWorker();
  const requestId = ++nextRequestId;
  return new Promise((resolve, reject) => {
    const activeSignal = signal ?? new AbortController().signal;
    const cancel = () => {
      instance.postMessage({ type: "cancel", requestId });
      pending.delete(requestId);
      reject(new DOMException("Summary generation was cancelled.", "AbortError"));
    };
    const request: PendingRequest = { resolve, reject, onProgress, onSection, signal: activeSignal, cancel, cacheKey: key };
    pending.set(requestId, request);
    activeSignal.addEventListener("abort", cancel, { once: true });
    instance.postMessage({ type: "summarize", requestId, source });
  });
}

export function terminateSummarizationWorker(): void {
  worker?.terminate();
  worker = null;
  failRequests(new DOMException("Summarization worker was terminated.", "AbortError"));
}
