import type { NarrationDocument } from "../narration/types";

export type NarrationMode = "full" | "summary";

export type SummaryProviderConfig = {
  id: "transformers-js";
  modelId: string;
  revision: string;
  dtype: "q4";
};

export type SummaryProgress = {
  stage: "loading-model" | "reading-paper" | "condensing-evidence" | "writing-sections";
  completed?: number;
  total?: number;
  detail?: string;
};

export type SummaryGenerator = (
  prompt: string,
  maxNewTokens: number,
) => Promise<string>;

export type SummarySectionKey =
  | "central-idea"
  | "motivation-question"
  | "methodology"
  | "major-findings"
  | "novelty-limitations"
  | "implications";

export type SummarySection = {
  id: SummarySectionKey;
  title: string;
  prompt: string;
};

export type ResearchSummary = {
  narration: NarrationDocument;
  wordCount: number;
};
