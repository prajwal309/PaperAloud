"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Publication } from "@/lib/research";
import type { ScientificDocument } from "@/lib/document-schema";
import type { NarrationDocument } from "@/lib/narration/types";
import type { Backend, Narrator, SpeechAudio } from "@/lib/speech/types";
import { PocketEngine } from "@/lib/speech/pocket-engine";
import { AudioRingOutput } from "@/lib/speech/audio-ring-output";
import { audioKey, clearAudio, clearModels, readAudio, writeAudio } from "@/lib/speech/audio-cache";
import { speechSegments } from "@/lib/speech/segments";
import { prepareNarrationInWorker } from "@/lib/narration/client";
import { hasAccessibleFullText } from "@/lib/narration/prepare";
import { locateTime, segmentDuration, timeline } from "@/lib/speech/buffering";
import type { SpeechSegment } from "@/lib/speech/segments";
import { loadPublication } from "@/lib/load-publication";
import { speechPerformance } from "@/lib/speech/performance";
import { cacheDuration } from "@/lib/summarization/duration-cache";
import { summarizeNarration, terminateSummarizationWorker } from "@/lib/summarization/worker-client";
import type { NarrationMode, SummaryProgress } from "@/lib/summarization/types";
import { AudioPlayer } from "./audio-player";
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
};

type PlayerActions = {
  listenPaper: (paper: Publication, mode?: NarrationMode) => void;
  listenDocument: (document: ScientificDocument, mode?: NarrationMode) => void;
  preloadSpeech: () => Promise<void>;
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

  const [documentId, setDocumentId] = useState("");
  const [title, setTitle] = useState("");
  const [authors, setAuthors] = useState<string[]>([]);
  const [mode, setMode] = useState<NarrationMode>("full");
  const [summaryReady, setSummaryReady] = useState(false);
  const [chapters, setChapters] = useState<{ id: string; title: string; index: number }[]>([]);
  const [buffered, setBuffered] = useState<number[]>([]);
  const [completed, setCompleted] = useState<number[]>([]);
  const [generating, setGenerating] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [segment, setSegment] = useState<SpeechSegment | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [voice, setVoice] = useState<Narrator>("female");
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState({ index: 0, total: 0, elapsed: 0, duration: 0 });
  const [timing, setTiming] = useState<ReturnType<typeof timeline> | null>(null);

  const ensureEngine = useCallback(async () => {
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
          playingRef.current = true;
          setPlaying(true);
          setStatus("Playing.");
          speechPerformance({ stage: "playback-started", session: current.id, durationMs: performance.now() - startedAtRef.current });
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

  const preloadSpeech = useCallback(async () => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /^(slow-)?2g$/.test(connection?.effectiveType ?? "")) return;
    try {
      if (localStorage.getItem("auditoria-tts-prefetch") === "off") return;
    } catch {
      setWarning("Speech model preloading preference could not be read from browser storage.");
    }
    const engine = await ensureEngine();
    let selected: Narrator = voiceRef.current;
    try {
      const saved = localStorage.getItem("auditoria-narrator");
      if (saved === "male" || saved === "female") selected = saved;
    } catch {
      setWarning("Saved narrator preference could not be read from browser storage.");
    }
    await engine.prepareVoice(selected);
  }, [ensureEngine]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      preparationAbortRef.current?.abort();
      terminateSummarizationWorker();
      engineRef.current?.dispose();
      outputRef.current?.dispose();
      void contextRef.current?.close();
    };
  }, []);

  const stop = useCallback(() => {
    const current = sessionRef.current;
    if (current) {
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
    setDocumentId("");
    setTitle("");
    setAuthors([]);
    setSummaryReady(false);
    setChapters([]);
    setBuffered([]);
    setCompleted([]);
    setGenerating(null);
    setSegment(null);
    setError("");
    setWarning("");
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
    setStatus("Preparing streamed audio…");
    setBuffered([]);
    const completedStart = performance.now();
    try {
      const [engine, output] = await Promise.all([ensureEngine(), ensureOutput()]);
      if (generation !== generationRef.current || sessionRef.current !== session) return;
      output.reset(generation);
      output.setSpeed(speedRef.current);
      output.setStartThreshold(0.16);
      output.start();
      speechPerformance({ stage: "model-ready-for-playback", session: session.id, durationMs: performance.now() - completedStart });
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

        if (cached) {
          const actualDuration = cached.samples.length / cached.sampleRate;
          durationRef.current.set(currentIndex, actualDuration);
          const currentTiming = timeline(session.segments, durationRef.current);
          setTiming(currentTiming);
          cacheDuration(session.document.id, session.mode, {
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
          const speech = await engine.stream(item.text, voiceRef.current, controller.signal);
          const cacheChunks: Float32Array[] = [];
          let sampleCount = 0;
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
            const actualDuration = sampleCount / speech.sampleRate;
            durationRef.current.set(currentIndex, actualDuration);
            const currentTiming = timeline(session.segments, durationRef.current);
            setTiming(currentTiming);
            cacheDuration(session.document.id, session.mode, {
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
  ) => {
    const requestKey = JSON.stringify([requestedDocumentId, narrationMode]);
    if (activeRequestRef.current === requestKey) return;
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
    setSummaryReady(narrationMode === "full");
    if (narrationMode === "summary") {
      setWarning("AI-generated research summary. Verify important claims, values, and caveats against the source paper.");
    }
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
      try {
        const retrievalStarted = performance.now();
        const document = await load(controller.signal);
        if (generation !== generationRef.current) return;
        speechPerformance({ stage: "document-ready", session: generation, durationMs: performance.now() - retrievalStarted });
        setStatus(narrationMode === "summary" ? "Preparing the full paper for summarization…" : "Preparing narration…");
        const preparationStarted = performance.now();
        const prepared = await prepareNarrationInWorker(document, controller.signal, narrationMode === "summary");
        const progressKey = `${document.id}:${document.metadata.version ?? ""}:${narrationMode}`;
        const saved = progressByModeRef.current.get(progressKey);
        const resumeIndex = saved?.finished ? 0 : saved?.index ?? 0;
        const resumeOffset = saved?.finished ? 0 : saved?.offset ?? 0;
        const session: Session = {
          id: generation,
          document,
          mode: narrationMode,
          progressKey,
          segments: [],
          index: 0,
          offset: resumeOffset,
          complete: narrationMode === "full",
          waiters: new Set(),
        };
        sessionRef.current = session;
        setAuthors(document.metadata.authors);
        if (narrationMode === "full") {
          if (!hasAccessibleFullText(prepared)) {
            throw new Error("Full-paper narration is unavailable because no accessible full text was extracted.");
          }
          session.segments = speechSegments(prepared, 2400, { includeSectionHeadings: false });
          if (!session.segments.length) throw new Error("No narratable text was extracted from this document.");
          session.index = Math.min(resumeIndex, session.segments.length - 1);
          session.offset = session.index === resumeIndex ? resumeOffset : 0;
          session.complete = true;
          setChapters(session.segments.flatMap((item, index) =>
            index === 0 || item.sectionId !== session.segments[index - 1].sectionId
              ? [{ id: item.sectionId, title: item.sectionTitle, index }]
              : [],
          ));
          const currentTiming = timeline(session.segments, durationRef.current);
          setTiming(currentTiming);
          cacheDuration(session.document.id, session.mode, {
            seconds: currentTiming.total,
            estimated: currentTiming.estimated,
          });
          setSummaryReady(true);
          preparationAbortRef.current = null;
          startPlayback(session.index, session.offset);
        } else {
          setChapters([]);
          setTiming(null);
          let playbackStarted = false;
          const appendSection = (section: NarrationDocument["sections"][number]) => {
            if (sessionRef.current !== session || controller.signal.aborted) return;
            const added = speechSegments({
              documentId: prepared.documentId,
              sections: [section],
              warnings: [],
            }, 2400, { includeSectionHeadings: false });
            if (!added.length) return;
            session.segments.push(...added);
            setChapters(session.segments.flatMap((item, index) =>
              index === 0 || item.sectionId !== session.segments[index - 1].sectionId
                ? [{ id: item.sectionId, title: item.sectionTitle, index }]
                : [],
            ));
            const currentTiming = timeline(session.segments, durationRef.current);
            setTiming(currentTiming);
            cacheDuration(session.document.id, session.mode, {
              seconds: currentTiming.total,
              estimated: currentTiming.estimated,
            });
            notifySession(session);
            if (!playbackStarted && session.segments.length > resumeIndex) {
              playbackStarted = true;
              session.index = resumeIndex;
              session.offset = resumeOffset;
              startPlayback(resumeIndex, resumeOffset);
            }
          };
          const narration = await summarizeNarration(
            prepared,
            (progress: SummaryProgress) => {
              if (sessionRef.current !== session || controller.signal.aborted) return;
              if (progress.stage === "loading-model") {
                setStatus(progress.detail ?? "Loading the local summary model…");
              } else if (progress.completed !== undefined && progress.total !== undefined) {
                const label = progress.stage === "reading-paper" ? "Analyzing paper" :
                  progress.stage === "condensing-evidence" ? "Condensing evidence" : "Writing summary";
                setStatus(playbackStarted
                  ? `Playing · ${label.toLowerCase()} (${progress.completed}/${progress.total})…`
                  : `${label} (${progress.completed}/${progress.total})…`);
              }
            },
            controller.signal,
            appendSection,
          );
          if (sessionRef.current !== session) return;
          if (!session.segments.length) throw new Error("The local model did not produce any summary sections.");
          session.complete = true;
          notifySession(session);
          if (!playbackStarted) {
            session.index = Math.min(resumeIndex, session.segments.length - 1);
            session.offset = session.index === resumeIndex ? resumeOffset : 0;
            startPlayback(session.index, session.offset);
          }
          if (narration.warnings.length) setWarning(narration.warnings.map((item) => item.message).join(" "));
          const currentTiming = timeline(session.segments, durationRef.current);
          setTiming(currentTiming);
          cacheDuration(session.document.id, session.mode, {
            seconds: currentTiming.total,
            estimated: currentTiming.estimated,
          });
          setSummaryReady(true);
          preparationAbortRef.current = null;
        }
        speechPerformance({ stage: "narration-ready", session: generation, durationMs: performance.now() - preparationStarted });
      } catch (caught) {
        if (controller.signal.aborted || sessionRef.current?.id !== generation) return;
        const current = sessionRef.current;
        if (current && current.segments.length) {
          current.complete = true;
          notifySession(current);
          preparationAbortRef.current = null;
          setStatus("Summary generation stopped; queued speech will finish.");
          setError(caught instanceof Error ? caught.message : "Summary generation failed.");
          return;
        }
        if (current) {
          current.complete = true;
          notifySession(current);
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
    begin(paper.id, paper.title, paper.authors, (signal) => loadPublication(paper, signal), narrationMode);
  }, [begin]);

  const listenDocument = useCallback((document: ScientificDocument, narrationMode: NarrationMode = "full") => {
    begin(document.id, document.metadata.title, document.metadata.authors, async () => document, narrationMode);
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
    documentId, title, authors, mode, summaryReady, segment, chapters, buffered, completed, generating, expanded, status, error, warning, voice, speed, volume, muted,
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
      stop();
      engineRef.current?.dispose();
      engineRef.current = null;
      initRef.current = null;
      void clearModels().catch((caught: unknown) => {
        setTitle("Audio cache");
        setError(caught instanceof Error ? caught.message : "Could not clear models.");
      });
    },
  };

  return (
    <PlayerContext.Provider value={{ listenPaper, listenDocument, preloadSpeech, player }}>
      {children}
      {title && <AudioPlayer player={player} />}
    </PlayerContext.Provider>
  );
}
