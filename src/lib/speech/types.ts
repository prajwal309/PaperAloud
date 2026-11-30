export type Narrator = "female" | "male";
export type Backend = "webgpu" | "wasm";

export type SpeechProgress = {
  stage: "initializing" | "downloading" | "ready";
  detail?: string;
  loaded?: number;
  total?: number;
  cached?: boolean;
};

export type SpeechAudio = { samples: Float32Array; sampleRate: number };

export const MODEL_ID = "gradium/phonon-31m-en";
export const MODEL_REVISION = "8f7a37c94a4c58b04c8287300c53f11d2e208eae";
export const MODEL_DTYPE = "q8";
export const SPEECH_PIPELINE_VERSION = "phonon-tts-0.8.0-en";
export const NORMALIZATION_VERSION = "2";
export const VOICES: Readonly<Record<Narrator, "Zoey" | "Easton">> = {
  female: "Zoey",
  male: "Easton",
};
