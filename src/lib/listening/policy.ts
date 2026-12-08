export const shortObservationMs = 3000;
export const listeningIdleMs = 60_000;

export const listeningModes = {
  abstract: { weight: 1, milliseconds: 10_000 },
  conclusion: { weight: 1, milliseconds: 10_000 },
  full: { weight: 3, milliseconds: 60_000 },
} as const;

export function normalizeListeningPaper(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 80) return null;
  const id = input.trim().replace(/^arxiv:/i, "").toLowerCase();
  if (!/^(?:\d{4}\.\d{4,5}|[a-z][a-z-]*(?:\.[a-z]{2})?\/\d{7})(?:v[1-9]\d*)?$/.test(id)) return null;
  return id.replace(/v\d+$/, "");
}
