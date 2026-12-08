"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Publication } from "@/lib/research";
import type { ScientificDocument } from "@/lib/document-schema";
import { extractConclusionNarration } from "@/lib/narration/conclusion";
import { abstractDocument, metadataDocument } from "@/lib/narration/abstract";
import type { NarrationMode } from "@/lib/narration/types";
import type { Backend, Narrator, SpeechAudio } from "@/lib/speech/types";
import { PocketEngine } from "@/lib/speech/pocket-engine";
import { AudioRingOutput } from "@/lib/speech/audio-ring-output";
import { audioKey, clearAudio, clearModels, readAudio, writeAudio } from "@/lib/speech/audio-cache";
import { speechSegments } from "@/lib/speech/segments";
import { introductionSegment } from "@/lib/speech/introduction";
import { prepareNarrationInWorker } from "@/lib/narration/client";
import { hasAccessibleFullText } from "@/lib/narration/prepare";
import { locateTime, segmentDuration, timeline } from "@/lib/speech/buffering";
import type { SpeechSegment } from "@/lib/speech/segments";
import { loadPublication } from "@/lib/load-publication";
import { PDF_EXTRACTION_VERSION } from "@/lib/pdf-extractor";
import { speechPerformance } from "@/lib/speech/performance";
import { cacheDuration } from "@/lib/narration/duration-cache";
import { estimateAvailableDurations } from "@/lib/narration/duration";
import { AudioPlayer } from "./audio-player";
import { createListeningMeter, type ListeningChallenge } from "@/lib/listening/client";
import type { PlayerView } from "./audio-player";

type PlaybackCheckpoint = { index: number; offset: number; finished: boolean };

type Session = {
  id: number;
  document: ScientificDocument;
  mode: NarrationMode;
  progressKey: string;
  segments: SpeechSegment[];
  index: number;
  offset: number;
  complete: boolean;
  waiters: Set<() => void>;
  meter: ReturnType<typeof createListeningMeter>;
  shortEligible: boolean;
  playbackStarted: boolean;
};

type PlayerActions = {
  listenPaper: (paper: Publication, mode?: NarrationMode) => void;
  listenDocument: (document: ScientificDocument, mode?: NarrationMode) => void;
  player: PlayerView;
};

const PlayerContext = createContext<PlayerActions | null>(null);

export function useSpeechPlayer() {
  const context = useContext(PlayerContext);
  if (!context) throw new Error("Speech player is not available.");
  return context;
}

function concatenate(chunks: Float32Array[], length: number): Float32Array {
  const result = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function notifySession(session: Session): void {
  for (const wake of [...session.waiters]) wake();
}

function waitForSessionUpdate(session: Session, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      session.waiters.delete(wake);
      signal.removeEventListener("abort", cancel);
    };
    const wake = () => {
      cleanup();
      resolve();
    };
    const cancel = () => {
      cleanup();
      reject(new DOMException("Playback was cancelled.", "AbortError"));
    };
    session.waiters.add(wake);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
  });
}

export function SpeechPlayerProvider({ children }: { children: React.ReactNode }) {
  const engineRef = useRef<PocketEngine | null>(null);
  const initRef = useRef<Promise<Backend> | null>(null);
  const modelClearRef = useRef<Promise<void> | null>(null);
  const preloadAbortRef = useRef<AbortController | null>(null);
  const warmupAbortRef = useRef<AbortController | null>(null);
  const cleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const outputRef = useRef<AudioRingOutput | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const activeRequestRef = useRef<string | null>(null);
  const progressByModeRef = useRef(new Map<string, PlaybackCheckpoint>());
  const abortRef = useRef<AbortController | null>(null);
  const preparationAbortRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const startedAtRef = useRef(0);
  const voiceRef = useRef<Narrator>("female");
  const speedRef = useRef(1);
  const volumeRef = useRef(1);
  const mutedRef = useRef(false);
  const wantsPlaybackRef = useRef(false);
  const playingRef = useRef(false);
  const completedRef = useRef(new Set<number>());
  const durationRef = useRef(new Map<number, number>());
  const underrunsRef = useRef(0);

  const [listeningChallenge, setListeningChallenge] = useState<ListeningChallenge | null>(null);
  const [documentId, setDocumentId] = useState("");
  const [title, setTitle] = useState("");
  const [authors, setAuthors] = useState<string[]>([]);
  const [mode, setMode] = useState<NarrationMode>("full");
  const [chapters, setChapters] = useState<{ id: string; title: string; index: number }[]>([]);
  const [buffered, setBuffered] = useState<number[]>([]);
  const [completed, setCompleted] = useState<number[]>([]);
  const [generating, setGenerating] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [segment, setSegment] = useState<SpeechSegment | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [notice, setNotice] = useState("");
  const [voice, setVoice] = useState<Narrator>("female");
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState({ index: 0, total: 0, elapsed: 0, duration: 0 });
  const [timing, setTiming] = useState<ReturnType<typeof timeline> | null>(null);

  const ensureEngine = useCallback(async () => {
    if (modelClearRef.current) await modelClearRef.current;
    const engine = engineRef.current ??= new PocketEngine();
    if (!initRef.current) {
      const initializationStarted = performance.now();
      initRef.current = engine.initialize((progress) => {
        const session = sessionRef.current;
        if (progress.stage === "ready" && session) {
          speechPerformance({
            stage: "model-initialization-end",
            session: session.id,
            durationMs: performance.now() - initializationStarted,
            backend: progress.detail,
          });
        }
        if (!session || !wantsPlaybackRef.current) return;
        if (progress.stage === "downloading" && progress.total && progress.loaded !== undefined) {
          setStatus(`Downloading ${progress.detail ?? "speech model"}: ${Math.round(progress.loaded / progress.total * 100)}%`);
        } else if (progress.stage === "initializing") setStatus("Initializing speech model…");
      });
    }
    const pending = initRef.current;
    try {
      await pending;
    } catch (caught) {
      if (initRef.current === pending) initRef.current = null;
      throw caught;
    }
    return engine;
  }, []);

  const ensureOutput = useCallback(async () => {
    const context = contextRef.current ??= new AudioContext();
    if (!gainRef.current) {
      gainRef.current = context.createGain();
      gainRef.current.gain.value = mutedRef.current ? 0 : volumeRef.current;
      gainRef.current.connect(context.destination);
    }
    if (!outputRef.current) {
      const output = await AudioRingOutput.create(context, gainRef.current, {
        onStarted: () => {
          const current = sessionRef.current;
          if (!current) return;
          void current.meter?.start();
          playingRef.current = true;
          setPlaying(true);
          setStatus(current.mode === "conclusion" ? "Playing conclusion." : "Playing.");
          speechPerformance({ stage: "playback-started", session: current.id, durationMs: performance.now() - startedAtRef.current });
        },
        onRendered: (wallMs, mediaMs) => {
          const current = sessionRef.current;
          if (!current?.meter) return;
          const durations = durationRef.current;
          const actual = current.shortEligible && current.complete && durations.size === current.segments.length
            ? [...durations.values()].reduce((sum, seconds) => sum + seconds, 0)
            : 0;
          current.meter.rendered(wallMs, mediaMs, actual);
        },
        onProgress: (index, elapsed) => {
          const current = sessionRef.current;
          if (!current || !current.segments[index]) return;
          current.index = index;
          current.offset = elapsed;
          progressByModeRef.current.set(current.progressKey, { index, offset: elapsed, finished: false });
          const duration = durationRef.current.get(index) ?? segmentDuration(current.segments[index]);
          setSegment(current.segments[index]);
          setPosition({ index: index + 1, total: current.segments.length, elapsed: Math.min(elapsed, duration), duration });
        },
        onSegmentEnded: (index) => {
          completedRef.current.add(index);
          setCompleted([...completedRef.current]);
          const current = sessionRef.current;
          if (current) {
            const finished = current.complete && index === current.segments.length - 1;
            progressByModeRef.current.set(current.progressKey, {
              index: finished ? index : index + 1,
              offset: 0,
              finished,
            });
          }
        },
        onUnderrun: () => {
          underrunsRef.current++;
          const current = sessionRef.current;
          if (current) speechPerformance({ stage: "playback-underrun", session: current.id });
          setWarning("Playback briefly ran ahead of speech generation; buffering recovered automatically.");
        },
        onEnded: () => {
          const current = sessionRef.current;
          if (current?.complete) {
            current.meter?.finish();
            progressByModeRef.current.set(current.progressKey, {
              index: current.segments.length - 1,
              offset: 0,
              finished: true,
            });
            activeRequestRef.current = null;
          }
          playingRef.current = false;
          wantsPlaybackRef.current = false;
          setPlaying(false);
          setStatus(error ? "Playback stopped." : "Finished.");
        },
      });
      if (outputRef.current) output.dispose();
      else outputRef.current = output;
    }
    await context.resume();
    return outputRef.current;
  }, [error]);

  const preloadSpeech = useCallback(async (signal: AbortSignal) => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /^(slow-)?2g$/.test(connection?.effectiveType ?? "")) return;
    try {
      if (localStorage.getItem("auditoria-tts-prefetch") === "off") return;
    } catch {
      setWarning("Speech model preloading preference could not be read from browser storage.");
    }
    const engine = await ensureEngine();
    if (signal.aborted || wantsPlaybackRef.current) return;
    let selected: Narrator = voiceRef.current;
    try {
      const saved = localStorage.getItem("auditoria-narrator");
      if (saved === "male" || saved === "female") selected = saved;
    } catch {
      setWarning("Saved narrator preference could not be read from browser storage.");
    }
    await engine.prepareVoice(selected);
    if (signal.aborted || wantsPlaybackRef.current) return;
    const warmup = new AbortController();
    warmupAbortRef.current = warmup;
    const cancelWarmup = () => warmup.abort();
    signal.addEventListener("abort", cancelWarmup, { once: true });
    try {
      await engine.warmup(selected, warmup.signal);
    } catch (caught) {
      if (!warmup.signal.aborted) throw caught;
    } finally {
      signal.removeEventListener("abort", cancelWarmup);
      if (warmupAbortRef.current === warmup) warmupAbortRef.current = null;
    }
  }, [ensureEngine]);

  useEffect(() => {
    if (cleanupTimerRef.current) clearTimeout(cleanupTimerRef.current);
    return () => {
      cleanupTimerRef.current = setTimeout(() => {
        abortRef.current?.abort();
        preparationAbortRef.current?.abort();
        const engine = engineRef.current;
        const pending = initRef.current;
        if (pending) void pending.finally(() => engine?.dispose()).catch(() => undefined);
        else engine?.dispose();
        sessionRef.current?.meter?.cancel();
        outputRef.current?.dispose();
        void contextRef.current?.close();
      }, 0);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    preloadAbortRef.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const delays = [5000, 20000, 60000];
    const attempt = async (retry: number) => {
      if (controller.signal.aborted) return;
      try {
        await preloadSpeech(controller.signal);
      } catch (caught) {
        if (controller.signal.aborted) return;
        console.warn("Speech model preloading failed.", caught);
        if (retry < delays.length) timer = setTimeout(() => void attempt(retry + 1), delays[retry]);
        else setWarning("Speech model preloading failed; Listen will retry.");
      }
    };
    void attempt(0);
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
      if (preloadAbortRef.current === controller) preloadAbortRef.current = null;
    };
  }, [preloadSpeech]);

  const stop = useCallback(() => {
    warmupAbortRef.current?.abort();
    const current = sessionRef.current;
    if (current) {
      current.meter?.cancel();
      const previous = progressByModeRef.current.get(current.progressKey);
      progressByModeRef.current.set(current.progressKey, {
        index: previous && (previous.finished || previous.index > current.index) ? previous.index : current.index,
        offset: previous && (previous.finished || previous.index > current.index) ? previous.offset : current.offset,
        finished: previous?.finished ?? false,
      });
    }
    generationRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    preparationAbortRef.current?.abort();
    preparationAbortRef.current = null;
    engineRef.current?.cancel();
    outputRef.current?.reset(generationRef.current);
    wantsPlaybackRef.current = false;
    playingRef.current = false;
    completedRef.current.clear();
    durationRef.current.clear();
    sessionRef.current = null;
    activeRequestRef.current = null;
    underrunsRef.current = 0;
    setListeningChallenge(null);
    setDocumentId("");
    setTitle("");
    setAuthors([]);
    setChapters([]);
    setBuffered([]);
    setCompleted([]);
    setGenerating(null);
    setSegment(null);
    setError("");
    setWarning("");
    setNotice("");
    setStatus("");
    setPlaying(false);
    setPosition({ index: 0, total: 0, elapsed: 0, duration: 0 });
    setTiming(null);
  }, []);

  const playFrom = useCallback(async (index: number, offset: number, generation: number) => {
    const session = sessionRef.current;
    if (!session) return;
    const controller = new AbortController();
    abortRef.current = controller;
    wantsPlaybackRef.current = true;
    playingRef.current = false;
    setPlaying(true);
    setError("");
    setStatus("Preparing audio…");
    setBuffered([]);
    const completedStart = performance.now();
    try {
      const output = await ensureOutput();
      if (generation !== generationRef.current || sessionRef.current !== session) return;
      output.reset(generation);
      output.setSpeed(speedRef.current);
      output.setStartThreshold(0.16);
      output.start();
      speechPerformance({ stage: "audio-output-ready", session: session.id, durationMs: performance.now() - completedStart });
      let currentIndex = index;
      while (true) {
        if (generation !== generationRef.current || controller.signal.aborted) return;
        if (currentIndex >= session.segments.length) {
          if (session.complete) break;
          await waitForSessionUpdate(session, controller.signal);
          continue;
        }
        const item = session.segments[currentIndex];
        setGenerating(currentIndex);
        session.index = currentIndex;
        if (currentIndex === index) session.offset = offset;
        setSegment(item);
        setPosition({
          index: currentIndex + 1,
          total: session.segments.length,
          elapsed: currentIndex === index ? offset : 0,
          duration: durationRef.current.get(currentIndex) ?? segmentDuration(item),
        });
        output.beginSegment(currentIndex, currentIndex === index ? offset : 0);

        const key = await audioKey(
          session.document.id,
          `${session.document.metadata.version ?? ""}:${session.mode}`,
          item.id,
          item.text,
          voiceRef.current,
          session.mode,
        );
        let cached: SpeechAudio | null = null;
        try {
          cached = await readAudio(key);
        } catch {
          setWarning("Audio cache is unavailable; generated audio will not be reused.");
        }
        if (generation !== generationRef.current || controller.signal.aborted) return;

        let sampleRate: number;
        let sampleCount: number;
        if (cached) {
          sampleRate = cached.sampleRate;
          sampleCount = cached.samples.length;
          const actualDuration = sampleCount / sampleRate + (item.pauseAfterSeconds ?? 0);
          durationRef.current.set(currentIndex, actualDuration);
          const currentTiming = timeline(session.segments, durationRef.current);
          setTiming(currentTiming);
          if (session.complete) cacheDuration(session.document.id, session.mode, {
            seconds: currentTiming.total,
            estimated: currentTiming.estimated,
          });
          const from = currentIndex === index ? Math.min(Math.floor(offset * cached.sampleRate), cached.samples.length) : 0;
          const frameSize = 1920;
          for (let cursor = from; cursor < cached.samples.length; cursor += frameSize) {
            if (generation !== generationRef.current || controller.signal.aborted) return;
            await output.enqueue(cached.samples.subarray(cursor, Math.min(cursor + frameSize, cached.samples.length)));
          }
          setBuffered((previous) => previous.includes(currentIndex) ? previous : [...previous, currentIndex]);
        } else {
          const streamStarted = performance.now();
          speechPerformance({ stage: "inference-start", session: session.id });
          const engine = await ensureEngine();
          if (generation !== generationRef.current || controller.signal.aborted) return;
          const speech = await engine.stream(item.text, voiceRef.current, controller.signal);
          sampleRate = speech.sampleRate;
          const cacheChunks: Float32Array[] = [];
          sampleCount = 0;
          let samplesToSkip = currentIndex === index ? Math.floor(offset * speech.sampleRate) : 0;
          let firstChunk = true;
          try {
            for await (const chunk of speech.chunks) {
              if (generation !== generationRef.current || controller.signal.aborted) return;
              cacheChunks.push(chunk.slice());
              sampleCount += chunk.length;
              if (firstChunk) {
                firstChunk = false;
                speechPerformance({ stage: "first-pcm", session: session.id, durationMs: performance.now() - streamStarted });
              }
              const playableStart = Math.min(samplesToSkip, chunk.length);
              samplesToSkip -= playableStart;
              if (playableStart < chunk.length) {
                await output.enqueue(chunk.subarray(playableStart));
                setBuffered((previous) => previous.includes(currentIndex) ? previous : [...previous, currentIndex]);
              }
              const elapsedSeconds = (performance.now() - streamStarted) / 1000;
              const generatedSeconds = sampleCount / speech.sampleRate;
              const observedFactor = generatedSeconds > 0 ? elapsedSeconds / generatedSeconds : 1;
              const targetSeconds = Math.min(0.96, Math.max(0.16, 0.16 + Math.max(0, observedFactor - 0.8) * 0.16));
              output.setStartThreshold(targetSeconds);
            }
            const stats = await speech.done;
            const actualDuration = sampleCount / speech.sampleRate + (item.pauseAfterSeconds ?? 0);
            durationRef.current.set(currentIndex, actualDuration);
            const currentTiming = timeline(session.segments, durationRef.current);
            setTiming(currentTiming);
            if (session.complete) cacheDuration(session.document.id, session.mode, {
              seconds: currentTiming.total,
              estimated: currentTiming.estimated,
            });
            const samples = concatenate(cacheChunks, sampleCount);
            void writeAudio(key, { samples, sampleRate: speech.sampleRate }).catch(() => {
              if (generation === generationRef.current) setWarning("Generated audio could not be cached; check browser storage.");
            });
            speechPerformance({
              stage: "inference-end",
              session: session.id,
              durationMs: performance.now() - streamStarted,
              audioSeconds: actualDuration,
            });
            if (stats.firstAudioMs != null) {
              speechPerformance({ stage: "runtime-first-audio", session: session.id, durationMs: stats.firstAudioMs });
            }
          } catch (caught) {
            speech.cancel();
            await speech.done.catch(() => undefined);
            throw caught;
          }
        }
        if (item.pauseAfterSeconds) {
          const pauseSamples = Math.round(item.pauseAfterSeconds * sampleRate);
          const skipped = currentIndex === index ? Math.max(0, Math.floor(offset * sampleRate) - sampleCount) : 0;
          if (skipped < pauseSamples) await output.enqueue(new Float32Array(pauseSamples - skipped));
        }
        output.endSegment(currentIndex);
        currentIndex += 1;
      }
      if (generation === generationRef.current) {
        setGenerating(null);
        output.finish();
      }
    } catch (caught) {
      if (generation !== generationRef.current || controller.signal.aborted ||
          (caught instanceof DOMException && caught.name === "AbortError")) return;
      setGenerating(null);
      wantsPlaybackRef.current = false;
      playingRef.current = false;
      setPlaying(false);
      setStatus("Speech generation failed.");
      setError(caught instanceof Error ? caught.message : "Speech generation failed.");
      activeRequestRef.current = null;
      outputRef.current?.finish();
    }
  }, [ensureEngine, ensureOutput]);

  const startPlayback = useCallback((index: number, offset: number) => {
    const session = sessionRef.current;
    if (!session) return;
    if (session.playbackStarted || index !== 0 || offset !== 0) session.shortEligible = false;
    session.playbackStarted = true;
    generationRef.current++;
    abortRef.current?.abort();
    engineRef.current?.cancel();
    const generation = generationRef.current;
    outputRef.current?.reset(generation);
    speechPerformance({ stage: "playback-request", session: session.id });
    void playFrom(index, offset, generation);
  }, [playFrom]);

  const begin = useCallback((
    requestedDocumentId: string,
    paperTitle: string,
    paperAuthors: string[],
    load: (signal: AbortSignal) => Promise<ScientificDocument>,
    narrationMode: NarrationMode = "full",
    extractionVersion = PDF_EXTRACTION_VERSION,
  ) => {
    const requestKey = JSON.stringify([requestedDocumentId, narrationMode, extractionVersion]);
    if (activeRequestRef.current === requestKey) {
      if (!wantsPlaybackRef.current) {
        wantsPlaybackRef.current = true;
        if (sessionRef.current && outputRef.current) playingRef.current = true;
        setPlaying(true);
        setStatus(sessionRef.current ? "Resuming." : "Preparing audio…");
        outputRef.current?.start();
        void contextRef.current?.resume().catch(() => setWarning("Browser playback requires another press of Play."));
      }
      return;
    }
    stop();
    activeRequestRef.current = requestKey;
    const generation = generationRef.current;
    try {
      setExpanded(localStorage.getItem("auditoria-player-expanded") !== "false");
    } catch {
      setWarning("Player display preference could not be loaded from browser storage.");
    }
    try {
      const saved = localStorage.getItem("auditoria-narrator");
      if (saved === "male" || saved === "female") {
        voiceRef.current = saved;
        setVoice(saved);
      }
    } catch {
      setWarning("Saved narrator preference could not be read from browser storage.");
    }
    const controller = new AbortController();
    preparationAbortRef.current = controller;
    startedAtRef.current = performance.now();
    underrunsRef.current = 0;
    speechPerformance({ stage: "listen-click", session: generation, voice: voiceRef.current });
    setDocumentId(requestedDocumentId);
    setTitle(paperTitle);
    setAuthors(paperAuthors);
    setMode(narrationMode);
    setNotice("");
    setStatus("Retrieving paper…");
    wantsPlaybackRef.current = true;
    setPlaying(true);
    try {
      const context = contextRef.current ??= new AudioContext();
      void context.resume().catch(() => setWarning("Browser playback requires another press of Play."));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Audio playback is not supported.");
      return;
    }
    void (async () => {
      let session: Session | undefined;
      try {
        const retrievalStarted = performance.now();
        const loaded = await load(controller.signal);
        if (generation !== generationRef.current) return;
        const document = narrationMode === "abstract" ? abstractDocument(loaded) : loaded;
        if (!document) throw new Error("No identifiable abstract is available for this paper.");
        const selection = narrationMode === "conclusion" ? extractConclusionNarration(document) : null;
        if (selection?.source === "unavailable") throw new Error("Conclusion unavailable");
        speechPerformance({ stage: "document-ready", session: generation, durationMs: performance.now() - retrievalStarted });
        setStatus(narrationMode === "conclusion" ? "Preparing conclusion…" : narrationMode === "abstract" ? "Preparing abstract…" : "Preparing narration…");
        const preparationStarted = performance.now();
        const pdfRevision = document.pdfExtractionVersion === undefined ? "" : `:pdf-v${document.pdfExtractionVersion}`;
        const progressKey = `${document.id}:${document.metadata.version ?? ""}:${narrationMode}${narrationMode === "full" ? ":introduction-v2" : ""}${pdfRevision}`;
        const saved = progressByModeRef.current.get(progressKey);
        const resumeIndex = saved?.finished ? 0 : saved?.index ?? 0;
        const resumeOffset = saved?.finished ? 0 : saved?.offset ?? 0;
        const introduction = narrationMode === "full" ? introductionSegment(document.metadata, document.id) : null;
        session = {
          id: generation,
          document,
          mode: narrationMode,
          progressKey,
          segments: introduction ? [introduction] : [],
          index: 0,
          offset: resumeOffset,
          complete: false,
          waiters: new Set(),
          meter: document.adapter === "manual-pdf" ? null
            : createListeningMeter(document.id, narrationMode, setListeningChallenge),
          shortEligible: resumeIndex === 0 && resumeOffset === 0,
          playbackStarted: false,
        };
        sessionRef.current = session;
        setAuthors(document.metadata.authors);
        const startedIntroduction = Boolean(introduction) && resumeIndex === 0 && resumeOffset === 0;
        if (startedIntroduction) startPlayback(0, 0);
        const prepared = await prepareNarrationInWorker(
          document,
          controller.signal,
          false,
          (message) => {
            if (!controller.signal.aborted) setWarning(`Narration cache is unavailable: ${message}`);
          },
        );
        if (controller.signal.aborted || sessionRef.current !== session) return;
        if (narrationMode === "full" && !hasAccessibleFullText(prepared)) {
          throw new Error("Full-paper narration is unavailable because no accessible full text was extracted.");
        }
        const content = speechSegments(selection?.narration ?? prepared, 2400);
        if (!content.length) throw new Error(narrationMode === "abstract"
          ? "No identifiable abstract could be prepared for narration."
          : narrationMode === "conclusion" ? "Conclusion unavailable" : "No narratable text was extracted from this document.");
        if (introduction) {
          introduction.sectionId = content[0].sectionId;
          introduction.sectionTitle = content[0].sectionTitle;
        }
        session.segments.push(...content);
        session.complete = true;
        if (!startedIntroduction) {
          session.index = Math.min(resumeIndex, session.segments.length - 1);
          session.offset = session.index === resumeIndex ? resumeOffset : 0;
        }
        setChapters(session.segments.flatMap((item, index) =>
          index === 0 || item.sectionId !== session!.segments[index - 1].sectionId
            ? [{ id: item.sectionId, title: item.sectionTitle, index }]
            : [],
        ));
        const currentTiming = timeline(session.segments, durationRef.current);
        setTiming(currentTiming);
        cacheDuration(session.document.id, session.mode, {
          seconds: currentTiming.total,
          estimated: currentTiming.estimated,
        });
        preparationAbortRef.current = null;
        notifySession(session);
        if (!startedIntroduction) startPlayback(session.index, session.offset);
        if (narrationMode !== "abstract") {
          setTimeout(() => {
            if (sessionRef.current !== session) return;
            try {
              const estimates = estimateAvailableDurations(document, prepared);
              for (const mode of ["full", "conclusion"] as const) {
                const seconds = estimates[mode];
                if (seconds) cacheDuration(document.id, mode, { seconds, estimated: true });
              }
            } catch (error) {
              console.error("Could not estimate paper durations", error);
              setWarning("Some listening durations could not be estimated.");
            }
          }, 0);
        }
        speechPerformance({ stage: "narration-ready", session: generation, durationMs: performance.now() - preparationStarted });
      } catch (caught) {
        if (controller.signal.aborted || (session ? sessionRef.current !== session : generation !== generationRef.current)) return;
        const current = sessionRef.current;
        if (current && current.segments.length) {
          current.complete = true;
          notifySession(current);
          preparationAbortRef.current = null;
          setStatus("Narration preparation stopped; queued speech will finish.");
          setError(caught instanceof Error ? caught.message : "Narration preparation failed.");
          return;
        }
        if (current) {
          current.complete = true;
          notifySession(current);
          session?.meter?.cancel();
          setListeningChallenge(null);
          sessionRef.current = null;
        }
        preparationAbortRef.current = null;
        wantsPlaybackRef.current = false;
        setPlaying(false);
        setStatus("Unable to start listening.");
        setError(caught instanceof Error ? caught.message : "Unable to prepare this paper.");
        activeRequestRef.current = null;
      }
    })();
  }, [startPlayback, stop]);

  const listenPaper = useCallback((paper: Publication, narrationMode: NarrationMode = "full") => {
    begin(paper.id, paper.title, paper.authors, (signal) =>
      narrationMode === "abstract" && paper.abstract.trim()
        ? Promise.resolve(metadataDocument(paper))
        : loadPublication(paper, signal, narrationMode === "conclusion"), narrationMode);
  }, [begin]);

  const listenDocument = useCallback((document: ScientificDocument, narrationMode: NarrationMode = "full") => {
    begin(document.id, document.metadata.title, document.metadata.authors, async () => document, narrationMode,
      document.pdfExtractionVersion ?? PDF_EXTRACTION_VERSION);
  }, [begin]);

  const pause = useCallback(() => {
    const context = contextRef.current;
    if (sessionRef.current && context && playingRef.current) {
      const current = position;
      sessionRef.current.offset = current.elapsed;
      progressByModeRef.current.set(sessionRef.current.progressKey, {
        index: sessionRef.current.index,
        offset: current.elapsed,
        finished: false,
      });
    }
    wantsPlaybackRef.current = false;
    playingRef.current = false;
    outputRef.current?.pause();
    setPlaying(false);
    setStatus("Paused.");
  }, [position]);

  const changeVoice = useCallback((next: Narrator) => {
    if (next === voiceRef.current) return;
    const session = sessionRef.current;
    const shouldResume = wantsPlaybackRef.current;
    const currentIndex = session?.index ?? 0;
    const currentOffset = session?.offset ?? 0;
    voiceRef.current = next;
    setVoice(next);
    try {
      localStorage.setItem("auditoria-narrator", next);
    } catch {
      setWarning("Narrator preference could not be saved to browser storage.");
    }
    if (!session) return;
    durationRef.current.clear();
    const currentTiming = timeline(session.segments, durationRef.current);
    setTiming(currentTiming);
    cacheDuration(session.document.id, session.mode, {
      seconds: currentTiming.total,
      estimated: currentTiming.estimated,
    });
    if (shouldResume) startPlayback(currentIndex, currentOffset);
    else {
      generationRef.current++;
      abortRef.current?.abort();
      engineRef.current?.cancel();
      outputRef.current?.reset(generationRef.current);
      setBuffered([]);
    }
  }, [startPlayback]);

  const changeSpeed = useCallback((next: number) => {
    speedRef.current = next;
    setSpeed(next);
    outputRef.current?.setSpeed(next);
  }, []);

  const changeSection = useCallback((direction: -1 | 1) => {
    const session = sessionRef.current;
    if (!session) return;
    const currentSection = session.segments[session.index]?.sectionId;
    if (!currentSection) return;
    let target = session.index;
    if (direction === 1) {
      while (target < session.segments.length && session.segments[target].sectionId === currentSection) target++;
    } else {
      while (target > 0 && session.segments[target - 1].sectionId === currentSection) target--;
      if (target > 0) {
        const previous = session.segments[target - 1].sectionId;
        while (target > 0 && session.segments[target - 1].sectionId === previous) target--;
      }
    }
    if (target < session.segments.length) startPlayback(target, 0);
  }, [startPlayback]);

  const seek = useCallback((value: number) => {
    const session = sessionRef.current;
    if (!session) return;
    const currentTiming = timeline(session.segments, durationRef.current);
    const target = locateTime(currentTiming.lengths, value);
    startPlayback(target.index, target.offset);
  }, [startPlayback]);

  const overall = timing
    ? timing.lengths.slice(0, Math.max(0, position.index - 1)).reduce((sum, length) => sum + length, 0) + position.elapsed
    : 0;

  const player: PlayerView = {
    documentId, title, authors, mode, segment, chapters, buffered, completed, generating, expanded, status, error, warning, notice, voice, speed, volume, muted,
    playing, position, timing, overall,
    togglePlayback: () => {
      const session = sessionRef.current;
      if (wantsPlaybackRef.current) pause();
      else if (session) {
        if (position.index >= session.segments.length && !playingRef.current) startPlayback(0, 0);
        else {
          wantsPlaybackRef.current = true;
          playingRef.current = true;
          setPlaying(true);
          setStatus("Resuming.");
          outputRef.current?.start();
          void contextRef.current?.resume();
        }
      }
    },
    stop,
    changeSection,
    selectChapter: (index) => {
      const session = sessionRef.current;
      if (!session || index < 0 || index >= session.segments.length) return;
      startPlayback(index, 0);
    },
    seek,
    toggleExpanded: () => {
      const next = !expanded;
      setExpanded(next);
      try {
        localStorage.setItem("auditoria-player-expanded", String(next));
      } catch {
        setWarning("Player display preference could not be saved to browser storage.");
      }
    },
    changeVoice,
    changeSpeed,
    changeVolume: (value) => {
      const next = Math.max(0, Math.min(1, value));
      volumeRef.current = next;
      mutedRef.current = false;
      setVolume(next);
      setMuted(false);
      if (gainRef.current) gainRef.current.gain.value = next;
    },
    toggleMute: () => {
      const next = !mutedRef.current;
      mutedRef.current = next;
      setMuted(next);
      if (gainRef.current) gainRef.current.gain.value = next ? 0 : volumeRef.current;
    },
    retry: () => {
      const session = sessionRef.current;
      if (!session) return;
      setError("");
      setWarning("");
      startPlayback(session.index, session.offset);
    },
    clearAudio: () => void clearAudio().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not clear audio.")),
    clearModels: () => {
      if (modelClearRef.current) return;
      preloadAbortRef.current?.abort();
      stop();
      const engine = engineRef.current;
      const pending = initRef.current;
      engineRef.current = null;
      initRef.current = null;
      const clearing = (async () => {
        if (pending) await pending.catch(() => undefined);
        engine?.dispose();
        await clearModels();
      })();
      modelClearRef.current = clearing;
      void clearing.catch((caught: unknown) => {
        setTitle("Audio cache");
        setError(caught instanceof Error ? caught.message : "Could not clear models.");
      }).finally(() => {
        if (modelClearRef.current === clearing) modelClearRef.current = null;
      });
    },
  };

  return (
    <PlayerContext.Provider value={{ listenPaper, listenDocument, player }}>
      {children}
      {listeningChallenge && (
        <form key={listeningChallenge.token} className="mx-auto flex max-w-[860px] flex-wrap items-center gap-3 px-5 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            const answer = new FormData(event.currentTarget).get("listening-answer");
            if (typeof answer === "string") sessionRef.current?.meter?.answer(answer);
          }}>
          <label htmlFor="listening-answer">Enter the six digits to verify future listening credit</label>
          {/* This image is generated in memory and is never sent to an image optimizer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={listeningChallenge.image} width={150} height={44} alt="Six-digit listening verification challenge" />
          <input className="rounded border border-[var(--line)] px-2 py-1" id="listening-answer" name="listening-answer"
            required inputMode="numeric" pattern="[0-9]{6}" autoComplete="off" maxLength={6} size={7} />
          <button className="primary-button" type="submit">Verify</button>
          <button type="button" onClick={() => {
            sessionRef.current?.meter?.cancel();
            setListeningChallenge(null);
          }}>Skip</button>
        </form>
      )}
      {title && <AudioPlayer player={player} />}
    </PlayerContext.Provider>
  );
}
