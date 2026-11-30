import type { SummaryProviderConfig } from "./types";

export const SUMMARY_PROVIDER: SummaryProviderConfig = {
  id: "transformers-js",
  modelId: process.env.NEXT_PUBLIC_PAPERALOUND_SUMMARY_MODEL_ID ??
    process.env.NEXT_PUBLIC_AUDITORIA_SUMMARY_MODEL_ID ?? "Xenova/flan-t5-small",
  revision: process.env.NEXT_PUBLIC_PAPERALOUND_SUMMARY_MODEL_REVISION ??
    process.env.NEXT_PUBLIC_AUDITORIA_SUMMARY_MODEL_REVISION ??
    "311454e83bc784267fd7eef5940ee854144abbec",
  dtype: "q4",
};

export const SUMMARY_VERSION = "research-summary-v1";
