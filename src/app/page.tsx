import { connection } from "next/server";
import { Suspense } from "react";
import { ResearchList } from "@/components/research-list";
import { readListeningTotals } from "@/lib/listening/totals";
import { formatFeedUpdateTime } from "@/lib/feed-update-time";
import { fetchPublications } from "@/lib/research";

export default function Home() {
  return (
    <Suspense fallback={
      <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-10 lg:px-8">
        <p role="status" className="text-sm text-[var(--muted)]">Loading latest research…</p>
      </main>
    }>
      <ResearchFeed />
    </Suspense>
  );
}

async function ResearchFeed() {
  await connection();
  let feed;
  try {
    feed = await fetchPublications(50);
  } catch (error) {
    console.warn("Could not load arXiv research feed", error);
    feed = null;
  }
  if (!feed) {
    return (
      <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-16 lg:px-8">
        <p className="eyebrow">Research feed</p>
        <h1 className="mt-3 font-sans text-3xl">The latest research is temporarily unavailable.</h1>
        <p className="mt-3 max-w-xl text-sm leading-7 text-[var(--muted)]">
          arXiv could not be reached. Please try again shortly.
        </p>
      </main>
    );
  }
  const { papers, updatedAt } = feed;
  const listeningTotals = await readListeningTotals(papers.map(({ arxivId }) => arxivId));
  return (
    <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-7 lg:px-8">
        <div className="mb-5 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
          <h1 className="text-xl font-medium tracking-[-0.02em]">Latest in Exoplanet Research</h1>
          <p className="text-xs text-[var(--muted)] sm:text-right">
            Feed updated <time dateTime={updatedAt}>{formatFeedUpdateTime(updatedAt)}</time>
          </p>
        </div>
        <ResearchList papers={papers} listeningTotals={listeningTotals} />
    </main>
  );
}
