import type { NarrationMode } from "@/lib/narration/types";
import { listeningModes, normalizeListeningPaper, shortObservationMs } from "./policy";

export type ListeningChallenge = { token: string; image: string };
type Result = { status: string; token?: string; image?: string };

export function createListeningMeter(
  documentId: string,
  mode: NarrationMode,
  showChallenge: (challenge: ListeningChallenge | null) => void,
) {
  const paper = normalizeListeningPaper(documentId);
  if (!paper) return null;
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
  let busy = false;
  let done = false;
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function send(payload: object): Promise<Result> {
    try {
      const response = await fetch("/api/listening", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        cache: "no-store",
        body: JSON.stringify({ paper, mode, ...payload }),
        signal: AbortSignal.timeout(5500),
      });
      return await response.json();
    } catch {
      return { status: "unavailable" };
    }
  }

  async function start(answer?: string) {
    if (busy || done || token || (challenge && answer === undefined)) return;
    busy = true;
    const result = await send({ action: "start", challengeToken: challenge?.token, answer });
    busy = false;
    if (done) {
      if (result.status === "started") void send({ action: "cancel", token: result.token });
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
    if (busy || done || !token) return;
    const nextWall = Math.floor(wall);
    const nextMedia = Math.floor(media);
    if (nextWall <= reportedWall || !nextMedia) return;
    const ready = nextWall >= threshold || (duration > 0 && nextMedia >= duration * 0.8);
    if (!ready && !finished && nextWall - reportedWall < 3000) return;

    // Allow for the start request's transit time, including very short clips.
    const observation = duration > 0 ? Math.max(nextWall, shortObservationMs) : nextWall;
    const wait = observation - (performance.now() - openedAt);
    if (wait > 0) {
      if (!timer) timer = setTimeout(() => {
        timer = undefined;
        void flush();
      }, wait + 20);
      return;
    }

    busy = true;
    lastReportAt = performance.now();
    const result = await send({
      action: "heartbeat", token, sequence: ++sequence, wall: nextWall, media: nextMedia, duration,
    });
    busy = false;
    if (done) return;
    if (result.status !== "pending") {
      done = true;
      if (result.status === "counted") window.dispatchEvent(new CustomEvent("paperaloud:listen-counted", { detail: paper }));
      return;
    }
    reportedWall = nextWall;
    void flush();
  }

  return {
    start,
    rendered(wallMs: number, mediaMs: number, actualDuration: number) {
      if (done || challenge) return;
      if (!busy && token && performance.now() - lastReportAt >= 19_000) {
        void send({ action: "cancel", token });
        token = undefined;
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
      if (token) void send({ action: "cancel", token });
    },
    answer(answer: string) {
      if (!challenge || busy || done) return;
      wall = media = duration = 0;
      void start(answer);
    },
  };
}
