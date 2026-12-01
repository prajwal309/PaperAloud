"use client";

import Link from "next/link";
import { Menu, Search, Upload, X } from "lucide-react";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { UploadDialog } from "./upload-dialog";

const navigation = [
  { href: "/discover", label: "Discover" },
  { href: "/about", label: "About" },
  { href: "/developer", label: "Developer" },
  { href: "/support", label: "Support PaperAloud" },
];

export function SiteHeader() {
  const [uploadOpen, setUploadOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const active = (href: string) => pathname === href || (href !== "/" && pathname.startsWith(href));

  return (
    <>
      <header className="border-b border-[var(--line)] bg-[var(--paper)]">
        <div className="mx-auto flex h-[72px] max-w-[1180px] items-center justify-between px-5 lg:px-8">
          <div className="flex flex-col items-start">
            <Link href="/" className="wordmark leading-none" aria-label="PaperAloud home">
              PaperAloud
            </Link>
            <span className="mt-1 text-[11px] font-normal leading-none text-[var(--muted)]">Listen to research.</span>
          </div>
          <nav className="hidden items-center gap-5 text-[13px] lg:gap-7 lg:text-sm md:flex" aria-label="Primary navigation">
            {navigation.map((item) => (
              <Link key={item.href} className={`nav-link ${active(item.href) ? "active" : ""}`} href={item.href}>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/discover" className="icon-button" aria-label="Search papers">
              <Search size={18} strokeWidth={1.7} />
            </Link>
            <button className="upload-button" onClick={() => setUploadOpen(true)}>
              <Upload size={16} strokeWidth={1.7} />
              <span className="hidden sm:inline">Upload Paper</span>
            </button>
            <button
              className="icon-button md:hidden"
              type="button"
              aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={menuOpen}
              aria-controls="mobile-primary-navigation"
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav id="mobile-primary-navigation" className="border-t border-[var(--line)] px-5 py-2 md:hidden" aria-label="Mobile primary navigation">
            {navigation.map((item) => (
              <Link
                key={item.href}
                className={`block border-b border-[var(--line)] py-3 text-sm last:border-b-0 ${active(item.href) ? "font-semibold text-[var(--burgundy)]" : "text-[var(--muted)]"}`}
                href={item.href}
                aria-current={active(item.href) ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} />
    </>
  );
}
