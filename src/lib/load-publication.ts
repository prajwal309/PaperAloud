import { getCachedDocument, cacheDocument } from "./document-cache";
import { extractArxivHtml } from "./html-extractor";
import { extractPdfDocument, PDF_EXTRACTION_VERSION } from "./pdf-extractor";
import type { ScientificDocument } from "./document-schema";
import type { Publication } from "./research";

export async function loadPublication(publication: Publication, signal: AbortSignal): Promise<ScientificDocument> {
  const version = publication.arxivVersion ? `v${publication.arxivVersion}` : undefined;
  const arxivId = `${publication.arxivId}${version ?? ""}`;
  const cached = await getCachedDocument(publication.id);
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  if (cached && cached.metadata.version === version &&
      (cached.adapter !== "arxiv-html" || cached.mathMarkupVersion === 2) &&
      (cached.adapter !== "pdfjs" || cached.pdfExtractionVersion === PDF_EXTRACTION_VERSION)) return cached;

  const htmlResponse = await fetch(`/api/document/${encodeURIComponent(arxivId)}?format=html`, { signal });
  let document: ScientificDocument;
  if (htmlResponse.ok) {
    document = extractArxivHtml(await htmlResponse.text(), publication);
  } else {
    const pdfResponse = await fetch(`/api/document/${encodeURIComponent(arxivId)}?format=pdf`, { signal });
    if (!pdfResponse.ok) throw new Error("The arXiv HTML and PDF representations could not be retrieved.");
    document = await extractPdfDocument(await pdfResponse.arrayBuffer(), publication);
  }
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  document.metadata.version = version;
  await cacheDocument(document);
  return document;
}
