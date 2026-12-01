import type { DocumentMetadata } from "../document-schema";
import { normalizeScientificText } from "../narration/normalize";
import type { SpeechSegment } from "./segments";

function institutionName(affiliation: string | undefined): string | undefined {
  if (!affiliation) return undefined;
  const parts = affiliation.split(/[,;]/).map((part) => part.trim()).filter(Boolean);
  const index = parts.findIndex((part) =>
    /\b(?:universit\p{L}*|college|institut\p{L}*|observator\p{L}*|laborator\p{L}*|academy|research cent(?:er|re)|hospital|NASA|ESA|CNRS)\b/iu.test(part),
  );
  const institution = parts[index];
  if (!institution || /\b\d{3,}\b|\b(?:street|road|avenue|boulevard|postal|zip code)\b/iu.test(institution)) return undefined;
  if (/^university of california$/i.test(institution) &&
      /^(?:berkeley|davis|irvine|los angeles|merced|riverside|san diego|san francisco|santa barbara|santa cruz)$/i.test(parts[index + 1] ?? "")) {
    return `${institution}, ${parts[index + 1]}`;
  }
  return institution.replace(/[.,]+$/, "");
}

export function introductionSegment(metadata: DocumentMetadata, documentId: string): SpeechSegment {
  const authors = metadata.authors.map((author) => author.trim()).filter(Boolean);
  const affiliation = institutionName(metadata.firstAuthorAffiliation);
  const authorText = authors[0]
    ? ` by ${authors[0]}${affiliation ? ` from ${affiliation}` : ""}${authors.length > 1 ? ", and colleagues" : ""}`
    : "";
  const normalized = normalizeScientificText(`A paper${authorText}.`);
  return {
    id: `${documentId}-narration-introduction-v2`,
    sourceId: documentId,
    sectionId: `${documentId}-narration-introduction`,
    sectionTitle: "Paper introduction",
    text: normalized.text,
    warnings: normalized.warnings.map((warning) => warning.message),
    pauseAfterSeconds: 0.3,
  };
}
