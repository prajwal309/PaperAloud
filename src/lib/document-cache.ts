import type { ScientificDocument } from "./document-schema";

const DB_NAME = "auditoria-documents";
const STORE = "documents";
const UPLOAD_STORE = "uploads";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "id" });
      }
      if (!request.result.objectStoreNames.contains(UPLOAD_STORE)) {
        request.result.createObjectStore(UPLOAD_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getCachedDocument(id: string): Promise<ScientificDocument | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result?.document ?? null);
    request.onerror = () => reject(request.error);
  });
}

export async function cacheDocument(document: ScientificDocument): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, "readwrite").objectStore(STORE).put({
      id: document.id,
      document,
      cachedAt: Date.now(),
    });
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function removeCachedDocument(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, "readwrite").objectStore(STORE).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function clearDocumentCache(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, "readwrite").objectStore(STORE).clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function cacheUploadedPdf(id: string, file: File): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(UPLOAD_STORE, "readwrite").objectStore(UPLOAD_STORE).put({
      id,
      name: file.name,
      file,
      cachedAt: Date.now(),
    });
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function getUploadedPdf(id: string): Promise<{ name: string; file: File } | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(UPLOAD_STORE, "readonly").objectStore(UPLOAD_STORE).get(id);
    request.onsuccess = () => resolve(request.result ? { name: request.result.name, file: request.result.file } : null);
    request.onerror = () => reject(request.error);
  });
}

export async function removeUploadedPdf(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(UPLOAD_STORE, "readwrite").objectStore(UPLOAD_STORE).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
