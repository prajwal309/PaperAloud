import type { ScientificDocument } from "../document-schema";
import type { NarrationDocument, NarrationOptions } from "./types";

const DATABASE = "paperaloud-prepared-narration";
const STORE = "narration";
const CACHE_VERSION = "scientific-narration-v5";
const MAX_CACHE_ENTRIES = 8;
const MAX_CACHE_CHARS = 4_000_000;
const MAX_ENTRY_CHARS = 1_000_000;
const cache = new Map<string, { value: NarrationDocument; size: number }>();
let cachedChars = 0;

type NarrationEntry = {
  key: string;
  value: NarrationDocument;
  size: number;
  lastUsed: number;
};

function fingerprintDocument(document: ScientificDocument, options: NarrationOptions): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  let length = 0;
  const add = (value: string | number | undefined) => {
    const text = value === undefined ? "" : String(value);
    length += text.length + 1;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      first = Math.imul(first ^ code, 0x01000193);
      second = Math.imul(second ^ code, 0x85ebca6b);
    }
    first = Math.imul(first ^ 255, 0x01000193);
    second = Math.imul(second ^ 255, 0x85ebca6b);
  };
  const addSection = (section: ScientificDocument["sections"][number]) => {
    add(section.id);
    add(section.title);
    add(section.level);
    for (const paragraph of section.paragraphs) {
      add(paragraph.id);
      add(paragraph.text);
      add(paragraph.narrationText);
      add(paragraph.sourcePage);
    }
    section.subsections.forEach(addSection);
  };
  add(CACHE_VERSION);
  add(document.id);
  add(document.metadata.title);
  add(document.metadata.abstract);
  document.sections.forEach(addSection);
  document.appendices.forEach(addSection);
  for (const item of [...document.figures, ...document.tables]) {
    add(item.id);
    add(item.caption);
    add(item.sourcePage);
  }
  for (const item of [...document.references, ...document.footnotes]) {
    add(item.id);
    add(item.text);
  }
  document.citations.forEach(add);
  document.mathExpressions.forEach(add);
  document.warnings.forEach((warning) => {
    add(warning.code);
    add(warning.message);
  });
  add(options.includeReferences ? 1 : 0);
  add(options.includeAcknowledgments ? 1 : 0);
  add(options.includeFigureCaptions ? 1 : 0);
  add(options.includeTableCaptions ? 1 : 0);
  add(options.includeTableRows ? 1 : 0);
  return `${length.toString(36)}-${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the narration cache."));
  });
}

function remember(key: string, value: NarrationDocument, size: number): void {
  const previous = cache.get(key);
  if (previous) cachedChars -= previous.size;
  cache.delete(key);
  cache.set(key, { value, size });
  cachedChars += size;
  while (cache.size > MAX_CACHE_ENTRIES || cachedChars > MAX_CACHE_CHARS) {
    const oldest = cache.keys().next().value as string | undefined;
    if (!oldest) break;
    const removed = cache.get(oldest);
    if (removed) cachedChars -= removed.size;
    cache.delete(oldest);
  }
}

export function narrationCacheKey(document: ScientificDocument, options: NarrationOptions): string {
  return `${document.id}:${fingerprintDocument(document, options)}`;
}

export async function getCachedNarration(key: string): Promise<NarrationDocument | undefined> {
  const memoryEntry = cache.get(key);
  if (memoryEntry) {
    cache.delete(key);
    cache.set(key, memoryEntry);
    return memoryEntry.value;
  }
  if (typeof indexedDB === "undefined") return undefined;
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.get(key);
      let value: NarrationDocument | undefined;
      request.onsuccess = () => {
        const entry = request.result as NarrationEntry | undefined;
        if (!entry || !entry.value || typeof entry.value.documentId !== "string" ||
            !Array.isArray(entry.value.sections) || entry.size > MAX_ENTRY_CHARS) return;
        value = entry.value;
        entry.lastUsed = Date.now();
        store.put(entry);
        remember(key, entry.value, entry.size);
      };
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error ?? new Error("Could not read the narration cache."));
      tx.onabort = () => reject(tx.error ?? new Error("Reading the narration cache was aborted."));
    });
  } finally {
    db.close();
  }
}

export async function cacheNarration(key: string, value: NarrationDocument): Promise<void> {
  const size = JSON.stringify(value).length;
  if (size > MAX_ENTRY_CHARS) return;
  remember(key, value, size);
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const entries: NarrationEntry[] = [];
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (item) {
          const entry = item.value as NarrationEntry;
          if (entry.key !== key) entries.push(entry);
          item.continue();
          return;
        }
        let total = entries.reduce((sum, entry) => sum + entry.size, 0) + size;
        const ordered = entries.sort((left, right) => left.lastUsed - right.lastUsed);
        while (ordered.length && (total > MAX_CACHE_CHARS || ordered.length >= MAX_CACHE_ENTRIES)) {
          const oldest = ordered.shift();
          if (!oldest) break;
          store.delete(oldest.key);
          total -= oldest.size;
        }
        store.put({ key, value, size, lastUsed: Date.now() } satisfies NarrationEntry);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not write the narration cache."));
      tx.onabort = () => reject(tx.error ?? new Error("Writing the narration cache was aborted."));
    });
  } finally {
    db.close();
  }
}

export async function clearNarrationCache(): Promise<void> {
  cache.clear();
  cachedChars = 0;
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not clear the narration cache."));
      tx.onabort = () => reject(tx.error ?? new Error("Clearing the narration cache was aborted."));
    });
  } finally {
    db.close();
  }
}
