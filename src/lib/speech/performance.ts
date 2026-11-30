export type SpeechPerformanceEvent = {
  stage: string;
  at: number;
  session: number;
  durationMs?: number;
  audioSeconds?: number;
  cache?: "hit" | "miss" | "error";
  backend?: string;
  voice?: string;
};

let recording = false;
let events: SpeechPerformanceEvent[] = [];
const listeners = new Set<() => void>();

export function startSpeechPerformance() {
  events = [];
  recording = true;
  listeners.forEach((listener) => listener());
}

export function stopSpeechPerformance() {
  recording = false;
  listeners.forEach((listener) => listener());
  return [...events];
}

export function subscribeSpeechPerformance(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function isSpeechPerformanceRecording() {
  return recording;
}

export function speechPerformance(event: Omit<SpeechPerformanceEvent, "at">) {
  if (process.env.NODE_ENV !== "development" || typeof window === "undefined" || !recording) return;
  events.push({ ...event, at: performance.now() });
}
