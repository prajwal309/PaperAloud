import Link from "next/link";
import { ArrowUpRight, BookOpen, Headphones, Sparkles } from "lucide-react";

export const metadata = { title: "Support PaperAloud" };

const priorities = [
  {
    icon: BookOpen,
    title: "Keep research within reach",
    description: "Help cover the ongoing hosting and maintenance that keep discovery, reading, and listening available.",
  },
  {
    icon: Headphones,
    title: "Make speech better",
    description: "Support improvements to scientific pronunciation, voice quality, and responsive playback.",
  },
  {
    icon: Sparkles,
    title: "Open the door wider",
    description: "Make room for accessibility refinements and thoughtful support for more research disciplines.",
  },
];

const fundingLevels = [
  {
    amount: "$100",
    title: "Keep PaperAloud available",
    steps: [
      "Review domain, hosting, and model-delivery needs.",
      "Prioritize essential maintenance and reliability fixes.",
    ],
  },
  {
    amount: "$500",
    title: "Improve scientific speech",
    steps: [
      "Run repeatable voice and browser performance checks.",
      "Address the highest-impact pronunciation and playback issues.",
    ],
  },
  {
    amount: "$1,000",
    title: "Make listening work for more people",
    steps: [
      "Test mobile, keyboard, and assistive-technology workflows.",
      "Improve accessibility and long-document listening based on those tests.",
    ],
  },
  {
    amount: "$2,500",
    title: "Broaden research coverage",
    steps: [
      "Evaluate scientific terminology and narration needs across more fields.",
      "Prioritize compatible speech improvements and sustainable asset delivery.",
    ],
  },
];

export default function SupportPage() {
  return (
    <main className="mx-auto w-full max-w-[980px] flex-1 px-5 py-10 lg:px-8 lg:py-14">
      <section className="border-y border-[var(--line)] py-8 md:py-12">
        <p className="eyebrow">An independent research project</p>
        <div className="mt-4 grid gap-8 md:grid-cols-[minmax(0,1.4fr)_minmax(250px,0.7fr)] md:items-end md:gap-12">
          <div>
            <h1 className="max-w-2xl font-sans text-[36px] font-medium leading-[1.12] md:text-[46px]">
              Help make the world of research easier to hear.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-[var(--muted)]">
              PaperAloud is being built to make academic knowledge more approachable through
              discovery and audio. If you believe in that vision, your support can help it grow.
            </p>
          </div>
          <aside className="border border-[var(--line)] bg-[var(--surface)] p-5 md:p-6">
            <p className="eyebrow">Support status</p>
            <p className="mt-3 font-sans text-xl font-medium text-[var(--burgundy)]">Contributions are coming soon</p>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              If PaperAloud helps you explore or keep up with research, you can contribute any
              amount toward its continued development.
            </p>
            <a
              className="primary-button mt-5 inline-flex items-center gap-2"
              href="https://buymeacoffee.com/fznfire"
              target="_blank"
              rel="noopener noreferrer"
            >
              Buy Me a Coffee <ArrowUpRight size={15} />
            </a>
            <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
              Contributions are voluntary. PaperAloud’s core features will remain free to use.
            </p>
          </aside>
        </div>
      </section>

      <section className="py-8 md:py-10">
        <p className="eyebrow">What support could make possible</p>
        <h2 className="mt-3 font-sans text-2xl font-medium text-[var(--burgundy)]">A practical path forward</h2>
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {priorities.map(({ icon: Icon, title, description }, index) => (
            <article key={title} className="border border-[var(--line)] bg-[var(--surface)] p-5 md:p-6">
              <div className="flex items-center justify-between">
                <Icon size={20} strokeWidth={1.5} className="text-[var(--burgundy)]" aria-hidden="true" />
                <span className="font-serif text-lg text-[var(--champagne)]">0{index + 1}</span>
              </div>
              <h3 className="mt-5 font-sans text-lg font-medium text-[var(--burgundy)]">{title}</h3>
              <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-[var(--line)] py-7 md:py-9">
        <p className="eyebrow">Proposed cumulative funding plan</p>
        <h2 className="mt-3 font-sans text-2xl font-medium text-[var(--burgundy)]">What different funding levels could unlock</h2>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--muted)]">
          Each milestone builds on the work before it. These are proposed priorities, not audited
          costs, current spending, or guaranteed delivery dates; actual expenses and scope may vary.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {fundingLevels.map(({ amount, title, steps }) => (
            <article key={amount} className="border border-[var(--line)] bg-[var(--surface)] p-5 md:p-6">
              <p className="font-serif text-2xl text-[var(--burgundy)]">{amount}</p>
              <h3 className="mt-2 font-sans text-lg font-medium">{title}</h3>
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-6 text-[var(--muted)]">
                {steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
            </article>
          ))}
        </div>
        <p className="mt-4 text-xs leading-5 text-[var(--muted)]">
          The dollar figures are cumulative targets. Core access to PaperAloud is intended to remain free.
        </p>
      </section>

      <section className="border-y border-[var(--line)] py-7 md:py-8">
        <p className="eyebrow">How to help</p>
        <h2 className="mt-3 font-sans text-2xl font-medium text-[var(--burgundy)]">A simple, practical ask</h2>
        <div className="mt-5 grid gap-5 md:grid-cols-3">
          <div>
            <h3 className="font-medium text-[var(--burgundy)]">1. Contribute what feels right</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Use the Buy Me a Coffee link above to make a voluntary contribution of any amount.</p>
          </div>
          <div>
            <h3 className="font-medium text-[var(--burgundy)]">2. Help improve the next release</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Support goes toward keeping the service available, improving scientific speech, and making listening more accessible.</p>
          </div>
          <div>
            <h3 className="font-medium text-[var(--burgundy)]">3. Share PaperAloud</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">If contributing is not right for you, introduce PaperAloud to a colleague, lab, or reading group.</p>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4 border-t border-[var(--line)] py-7 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-sans text-xl font-medium text-[var(--burgundy)]">For now, pass the idea along.</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Discover research or meet the developer behind PaperAloud.</p>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href="/discover" className="inline-flex items-center gap-1 underline underline-offset-4">
            Explore papers <ArrowUpRight size={14} />
          </Link>
          <Link href="/developer" className="inline-flex items-center gap-1 underline underline-offset-4">
            Meet the developer <ArrowUpRight size={14} />
          </Link>
        </div>
      </section>
    </main>
  );
}
