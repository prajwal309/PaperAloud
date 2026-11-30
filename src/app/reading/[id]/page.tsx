import { notFound } from "next/navigation";
import { fetchPublication } from "@/lib/research";
import { ReadingWorkspace } from "@/components/reading-workspace";

export const instant = false;

export default async function ReadingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const publication = await fetchPublication(decodeURIComponent(id));
  if (!publication) notFound();
  return <ReadingWorkspace publication={publication} />;
}
