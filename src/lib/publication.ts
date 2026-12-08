export type ResearchTopic =
  | "All Papers"
  | "Exoplanet Atmospheres"
  | "Detection and Characterization"
  | "Planet Formation"
  | "Stellar Astrophysics"
  | "Habitability";

export type Publication = {
  id: string;
  arxivId: string;
  title: string;
  authors: string[];
  firstAuthorAffiliation?: string;
  submitted?: string;
  categories?: string[];
  announceType?: string;
  arxivVersion?: number;
  listingDate?: string;
  announcedAt?: string;
  revisedAt?: string;
  abstract: string;
  topic: ResearchTopic;
  pdfUrl: string;
  absUrl: string;
};

export function classifyTopic(title: string, abstract: string): ResearchTopic {
  const text = `${title} ${abstract}`.toLowerCase();
  if (/atmosphere|spectroscopy|transmission spectrum|emission spectrum/.test(text))
    return "Exoplanet Atmospheres";
  if (/formation|disk|migration|protoplanet/.test(text)) return "Planet Formation";
  if (/habitability|habitable zone|biosignature/.test(text)) return "Habitability";
  if (/stellar|host star|starspots|flare/.test(text)) return "Stellar Astrophysics";
  return "Detection and Characterization";
}
