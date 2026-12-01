import type { PhononTTS as PhononRuntime, SpeechStream as RuntimeStream, SpeechStats } from "phonon-tts";
import { MODEL_ID, MODEL_REVISION, VOICES } from "./types";
import type { Backend, Narrator, SpeechProgress } from "./types";
import type { Quant } from "phonon-tts";

export const POCKET_MODEL = `hf://${MODEL_ID}@${MODEL_REVISION}`;
export const VOICE_CATALOG_REVISION = "0ee17205f254b5abc43b266c8a0f215565c352f7";
export const POCKET_VOICES: Readonly<Record<Narrator, { name: string; url: string }>> = {
  female: {
    name: VOICES.female,
    url: `https://huggingface.co/gradium/phonon-voices/resolve/${VOICE_CATALOG_REVISION}/voices/NbpkqMVS3CJeq2j8.safetensors`,
  },
  male: {
    name: VOICES.male,
    url: `https://huggingface.co/gradium/phonon-voices/resolve/${VOICE_CATALOG_REVISION}/voices/LMDIYE0Oa377Qh6Z.safetensors`,
  },
};

export type PocketSpeechStream = {
  sampleRate: number;
  done: Promise<SpeechStats>;
  chunks: AsyncIterable<Float32Array>;
  cancel: () => void;
};

export type PocketEngineOptions = {
  quant?: Quant;
};

export class PocketEngine {
  readonly id: string;
  readonly quant: Quant;
  private runtime: PhononRuntime | null = null;
  private initialization: Promise<Backend> | null = null;
  private voiceLoads = new Map<Narrator, Promise<void>>();
  private streams = new Set<RuntimeStream>();

  constructor(options: PocketEngineOptions = {}) {
    this.quant = options.quant ?? "q8";
    this.id = `pocket-tts-phonon-31m-${this.quant}`;
  }

  get diagnostics() {
    if (!this.runtime) return null;
    return {
      device: this.runtime.device,
      deviceReason: this.runtime.deviceReason,
      threads: this.runtime.threads,
      threadsReason: this.runtime.threadsReason,
      sampleRate: this.runtime.sampleRate,
    };
  }

  available() {
    return typeof Worker !== "undefined" && typeof WebAssembly !== "undefined";
  }

  initialize(onProgress: (progress: SpeechProgress) => void): Promise<Backend> {
    if (this.runtime) return Promise.resolve(this.backend());
    if (this.initialization) return this.initialization;
    if (!this.available()) return Promise.reject(new Error("This browser does not support Web Workers or WebAssembly."));

    onProgress({ stage: "initializing" });
    const pending = this.load(onProgress);
    this.initialization = pending;
    void pending.catch(() => {
      if (this.initialization === pending) this.initialization = null;
    });
    return pending;
  }

  private async load(onProgress: (progress: SpeechProgress) => void): Promise<Backend> {
    const { PhononTTS } = await import("phonon-tts");
    const runtime = await PhononTTS.load({
      lang: "en",
      model: POCKET_MODEL,
      quant: this.quant,
      device: this.quant === "q8" ? "auto" : "cpu",
      cache: true,
      onProgress: ({ file, loaded, total, cached }) => {
        onProgress({ stage: "downloading", detail: file, loaded, total: total ?? undefined, cached });
      },
    });
    this.runtime = runtime;
    const backend = this.backend();
    onProgress({ stage: "ready", detail: backend });
    return backend;
  }

  private backend(): Backend {
    return this.runtime?.device === "webgpu" ? "webgpu" : "wasm";
  }

  async prepareVoice(voice: Narrator): Promise<void> {
    const runtime = this.runtime;
    if (!runtime) throw new Error("The speech engine has not been initialized.");
    if (runtime.voices.includes(POCKET_VOICES[voice].name)) return;
    let loading = this.voiceLoads.get(voice);
    if (!loading) {
      loading = runtime.addVoice(POCKET_VOICES[voice].name, POCKET_VOICES[voice].url);
      this.voiceLoads.set(voice, loading);
      void loading.catch(() => {
        if (this.voiceLoads.get(voice) === loading) this.voiceLoads.delete(voice);
      });
    }
    await loading;
  }

  async stream(text: string, voice: Narrator, signal?: AbortSignal): Promise<PocketSpeechStream> {
    if (signal?.aborted) throw new DOMException("Speech operation cancelled.", "AbortError");
    const runtime = this.runtime;
    if (!runtime) throw new Error("The speech engine has not been initialized.");
    await this.prepareVoice(voice);
    if (signal?.aborted) throw new DOMException("Speech operation cancelled.", "AbortError");

    const stream = runtime.stream(text, { voice: POCKET_VOICES[voice].name, signal });
    this.streams.add(stream);
    const done = stream.done.finally(() => this.streams.delete(stream));
    const chunks: AsyncIterable<Float32Array> = {
      async *[Symbol.asyncIterator]() {
        let completed = false;
        try {
          for await (const chunk of stream) yield chunk;
          completed = true;
        } finally {
          if (!completed) stream.cancel();
        }
      },
    };
    return { sampleRate: stream.sampleRate, done, chunks, cancel: () => stream.cancel() };
  }

  async warmup(voice: Narrator, signal?: AbortSignal): Promise<void> {
    const speech = await this.stream("Research.", voice, signal);
    try {
      for await (const _chunk of speech.chunks) {
        void _chunk;
        if (signal?.aborted) break;
      }
      await speech.done;
    } catch (error) {
      speech.cancel();
      await speech.done.catch(() => undefined);
      throw error;
    }
  }

  cancel() {
    for (const stream of this.streams) stream.cancel();
    this.streams.clear();
  }

  dispose() {
    this.cancel();
    this.runtime?.dispose();
    this.runtime = null;
    this.initialization = null;
    this.voiceLoads.clear();
  }
}
