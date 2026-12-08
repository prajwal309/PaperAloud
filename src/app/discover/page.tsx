import { connection } from "next/server";
import { Suspense } from "react";
import { ResearchList } from "@/components/research-list";
import { readListeningTotals } from "@/lib/listening/totals";
import { formatFeedUpdateTime } from "@/lib/feed-update-time";
import { fetchPublications } from "@/lib/research";

export const metadata = { title: "Discover" };

export default function DiscoverPage() {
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
    feed = await fetchPublications();
  } catch (error) {
    console.warn("Could not load arXiv research feed", error);
    feed = null;
  }
  if (!feed) {
    return (
      <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-16 lg:px-8">
        <h1 className="font-sans text-3xl">Research feed unavailable</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">arXiv could not be reached. Please try again shortly.</p>
      </main>
    );
  }
  const { papers, updatedAt } = feed;
  const listeningTotals = await readListeningTotals(papers.map(({ arxivId }) => arxivId));
  return (
    <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-10 lg:px-8">
        <p className="eyebrow">Research discovery</p>
        <h1 className="mt-3 font-sans text-3xl">Latest in Exoplanet Research</h1>
        <p className="mt-3 mb-8 text-xs text-[var(--muted)]">
          Feed updated <time dateTime={updatedAt}>{formatFeedUpdateTime(updatedAt)}</time>
        </p>
        <ResearchList papers={papers} listeningTotals={listeningTotals} />
    </main>
  );
}
