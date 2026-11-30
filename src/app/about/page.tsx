export const metadata = { title: "About" };

export default function AboutPage() {
  return (
    <main className="mx-auto w-full max-w-[860px] flex-1 px-5 py-12 lg:px-8">
      <p className="eyebrow">About PaperAloud</p>
      <h1 className="mt-4 max-w-2xl font-sans text-[38px] leading-[1.12]">Research should be found and understood, not merely stored.</h1>
      <div className="mt-8 grid gap-8 border-t border-[var(--line)] pt-8 text-[16px] leading-8 text-[var(--muted)] md:grid-cols-2">
        <p>
          PaperAloud is a research-first platform for discovering scientific publications and engaging with them through
          listening and focused study. It begins with exoplanet research and the open archive of arXiv.
        </p>
        <p>
          The platform is designed around a quiet, academic reading experience: clear metadata, direct source links,
          local bookmarks, and a foundation that can expand across scientific disciplines.
        </p>
      </div>
    </main>
  );
}
