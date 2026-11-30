"use client";

import { useEffect, useRef, useState } from "react";
import { PocketEngine } from "@/lib/speech/pocket-engine";
import type { Backend, Narrator } from "@/lib/speech/types";
import type { Quant } from "phonon-tts";
import { audioIntegrity, summarize } from "@/lib/speech/benchmark";
import { AudioRingOutput } from "@/lib/speech/audio-ring-output";

const scientificText =
  "Across 1,248 spectra, the median redshift was z = 2.73 ± 0.04. " +
  "The team compared H₂O and CO₂ absorption near 4.3 μm, then fit the relation F(λ) = A·λ⁻² + C. " +
  "At 95% confidence, the signal-to-noise ratio (SNR) exceeded 12.5; p < 0.001, and the 3.2 × 10⁶ M☉ estimate remained stable.";

type Asset = { loaded: number; total: number | null; cached: boolean };
type Trial = {
  quant: Quant;
  voice: Narrator;
  repetition: number;
  requestToPlaybackMs: number;
  clickToPlaybackMs: number | null;
  firstPcmMs: number;
  generationMs: number;
  audioSeconds: number;
  rtf: number;
  interruptions: number;
  interruptionMs: number;
  integrity: ReturnType<typeof audioIntegrity>;
  runtimeFirstAudioMs: number | null;
};
type Variant = {
  quant: Quant;
  backend: Backend;
  coldInitializationMs: number;
  warmInitializationMs: number[];
  assets: Record<string, Asset>;
  downloadBytes: number;
  weightsBytes: number | null;
  diagnostics: NonNullable<PocketEngine["diagnostics"]> | null;
  trials: Trial[];
};
type Results = {
  startedAt: string;
  userAgent: string;
  hardwareConcurrency: number;
  crossOriginIsolated: boolean;
  peakJsHeapBytes: number | null;
  memoryNote: string;
  workload: string;
  variants: Variant[];
};
type QualityRatings = Record<Narrator, { pronunciation: number; naturalness: number }>;

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function summarizeTrials(trials: Trial[]) {
  return {
    requestToPlaybackMs: summarize(trials.map((trial) => trial.requestToPlaybackMs)),
    firstPcmMs: summarize(trials.map((trial) => trial.firstPcmMs)),
    generationMs: summarize(trials.map((trial) => trial.generationMs)),
    realTimeFactor: summarize(trials.map((trial) => trial.rtf)),
    interruptions: summarize(trials.map((trial) => trial.interruptions)),
    interruptionMs: summarize(trials.map((trial) => trial.interruptionMs)),
    clickToPlaybackMs: summarize(trials.flatMap((trial) => trial.clickToPlaybackMs === null ? [] : [trial.clickToPlaybackMs])),
  };
}

function mb(bytes: number | null) {
  return bytes === null ? "Not reported" : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function concatenatePcm(chunks: Float32Array[], length: number) {
  const result = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export function Benchmark() {
  const engineRef = useRef<PocketEngine | null>(null);
  const outputRef = useRef<AudioRingOutput | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const clickAtRef = useRef(0);
  const [status, setStatus] = useState("Ready. A first run downloads model files only if they are not cached.");
  const [repetitions, setRepetitions] = useState(3);
  const [compareF32, setCompareF32] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Results | null>(null);
  const [ratings, setRatings] = useState<QualityRatings>({
    female: { pronunciation: 0, naturalness: 0 },
    male: { pronunciation: 0, naturalness: 0 },
  });
  const [current, setCurrent] = useState("");

  useEffect(() => () => {
    abortRef.current?.abort();
    engineRef.current?.dispose();
    outputRef.current?.dispose();
    void contextRef.current?.close();
  }, []);

  const run = async () => {
    setRunning(true);
    setResults(null);
    setRatings({
      female: { pronunciation: 0, naturalness: 0 },
      male: { pronunciation: 0, naturalness: 0 },
    });
    const startedAt = new Date().toISOString();
    const clickedAt = performance.now();
    clickAtRef.current = clickedAt;
    const controller = new AbortController();
    abortRef.current = controller;
    const variants: Variant[] = [];
    let activeGeneration = 0;
    let playbackStart: (() => void) | null = null;
    let playbackEnd: (() => void) | null = null;
    let playbackStartTime = 0;
    let interrupted = 0;
    let interruptionMs = 0;
    let peakJsHeapBytes: number | null = null;
    const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const sampleMemory = () => {
      if (memory) peakJsHeapBytes = Math.max(peakJsHeapBytes ?? 0, memory.usedJSHeapSize);
    };
    const memoryTimer = window.setInterval(sampleMemory, 250);
    sampleMemory();

    try {
      const context = contextRef.current ??= new AudioContext();
      await context.resume();
      if (!outputRef.current) {
        outputRef.current = await AudioRingOutput.create(context, context.destination, {
          onStarted: () => {
            playbackStartTime = performance.now();
            playbackStart?.();
          },
          onProgress: () => {},
          onSegmentEnded: () => {},
          onUnderrun: (durationMs) => {
            interrupted++;
            interruptionMs += durationMs;
          },
          onEnded: () => playbackEnd?.(),
        });
      }

      const quants: Quant[] = compareF32 ? ["q8", "f32"] : ["q8"];
      for (const quant of quants) {
        if (controller.signal.aborted) break;
        const assets: Record<string, Asset> = {};
        const cold = new PocketEngine({ quant });
        engineRef.current = cold;
        setCurrent(`${quant.toUpperCase()}: measuring initialization`);
        const coldStart = performance.now();
        const backend = await cold.initialize(({ stage, detail, loaded, total, cached }) => {
          if (stage === "downloading" && detail) {
            const previous = assets[detail];
            assets[detail] = {
              loaded: Math.max(previous?.loaded ?? 0, loaded ?? 0),
              total: total ?? previous?.total ?? null,
              cached: cached ?? previous?.cached ?? false,
            };
          }
          setStatus(`${quant.toUpperCase()} ${stage}${detail ? `: ${detail}` : ""}${total && loaded !== undefined ? ` (${Math.round(loaded / total * 100)}%)` : ""}`);
        });
        const coldInitializationMs = performance.now() - coldStart;
        const coldDiagnostics = cold.diagnostics;
        const downloadBytes = Object.values(assets).reduce((sum, asset) => sum + (asset.total ?? 0), 0);
        const weightsBytes = assets.weights?.total ?? null;
        cold.dispose();
        engineRef.current = null;

        const warmInitializationMs: number[] = [];
        let engine: PocketEngine | null = null;
        for (let repetition = 0; repetition < repetitions; repetition++) {
          if (controller.signal.aborted) break;
          const warm = new PocketEngine({ quant });
          setCurrent(`${quant.toUpperCase()}: warm initialization ${repetition + 1}/${repetitions}`);
          const warmStart = performance.now();
          await warm.initialize(() => {});
          warmInitializationMs.push(performance.now() - warmStart);
          engine?.dispose();
          engine = warm;
        }
        if (!engine) break;
        engineRef.current = engine;
        await Promise.all([engine.prepareVoice("female"), engine.prepareVoice("male")]);
        const diagnostics = engine.diagnostics ?? coldDiagnostics;
        const trials: Trial[] = [];
        const voiceOrder: Narrator[] = ["female", "male"];
        for (let repetition = 0; repetition < repetitions; repetition++) {
          const order = repetition % 2 ? [...voiceOrder].reverse() : voiceOrder;
          for (const voice of order) {
            if (controller.signal.aborted) break;
            setCurrent(`${quant.toUpperCase()}: ${voice} voice, sample ${repetition + 1}/${repetitions}`);
            const output = outputRef.current!;
            activeGeneration++;
            output.reset(activeGeneration);
            output.setSpeed(1);
            output.setStartThreshold(0.16);
            interrupted = 0;
            interruptionMs = 0;
            let resolveStart: (() => void) | null = null;
            let resolveEnd: (() => void) | null = null;
            const started = new Promise<void>((resolve) => { resolveStart = resolve; });
            const ended = new Promise<void>((resolve) => { resolveEnd = resolve; });
            playbackStart = () => resolveStart?.();
            playbackEnd = () => resolveEnd?.();
            output.beginSegment(0, 0);
            output.start();
            const requestStarted = performance.now();
            const speech = await engine.stream(scientificText, voice, controller.signal);
            let firstPcmMs: number | null = null;
            let sampleCount = 0;
            const chunks: Float32Array[] = [];
            for await (const chunk of speech.chunks) {
              if (firstPcmMs === null) firstPcmMs = performance.now() - requestStarted;
              chunks.push(chunk.slice());
              sampleCount += chunk.length;
              await output.enqueue(chunk);
              sampleMemory();
            }
            const stats = await speech.done;
            const wallGenerationMs = performance.now() - requestStarted;
            const audioSeconds = sampleCount / speech.sampleRate;
            const generationMs = stats.totalMs ?? wallGenerationMs;
            const integrity = audioIntegrity(concatenatePcm(chunks, sampleCount));
            output.endSegment(0);
            output.finish();
            const timeout = window.setTimeout(() => resolveEnd?.(), Math.max(12000, audioSeconds * 4000));
            await Promise.race([started, new Promise<void>((_, reject) => {
              window.setTimeout(() => reject(new Error("Playback did not start in time.")), 12000);
            })]);
            const playbackDelay = playbackStartTime - requestStarted;
            await Promise.race([ended, new Promise<void>((_, reject) => {
              window.setTimeout(() => reject(new Error("Playback did not finish in time.")), Math.max(12000, audioSeconds * 4000));
            })]);
            window.clearTimeout(timeout);
            trials.push({
              quant,
              voice,
              repetition: repetition + 1,
              requestToPlaybackMs: playbackDelay,
              clickToPlaybackMs: repetition === 0 && voice === order[0] && quant === quants[0]
                ? playbackStartTime - clickAtRef.current
                : null,
              firstPcmMs: firstPcmMs ?? 0,
              generationMs,
              audioSeconds,
              rtf: generationMs / 1000 / Math.max(audioSeconds, 0.001),
              interruptions: interrupted,
              interruptionMs,
              integrity,
              runtimeFirstAudioMs: stats.firstAudioMs ?? null,
            });
          }
        }
        variants.push({
          quant,
          backend,
          coldInitializationMs,
          warmInitializationMs,
          assets,
          downloadBytes,
          weightsBytes,
          diagnostics,
          trials,
        });
        engine.dispose();
        engineRef.current = null;
      }

      setResults({
        startedAt,
        userAgent: navigator.userAgent,
        hardwareConcurrency: navigator.hardwareConcurrency,
        crossOriginIsolated: window.crossOriginIsolated,
        peakJsHeapBytes,
        memoryNote: memory ? "Chrome-reported JS heap only; WASM and GPU allocations are not exposed by this API." : "Browser does not expose a JavaScript heap measurement.",
        workload: scientificText,
        variants,
      });
      setStatus(controller.signal.aborted ? "Benchmark cancelled; partial measurements are shown." : "Benchmark complete. Run again in a fresh browser profile for an asset-cold measurement.");
    } catch (caught) {
      if (controller.signal.aborted) setStatus("Benchmark cancelled.");
      else setStatus(`Benchmark failed: ${caught instanceof Error ? caught.message : String(caught)}`);
      if (variants.length) {
        setResults({
          startedAt,
          userAgent: navigator.userAgent,
          hardwareConcurrency: navigator.hardwareConcurrency,
          crossOriginIsolated: window.crossOriginIsolated,
          peakJsHeapBytes,
          memoryNote: memory ? "Chrome-reported JS heap only; WASM and GPU allocations are not exposed by this API." : "Browser does not expose a JavaScript heap measurement.",
          workload: scientificText,
          variants,
        });
      }
    } finally {
      window.clearInterval(memoryTimer);
      abortRef.current = null;
      engineRef.current?.dispose();
      engineRef.current = null;
      outputRef.current?.reset(++activeGeneration);
      setRunning(false);
      setCurrent("");
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    engineRef.current?.cancel();
  };

  const updateRating = (voice: Narrator, key: "pronunciation" | "naturalness", value: number) => {
    setRatings((previous) => ({ ...previous, [voice]: { ...previous[voice], [key]: value } }));
  };

  return (
    <main className="mx-auto w-full max-w-[900px] flex-1 px-5 py-10 lg:px-8">
      <p className="eyebrow">On-device performance</p>
      <h1 className="mt-4 font-sans text-3xl font-medium">Pocket TTS benchmark</h1>
      <p className="mt-4 text-sm leading-7 text-[var(--muted)]">
        This page measures actual browser inference and audible playback. It compares q8 and f32
        weights for the same public 31M English checkpoint; f32 is CPU-only and downloads a larger
        file. Model files stay in the browser Cache API. The benchmark never deletes existing caches.
      </p>
      <section className="my-6 border-y border-[var(--line)] py-5">
        <h2 className="text-lg font-medium">Scientific test paragraph</h2>
        <p className="mt-2 text-sm leading-7 text-[var(--muted)]">{scientificText}</p>
        <p className="mt-3 text-xs leading-5 text-[var(--muted)]">The benchmark presents both predefined voices. Rate pronunciation accuracy and naturalness after listening; subjective ratings are not automated.</p>
      </section>
      <div className="flex flex-wrap items-center gap-5">
        <label className="text-sm">Repeated trials
          <input className="ml-2 w-16 border border-[var(--line)] p-1" type="number" min="1" max="5" value={repetitions} disabled={running} onChange={(event) => setRepetitions(Math.max(1, Math.min(5, Number(event.target.value) || 1)))} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={compareF32} disabled={running} onChange={(event) => setCompareF32(event.target.checked)} />
          Compare f32 (extra download; CPU only)
        </label>
        <button className="primary-button" disabled={running} onClick={() => void run()}>Run benchmark</button>
        {running && <button className="underline" onClick={cancel}>Cancel</button>}
      </div>
      <p className="mt-4 text-sm" role="status">{current ? `${current}. ` : ""}{status}</p>

      {results && <section className="mt-8">
        <pre data-testid="benchmark-results" hidden>{JSON.stringify({ ...results, ratings })}</pre>
        <h2 className="text-xl font-medium">Observed results</h2>
        <p className="mt-2 text-xs leading-5 text-[var(--muted)]">Median, population standard deviation and 95th percentile are calculated from the repeated trials shown below. Download totals use browser-reported content lengths; a cache hit is not a network transfer.</p>
        <div className="mt-4 grid gap-6">
          {results.variants.map((variant) => {
            const summaries = Object.fromEntries((["female", "male"] as const).map((voice) => [
              voice,
              summarizeTrials(variant.trials.filter((trial) => trial.voice === voice)),
            ]));
            return (
              <article key={variant.quant} className="border-y border-[var(--line)] py-5">
                <h3 className="text-lg font-medium">31M checkpoint · {variant.quant.toUpperCase()}</h3>
                <p className="mt-2 text-sm">Backend: {variant.diagnostics?.device ?? variant.backend} ({variant.diagnostics?.deviceReason ?? "runtime-selected"}); CPU threads: {variant.diagnostics?.threads ?? "not reported"}.</p>
                <p className="mt-1 text-sm">Model weights: {mb(variant.weightsBytes)} · reported model assets: {mb(variant.downloadBytes)} · cold init: {variant.coldInitializationMs.toFixed(0)} ms · warm init median: {summarize(variant.warmInitializationMs)?.median.toFixed(0) ?? "—"} ms · peak JS heap: {mb(results.peakJsHeapBytes)}</p>
                <p className="mt-1 text-xs text-[var(--muted)]">{results.memoryNote}</p>
                <pre className="mt-4 overflow-auto text-xs">{JSON.stringify(summaries, null, 2)}</pre>
                <details className="mt-3 text-xs">
                  <summary className="cursor-pointer">Download measurements and individual trials</summary>
                  <pre className="mt-2 overflow-auto">{JSON.stringify({ assets: variant.assets, trials: variant.trials }, null, 2)}</pre>
                </details>
              </article>
            );
          })}
        </div>

        <section className="mt-7 border-y border-[var(--line)] py-5">
          <h3 className="text-lg font-medium">Your speech quality ratings</h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {(["female", "male"] as const).map((voice) => (
              <fieldset key={voice} className="grid gap-2 text-sm">
                <legend className="font-medium">{voice === "female" ? "Female · Zoey" : "Male · Easton"}</legend>
                {(["pronunciation", "naturalness"] as const).map((key) => (
                  <label key={key} className="flex items-center justify-between gap-3">
                    {key === "pronunciation" ? "Scientific pronunciation" : "Naturalness"}
                    <select className="border border-[var(--line)] p-1" value={ratings[voice][key]} onChange={(event) => updateRating(voice, key, Number(event.target.value))}>
                      <option value={0}>Not rated</option>
                      {[1, 2, 3, 4, 5].map((score) => <option key={score} value={score}>{score} / 5</option>)}
                    </select>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </section>
        <div className="mt-5 flex flex-wrap gap-4">
          <button className="primary-button" onClick={() => download("paperaloud-pocket-tts-benchmark.json", JSON.stringify({ ...results, ratings }, null, 2), "application/json")}>Export JSON</button>
          <button className="primary-button" onClick={() => {
            const rows = results.variants.flatMap((variant) => variant.trials.map((trial) =>
              [trial.quant, trial.voice, trial.repetition, trial.requestToPlaybackMs, trial.clickToPlaybackMs ?? "", trial.firstPcmMs, trial.generationMs, trial.audioSeconds, trial.rtf, trial.interruptions, trial.interruptionMs, ratings[trial.voice].pronunciation, ratings[trial.voice].naturalness].join(","),
            ));
            download("paperaloud-pocket-tts-benchmark.csv", ["quant,voice,repetition,requestToPlaybackMs,clickToPlaybackMs,firstPcmMs,generationMs,audioSeconds,rtf,interruptions,interruptionMs,pronunciationRating,naturalnessRating", ...rows].join("\n"), "text/csv");
          }}>Export CSV</button>
        </div>
      </section>}
      <aside className="mt-10 border-t border-[var(--line)] pt-5 text-xs leading-6 text-[var(--muted)]">
        Pocket TTS English checkpoints smaller than 31M are gated or not confirmed compatible with
        this browser runtime. The public 40M English checkpoint is gated on Hugging Face and its
        CC BY-NC 4.0 license is not suitable for general deployment, so it is intentionally excluded.
        q8/f32 compare quantization of the same model, not different parameter counts.
      </aside>
    </main>
  );
}
