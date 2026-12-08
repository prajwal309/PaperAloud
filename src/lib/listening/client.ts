import type { NarrationMode } from "@/lib/narration/types";
import { listeningModes, listeningIdleMs, normalizeListeningPaper, shortObservationMs } from "./policy";
import { publishListeningScore } from "./scores";

export type ListeningChallenge = { token: string; image: string };
type Result = { status: string; token?: string; image?: string; count?: number };
type Progress = { wall: number; media: number; duration: number };

const retryDelays = [250, 750];
const firstHeartbeatInterval = 3000;
const heartbeatInterval = 8000;

export function createListeningMeter(
  documentId: string,
  mode: NarrationMode,
  showChallenge: (challenge: ListeningChallenge | null) => void,
) {
  const normalizedPaper = normalizeListeningPaper(documentId);
  if (!normalizedPaper) return null;
  const paper: string = normalizedPaper;
  const threshold = listeningModes[mode].milliseconds;
  let token: string | undefined;
  let openedAt = 0;
  let lastReportAt = 0;
  let challenge: ListeningChallenge | null = null;
  let sequence = 0;
  let wall = 0;
  let media = 0;
  let duration = 0;
  let reportedWall = 0;
  let queued: Progress | undefined;
  let busy = false;
  let done = false;
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function send(payload: object, retries = true): Promise<Result> {
    const body = JSON.stringify({ paper, mode, ...payload });
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetch("/api/listening", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          cache: "no-store",
          body,
          signal: AbortSignal.timeout(5500),
        });
        if (response.status < 500 && response.status !== 408) return await response.json();
      } catch {
        // Retry the identical payload after a transport or decoding failure.
      }
      if (!retries || done || attempt >= retryDelays.length) return { status: "unavailable" };
      await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
      if (done) return { status: "unavailable" };
    }
  }

  function updateScore(result: Result) {
    if ((result.status === "counted" || result.status === "duplicate") && typeof result.count === "number") {
      publishListeningScore(paper, result.count);
    }
  }

  async function start(answer?: string) {
    if (busy || done || token || (challenge && answer === undefined)) return;
    busy = true;
    const result = await send({
      action: "start", requestId: crypto.randomUUID(), challengeToken: challenge?.token, answer,
    });
    busy = false;
    updateScore(result);
    if (done) {
      if (result.status === "started") void send({ action: "cancel", token: result.token }, false);
      return;
    }
    if (result.status === "challenge" && result.token && result.image) {
      challenge = { token: result.token, image: result.image };
      showChallenge(challenge);
      return;
    }
    challenge = null;
    showChallenge(null);
    if (result.status !== "started" || !result.token) {
      done = true;
      return;
    }
    token = result.token;
    openedAt = lastReportAt = performance.now();
    void flush();
  }

  async function flush() {
    if (done) return;
    if (!queued) {
      const nextWall = Math.floor(wall);
      const nextMedia = Math.floor(media);
      if (nextWall <= reportedWall || !nextMedia) return;
      const ready = nextWall >= threshold || (duration > 0 && nextMedia >= duration * 0.8);
      const interval = reportedWall === 0 ? firstHeartbeatInterval : heartbeatInterval;
      if (!ready && !finished && nextWall - reportedWall < interval) return;
      if (busy && token) return;
      queued = { wall: nextWall, media: nextMedia, duration };
    }
    if (busy || !token || timer) return;

    // Freeze the snapshot while waiting. Rendered audio keeps advancing during
    // this delay, so using the latest samples here can postpone a beat forever.
    const snapshot = queued;
    const observation = snapshot.duration > 0 ? Math.max(snapshot.wall, shortObservationMs) : snapshot.wall;
    const wait = observation - (performance.now() - openedAt);
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = undefined;
        void flush();
      }, wait + 20);
      return;
    }

    busy = true;
    lastReportAt = performance.now();
    const result = await send({ action: "heartbeat", token, sequence: ++sequence, ...snapshot });
    busy = false;
    updateScore(result);
    if (done) return;
    if (result.status !== "pending") {
      done = true;
      return;
    }
    reportedWall = snapshot.wall;
    queued = undefined;
    void flush();
  }

  return {
    start,
    rendered(wallMs: number, mediaMs: number, actualDuration: number) {
      if (done || challenge) return;
      if (!busy && token && performance.now() - lastReportAt >= listeningIdleMs - 2000) {
        void send({ action: "cancel", token }, false);
        token = undefined;
        clearTimeout(timer);
        timer = undefined;
        queued = undefined;
        sequence = wall = media = reportedWall = 0;
        void start();
      }
      finished = false;
      wall += wallMs;
      media += mediaMs;
      const candidate = Math.round(actualDuration * 1000);
      duration = candidate > 0 && candidate < threshold ? candidate : 0;
      void flush();
    },
    finish() {
      finished = true;
      void flush();
    },
    cancel() {
      done = true;
      clearTimeout(timer);
      if (token) void send({ action: "cancel", token }, false);
    },
    answer(answer: string) {
      if (!challenge || busy || done) return;
      queued = undefined;
      wall = media = duration = 0;
      void start(answer);
    },
  };
}
