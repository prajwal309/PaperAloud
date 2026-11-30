import { ResearchList } from "@/components/research-list";
import { fetchPublications } from "@/lib/research";

export default async function Home() {
  let feed;
  try {
    feed = await fetchPublications(50);
  } catch {
    feed = null;
  }
  if (!feed) {
    return (
      <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-16 lg:px-8">
        <p className="eyebrow">Research feed</p>
        <h1 className="mt-3 font-sans text-3xl">The latest research is temporarily unavailable.</h1>
        <p className="mt-3 max-w-xl text-sm leading-7 text-[var(--muted)]">
          arXiv could not be reached. Please try again shortly; no publication data has been fabricated.
        </p>
      </main>
    );
  }
  const { papers, updatedAt } = feed;
  return (
    <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-9 lg:px-8">
        <section className="mb-9 flex flex-col justify-between gap-5 border-b border-[var(--line)] pb-7 sm:flex-row sm:items-end">
          <div>
            <h1 className="font-sans text-[30px] leading-none tracking-[-0.02em]">PaperAloud</h1>
            <p className="mt-2 text-[15px] italic text-[var(--muted)]">Knowledge beyond the written word.</p>
          </div>
          <p className="max-w-xs text-sm leading-6 text-[var(--muted)]">
            Discover, listen to, and explore the latest scientific research.
          </p>
        </section>
        <div className="mb-5 flex items-end justify-between">
          <h2 className="text-xl font-medium tracking-[-0.02em]">Latest in Exoplanet Research</h2>
          <p className="hidden text-xs text-[var(--muted)] sm:block">
            Feed updated {new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(updatedAt))}
          </p>
        </div>
        <ResearchList papers={papers} />
    </main>
  );
}
