import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-[var(--line)] bg-[var(--surface)]">
      <div className="mx-auto flex min-h-16 max-w-[1180px] flex-col justify-between gap-3 px-5 py-5 text-xs text-[var(--muted)] sm:flex-row sm:items-center lg:px-8">
        <p><span className="font-semibold text-[var(--burgundy)]">PaperAloud</span> — Knowledge beyond the written word.</p>
        <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Footer navigation">
          <Link href="/discover">Discover</Link>
          <Link href="/about">About</Link>
          <Link href="/developer">Developer</Link>
          <Link href="/support">Support PaperAloud</Link>
          <Link href="/privacy">Privacy</Link>
        </nav>
      </div>
    </footer>
  );
}
