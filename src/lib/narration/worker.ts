import { prepareNarration } from "./prepare";
import type { ScientificDocument } from "../document-schema";
import type { NarrationOptions } from "./types";

self.onmessage = (event: MessageEvent<{ document: ScientificDocument; options: NarrationOptions }>) => {
  try {
    self.postMessage({ result: prepareNarration(event.data.document, event.data.options) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Narration preparation failed." });
  }
};
