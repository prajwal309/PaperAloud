import { ReadingWorkspace } from "@/components/reading-workspace";
import type { Publication } from "@/lib/research";

export const instant = false;

export default async function UploadedReadingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const placeholder: Publication = {
    id: decodeURIComponent(id),
    arxivId: "",
    title: "Uploaded document",
    authors: [],
    submitted: "",
    abstract: "",
    topic: "All Papers",
    pdfUrl: "",
    absUrl: "",
  };
  return <ReadingWorkspace publication={placeholder} uploadId={decodeURIComponent(id)} />;
}
