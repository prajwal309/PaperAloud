import { SUMMARY_PROVIDER } from "./config";
import { generateResearchSummary } from "./generate";
import type { NarrationDocument } from "../narration/types";
import type { NarrationSection } from "../narration/types";
import type { SummaryProgress } from "./types";

type SummaryRequest = { type: "summarize"; requestId: number; source: NarrationDocument };
type CancelRequest = { type: "cancel"; requestId: number };
type WorkerRequest = SummaryRequest | CancelRequest;

const controllers = new Map<number, AbortController>();
let queue = Promise.resolve();
let activeRequestId = 0;
let pipelinePromise: ReturnType<typeof createPipeline> | null = null;

function report(progress: SummaryProgress): void {
  self.postMessage({ type: "progress", requestId: activeRequestId, progress });
}

async function createPipeline(device: "webgpu" | "wasm") {
  const { env, pipeline } = await import("@huggingface/transformers");
  env.useBrowserCache = true;
  return pipeline("text2text-generation", SUMMARY_PROVIDER.modelId, {
    revision: SUMMARY_PROVIDER.revision,
    dtype: SUMMARY_PROVIDER.dtype,
    device,
    progress_callback: (event) => {
      if (event.status === "progress_total") {
        report({
          stage: "loading-model",
          completed: event.loaded,
          total: event.total,
          detail: `${SUMMARY_PROVIDER.modelId} · ${Math.round(event.progress)}%`,
        });
      } else if (event.status === "initiate" || event.status === "download") {
        report({ stage: "loading-model", detail: `Loading ${event.file}` });
      }
    },
  });
}

type LocalPipeline = Awaited<ReturnType<typeof createPipeline>>;

async function getPipeline(): Promise<LocalPipeline> {
  if (!pipelinePromise) {
    const hasWebGpu = "gpu" in navigator;
    pipelinePromise = (async () => {
      if (hasWebGpu) {
        try {
          report({ stage: "loading-model", detail: "Starting local WebGPU model…" });
          return await createPipeline("webgpu");
        } catch (error) {
          const reason = error instanceof Error ? ` (${error.message})` : "";
          report({ stage: "loading-model", detail: `WebGPU unavailable${reason}; initializing the WASM fallback…` });
        }
      }
      return createPipeline("wasm");
    })();
  }
  try {
    return await pipelinePromise;
  } catch (error) {
    pipelinePromise = null;
    throw error;
  }
}

async function run(request: SummaryRequest, controller: AbortController): Promise<void> {
  activeRequestId = request.requestId;
  try {
    if (controller.signal.aborted) return;
    report({ stage: "loading-model", detail: "Loading the local research-summary model…" });
    const summarizer = await getPipeline();
    if (controller.signal.aborted) return;
    report({ stage: "reading-paper", detail: "Reading the full prepared paper…" });
    const result = await generateResearchSummary(
      request.source,
      async (prompt, maxNewTokens) => {
        const output = await summarizer(prompt, { max_new_tokens: maxNewTokens, do_sample: false });
        return output[0]?.generated_text ?? "";
      },
      report,
      controller.signal,
        (section: NarrationSection) => {
          if (!controller.signal.aborted) {
            self.postMessage({ type: "section", requestId: request.requestId, section });
          }
        },
    );
    if (controller.signal.aborted) return;
    self.postMessage({ type: "result", requestId: request.requestId, result });
  } catch (error) {
    if (controller.signal.aborted) return;
    self.postMessage({
      type: "error",
      requestId: request.requestId,
      error: error instanceof Error ? error.message : "Local research-summary generation failed.",
    });
  } finally {
    controllers.delete(request.requestId);
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (request.type === "cancel") {
    controllers.get(request.requestId)?.abort();
    return;
  }
  const controller = new AbortController();
  controllers.set(request.requestId, controller);
  queue = queue.then(() => run(request, controller));
};
