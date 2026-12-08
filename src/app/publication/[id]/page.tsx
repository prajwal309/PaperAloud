import { ListeningCount } from "@/components/listening-count";
import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { fetchPublication } from "@/lib/research";
import { paperDateLabel } from "@/lib/listing-dates";
import { notFound } from "next/navigation";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const paper = await fetchPublication(decodeURIComponent(id));
  return paper ? { title: paper.title, description: paper.abstract.slice(0, 160) } : { title: "Publication" };
}

export default async function PublicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const paper = await fetchPublication(decodeURIComponent(id));
  if (!paper) notFound();

  return (
    <main className="mx-auto w-full max-w-[860px] flex-1 px-5 py-12 lg:px-8">
      <p className="eyebrow">{paper.topic}</p>
      <h1 className="mt-4 font-sans text-[32px] leading-[1.15] tracking-[-0.025em] md:text-[42px]">{paper.title}</h1>
      <p className="mt-5 text-sm leading-7 text-[var(--muted)]">{paper.authors.join(", ")}</p>
      <div className="mt-6 flex items-center gap-5 border-y border-[var(--line)] py-4 text-xs text-[var(--muted)]">
        <time dateTime={paper.listingDate ?? paper.submitted}>{paperDateLabel(paper.listingDate, paper.submitted, "long")}</time>
        <span>arXiv:{paper.arxivId}</span>
        <ListeningCount paper={paper.arxivId} />
        <a className="ml-auto inline-flex items-center gap-1 text-[var(--ink)]" href={paper.absUrl} target="_blank" rel="noreferrer">
          View on arXiv <ExternalLink size={13} />
        </a>
      </div>
      <section className="py-8">
        <h2 className="text-sm font-semibold uppercase tracking-[0.08em]">Abstract</h2>
        <p className="mt-5 text-[17px] leading-8">{paper.abstract}</p>
      </section>
      <Link className="primary-button" href={`/reading/${encodeURIComponent(paper.id)}`}>
        Open reading workspace
      </Link>
    </main>
  );
}
