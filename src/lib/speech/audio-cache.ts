import { MODEL_DTYPE, MODEL_ID, MODEL_REVISION, NORMALIZATION_VERSION, SPEECH_PIPELINE_VERSION, VOICES } from "./types";
import type { Narrator, SpeechAudio } from "./types";

const DATABASE = "auditoria-audio";
const STORE = "segments";
const LIMIT = 100 * 1024 * 1024;

type Entry = {
  key: string;
  samples: Float32Array;
  sampleRate: number;
  bytes: number;
  lastUsed: number;
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function audioKey(documentId: string, version: string, segmentId: string, text: string, voice: Narrator, mode = "full"): Promise<string> {
  const data = JSON.stringify([documentId, version, mode, ...(mode === "conclusion" ? ["conclusion-boundaries-v2"] : []), segmentId, text, NORMALIZATION_VERSION, MODEL_ID, MODEL_REVISION, MODEL_DTYPE, SPEECH_PIPELINE_VERSION, VOICES[voice], 1]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function readAudio(key: string): Promise<SpeechAudio | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.get(key);
      let result: SpeechAudio | null = null;
      request.onsuccess = () => {
        const entry: Entry | undefined = request.result;
        if (!entry) return;
        if (!(entry.samples instanceof Float32Array) || entry.samples.length === 0 || entry.sampleRate !== 24000 ||
            entry.samples.some((sample) => !Number.isFinite(sample))) {
          store.delete(key);
          return;
        }
        result = { samples: entry.samples, sampleRate: entry.sampleRate };
        store.put({ ...entry, lastUsed: Date.now() });
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function writeAudio(key: string, audio: SpeechAudio): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const entries: { key: string; bytes: number; lastUsed: number }[] = [];
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (item) {
          const entry: Entry = item.value;
          if (entry.key !== key) entries.push({ key: entry.key, bytes: entry.bytes, lastUsed: entry.lastUsed });
          item.continue();
          return;
        }
        let total = entries.reduce((sum, entry) => sum + entry.bytes, 0) + audio.samples.byteLength;
        for (const entry of entries.sort((a, b) => a.lastUsed - b.lastUsed)) {
          if (total <= LIMIT) break;
          store.delete(entry.key);
          total -= entry.bytes;
        }
        if (total > LIMIT) {
          tx.abort();
          return;
        }
        store.put({ key, samples: audio.samples, sampleRate: audio.sampleRate, bytes: audio.samples.byteLength, lastUsed: Date.now() } satisfies Entry);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Audio exceeds the local cache limit."));
    });
  } finally {
    db.close();
  }
}

export async function clearAudio(): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function clearModels(): Promise<void> {
  const { clearCache } = await import("phonon-tts");
  await clearCache();
}
