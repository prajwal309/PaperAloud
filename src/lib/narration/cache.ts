import type { ScientificDocument } from "../document-schema";
import type { NarrationDocument, NarrationOptions } from "./types";

const MAX_CACHE_ENTRIES = 8;
const MAX_CACHE_CHARS = 4_000_000;
const MAX_ENTRY_CHARS = 1_000_000;
const cache = new Map<string, { value: NarrationDocument; size: number }>();
let cachedChars = 0;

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
    for (const paragraph of section.paragraphs) {
      add(paragraph.id);
      add(paragraph.text);
      add(paragraph.sourcePage);
    }
    section.subsections.forEach(addSection);
  };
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

export function narrationCacheKey(document: ScientificDocument, options: NarrationOptions): string {
  return `${document.id}:${fingerprintDocument(document, options)}`;
}

export function getCachedNarration(key: string): NarrationDocument | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

export function cacheNarration(key: string, value: NarrationDocument): void {
  const serialized = JSON.stringify(value);
  const size = serialized.length;
  if (size > MAX_ENTRY_CHARS) return;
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

export function clearNarrationCache(): void {
  cache.clear();
  cachedChars = 0;
}
