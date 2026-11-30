import type { NarrationDocument } from "../narration/types";
import { SUMMARY_PROVIDER, SUMMARY_VERSION } from "./config";

const MAX_ENTRIES = 8;
const MAX_CACHE_CHARS = 500_000;
const MAX_ENTRY_CHARS = 100_000;
const cache = new Map<string, { value: NarrationDocument; size: number }>();
let cacheSize = 0;

function hash(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `${value.length.toString(36)}-${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
}

export function summaryCacheKey(document: NarrationDocument): string {
  const source = document.sections
    .filter((section) => section.kind !== "references" && section.kind !== "acknowledgments")
    .map((section) => `${section.title}\n${section.segments.map((segment) => segment.narrationText).join("\n")}`)
    .join("\n\n");
  return [
    SUMMARY_VERSION,
    SUMMARY_PROVIDER.id,
    SUMMARY_PROVIDER.modelId,
    SUMMARY_PROVIDER.revision,
    SUMMARY_PROVIDER.dtype,
    document.documentId,
    hash(source),
  ].join(":");
}

export function getCachedSummary(key: string): NarrationDocument | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

export function cacheSummary(key: string, value: NarrationDocument): void {
  const size = JSON.stringify(value).length;
  if (size > MAX_ENTRY_CHARS) return;
  const previous = cache.get(key);
  if (previous) cacheSize -= previous.size;
  cache.delete(key);
  cache.set(key, { value, size });
  cacheSize += size;
  while (cache.size > MAX_ENTRIES || cacheSize > MAX_CACHE_CHARS) {
    const oldest = cache.keys().next().value as string | undefined;
    if (!oldest) break;
    const removed = cache.get(oldest);
    if (removed) cacheSize -= removed.size;
    cache.delete(oldest);
  }
}

export function clearSummaryCache(): void {
  cache.clear();
  cacheSize = 0;
}
