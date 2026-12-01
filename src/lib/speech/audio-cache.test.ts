import { describe, expect, it } from "vitest";
import { audioKey } from "./audio-cache";
import { MODEL_DTYPE, MODEL_ID, MODEL_REVISION, NORMALIZATION_VERSION, SPEECH_PIPELINE_VERSION, VOICES } from "./types";

describe("speech cache compatibility", () => {
  it("does not reuse audio made by the old q8 phonemization pipeline", async () => {
    const text = "Hello, this is a test.";
    const oldData = JSON.stringify(["paper", "v1", "segment", text, NORMALIZATION_VERSION, MODEL_ID, MODEL_REVISION, "q8", VOICES.female, 1]);
    const oldHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(oldData));
    const oldKey = Array.from(new Uint8Array(oldHash), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const female = await audioKey("paper", "v1", "segment", text, "female");
    const male = await audioKey("paper", "v1", "segment", text, "male");
    const conclusion = await audioKey("paper", "v1", "segment", text, "female", "conclusion");
    const abstract = await audioKey("paper", "v1", "segment", text, "female", "abstract");
    expect(female).not.toBe(oldKey);
    expect(male).not.toBe(female);
    expect(conclusion).not.toBe(female);
    expect(abstract).not.toBe(female);
    expect(abstract).not.toBe(conclusion);
  });

  it("invalidates old conclusion audio without changing full-paper or abstract keys", async () => {
    const oldKey = async (mode: string) => {
      const data = JSON.stringify(["paper", "v1", mode, "segment", "Text", NORMALIZATION_VERSION, MODEL_ID, MODEL_REVISION, MODEL_DTYPE, SPEECH_PIPELINE_VERSION, VOICES.female, 1]);
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
      return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
    };
    expect(await audioKey("paper", "v1", "segment", "Text", "female", "conclusion")).not.toBe(await oldKey("conclusion"));
    expect(await audioKey("paper", "v1", "segment", "Text", "female", "full")).toBe(await oldKey("full"));
    expect(await audioKey("paper", "v1", "segment", "Text", "female", "abstract")).toBe(await oldKey("abstract"));
  });
});
