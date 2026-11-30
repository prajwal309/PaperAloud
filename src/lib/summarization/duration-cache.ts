import type { NarrationMode } from "./types";

export type CachedDuration = { seconds: number; estimated: boolean };

const durations = new Map<string, CachedDuration>();
const listeners = new Set<() => void>();
let revision = 0;

function key(documentId: string, mode: NarrationMode): string {
  return `${documentId}:${mode}`;
}

export function getCachedDuration(documentId: string, mode: NarrationMode): CachedDuration | undefined {
  return durations.get(key(documentId, mode));
}

export function cacheDuration(documentId: string, mode: NarrationMode, duration: CachedDuration): void {
  if (!Number.isFinite(duration.seconds) || duration.seconds <= 0) return;
  const cacheKey = key(documentId, mode);
  const previous = durations.get(cacheKey);
  if (previous && !previous.estimated && duration.estimated) return;
  if (previous?.seconds === duration.seconds && previous.estimated === duration.estimated) return;
  durations.set(cacheKey, duration);
  revision += 1;
  listeners.forEach((listener) => listener());
}

export function getDurationRevision(): number {
  return revision;
}

export function subscribeToDurationChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
