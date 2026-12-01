"use client";

import Link from "next/link";
import { Bookmark } from "lucide-react";
import { useEffect } from "react";
import { useLibrary } from "@/lib/library";
import { formatListingDate, type ListingDates } from "@/lib/listing-dates";
import { AuthorList } from "@/components/author-list";

export default function LibraryPage() {
  const { papers, remove, updateListingDates } = useLibrary();

  useEffect(() => {
    const controller = new AbortController();
    async function refreshDates() {
      try {
        const response = await fetch("/api/listing-dates", { signal: controller.signal });
        if (!response.ok) throw new Error(`Listing dates returned ${response.status}`);
        const dates: ListingDates = await response.json();
        updateListingDates(dates);
      } catch (error) {
        if (!controller.signal.aborted) console.error("Could not refresh saved paper listing dates", error);
      }
    }
    void refreshDates();
    return () => controller.abort();
  }, [updateListingDates]);

  return (
    <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-10 lg:px-8">
      <p className="eyebrow">Personal collection</p>
      <h1 className="mt-3 font-sans text-3xl">My Library</h1>
      {papers.length === 0 ? (
        <div className="mt-10 border-t border-[var(--line)] py-10">
          <Bookmark size={22} strokeWidth={1.4} />
          <p className="mt-4 text-sm text-[var(--muted)]">No saved publications yet.</p>
          <Link href="/discover" className="mt-3 inline-block text-sm underline underline-offset-4">Browse research</Link>
        </div>
      ) : (
        <div className="mt-8">
          {papers.map((paper) => (
            <article className="paper-row" key={paper.id}>
              <div className="grid grid-cols-[minmax(0,1fr)_38px] gap-3 md:grid-cols-[112px_minmax(0,1fr)_38px]">
                <time className="col-start-1 row-start-1 text-xs text-[var(--muted)] md:col-start-1 md:row-start-1" dateTime={paper.listingDate}>
                  {paper.listingDate ? formatListingDate(paper.listingDate) : "Listing date unavailable"}
                </time>
                <div className="col-span-2 col-start-1 row-start-2 min-w-0 md:col-span-1 md:col-start-2 md:row-start-1">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">{paper.topic}</p>
                  <Link href={`/publication/${encodeURIComponent(paper.id)}`} className="font-sans text-[21px] font-medium hover:underline">
                    {paper.title}
                  </Link>
                  <AuthorList authors={paper.authors} />
                </div>
                <button className="icon-button col-start-2 row-start-1 justify-self-end md:col-start-3 md:row-start-1" onClick={() => remove(paper.id)} aria-label={`Remove ${paper.title}`}>
                  <Bookmark size={18} fill="currentColor" strokeWidth={1.6} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
