import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight } from "lucide-react";

export const metadata = { title: "Developer" };

export default function DeveloperPage() {
  return (
    <main className="mx-auto w-full max-w-[980px] flex-1 px-5 py-10 lg:px-8 lg:py-14">
      <section className="grid gap-8 border-y border-[var(--line)] py-8 md:grid-cols-[minmax(0,1.5fr)_minmax(240px,0.8fr)] md:items-center md:gap-12 md:py-12">
        <div>
          <p className="eyebrow">The person behind the project</p>
          <h1 className="mt-4 max-w-2xl font-sans text-[34px] font-medium leading-[1.13] md:text-[44px]">
            Meet the researcher building a new way to listen to science.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-[var(--muted)]">
            Meet the planetary-science researcher trying to get research out of the PDF and into
            your headphones—without making the science sound like it needs a nap.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link className="primary-button" href="/discover">Explore research</Link>
            <Link className="inline-flex min-h-10 items-center border border-[var(--line)] px-4 text-sm text-[var(--burgundy)] transition-colors hover:border-[var(--burgundy)]" href="/support">
              Support PaperAloud
            </Link>
          </div>
        </div>
        <aside className="border border-[var(--line)] bg-[var(--surface)] p-6 md:p-7">
          <div className="relative overflow-hidden rounded border border-[var(--champagne)]">
            <Image
              src="/images/developer.jpg"
              alt="Prajwal Niraula"
              width={280}
              height={280}
              className="aspect-square w-full object-cover"
            />
          </div>
          <h2 className="mt-5 font-sans text-2xl font-medium">Prajwal Niraula</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Post-Doctoral Fellow at MIT.
          </p>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-3 text-sm">
            <a href="https://www.linkedin.com/in/prajwal-niraula-bb842344/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
              LinkedIn profile <ArrowUpRight size={13} />
            </a>
            <a href="https://github.com/prajwal309" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
              Research code <ArrowUpRight size={13} />
            </a>
          </div>
        </aside>
      </section>

      <section className="grid gap-8 border-b border-[var(--line)] py-8 text-[15px] leading-7 text-[var(--muted)] md:grid-cols-2 md:gap-12 md:py-10">
        <div>
          <p className="eyebrow">Research background</p>
          <h2 className="mt-3 font-sans text-2xl font-medium text-[var(--burgundy)]">Grounded in planetary science</h2>
          <p className="mt-4">
            Prajwal’s public research projects include computational analysis of exoplanet phase
            curves and tools for generating molecular cross-sections for atmospheric modeling.
            In less planetary-sized words: he studies faraway worlds, wrangles data, and occasionally
            asks a plot to explain itself.
          </p>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <a href="https://github.com/prajwal309/MITSuperCloud" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
              Phase-curve analysis
            </a>
            <a href="https://github.com/prajwal309/hapi4petitRadtrans" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
              Atmospheric cross-sections
            </a>
          </div>
        </div>
        <div>
          <p className="eyebrow">Why PaperAloud</p>
          <h2 className="mt-3 font-sans text-2xl font-medium text-[var(--burgundy)]">A paper should fit more moments in your day</h2>
          <p className="mt-4">
            Research papers are full of big ideas—and sometimes paragraphs that have clearly never
            met a coffee break. PaperAloud grew from a simple question: could listening make research
            easier to fit into the day, while keeping the original paper and its detail close by?
          </p>
        </div>
      </section>

      <section className="grid gap-5 py-8 md:grid-cols-[1fr_auto] md:items-end md:py-10">
        <div>
          <p className="eyebrow">The vision</p>
          <h2 className="mt-3 max-w-2xl font-sans text-2xl font-medium text-[var(--burgundy)]">
            Turn the research rabbit hole into one you can take along.
          </h2>
          <p className="mt-4 max-w-2xl text-[15px] leading-7 text-[var(--muted)]">
            The goal is a thoughtful listening layer for research: discover a paper, prepare clear
            narration, and listen without losing the source—or your place in the argument.
          </p>
        </div>
        <Link className="text-sm font-medium underline underline-offset-4" href="/about">Learn more about PaperAloud</Link>
      </section>
    </main>
  );
}
