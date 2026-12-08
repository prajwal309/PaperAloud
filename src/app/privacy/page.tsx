export const metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-[860px] flex-1 px-5 py-12 lg:px-8">
      <p className="eyebrow">Privacy</p>
      <h1 className="mt-4 font-sans text-[38px]">Privacy Policy</h1>
      <div className="mt-8 max-w-2xl space-y-7 border-t border-[var(--line)] pt-8 text-[16px] leading-8 text-[var(--muted)]">
        <section>
          <h2 className="mb-2 font-sans text-sm font-semibold uppercase tracking-[0.08em] text-[var(--ink)]">Saved publications</h2>
          <p>Bookmarks are stored only in your browser&apos;s local storage. They are not sent to a PaperAloud account or server.</p>
        </section>
        <section>
          <h2 className="mb-2 font-sans text-sm font-semibold uppercase tracking-[0.08em] text-[var(--ink)]">Uploaded documents</h2>
          <p>PDF files remain local to the browser. PaperAloud does not upload, process, or retain documents on an external service in this foundation stage.</p>
        </section>
        <section>
          <h2 className="mb-2 font-sans text-sm font-semibold uppercase tracking-[0.08em] text-[var(--ink)]">Listening points</h2>
          <p>For public arXiv papers, PaperAloud uses a server-secret hash of the network IP address to limit repeat credit. The application does not store the raw IP address. Duplicate-check records expire after 24 hours, temporary playback records expire sooner, and aggregate points are kept. Listening verification uses no cookies, accounts, persistent browser identifiers, or fingerprinting. A shared network can share one credit allowance. You can listen even if verification is skipped or credit is rejected.</p>
        </section>
        <section>
          <h2 className="mb-2 font-sans text-sm font-semibold uppercase tracking-[0.08em] text-[var(--ink)]">Research metadata</h2>
          <p>Publication metadata is retrieved from arXiv and cached for approximately five minutes. PaperAloud does not add advertising trackers or analytics.</p>
        </section>
      </div>
    </main>
  );
}
