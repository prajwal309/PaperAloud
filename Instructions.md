# Step 1 — Establish the PaperAloud Website

Create a professional academic paper-to-audio web application named **PaperAloud**, with the tagline **"Knowledge beyond the written word."**

PaperAloud should be a research-first platform that makes discovering and listening to scientific publications effortless. Users should not need to upload a paper before experiencing the website. Instead, present the latest scientific publications immediately upon arrival.

## 1. Technology stack

Use:
- Next.js App Router
- TypeScript
- Tailwind CSS
- shadcn/ui
- Lucide icons
- Browser-local storage
- Vercel Hobby-compatible architecture

Prioritize lightweight dependencies, reusable components, maintainability, and minimal operating costs.

## 2. Visual identity and design

Think like a senior UI/UX designer creating a premium scholarly platform inspired by established scientific journals and sophisticated audiobook applications.

- Use **Helvetica Neue** throughout the website, with Helvetica and Arial as fallback fonts.
- Create a timeless, minimalist, and intellectually sophisticated visual identity.
- Use warm off-white backgrounds, charcoal typography, and a restrained accent color.
- Design a distinctive and understated PaperAloud wordmark.
- Emphasize typography, whitespace, alignment, and visual hierarchy.
- Avoid excessive cards, gradients, shadows, oversized buttons, and generic AI aesthetics.
- Maintain consistent content widths, spacing, navigation, and typography throughout the website.

The website should feel like an established academic publication rather than an AI startup.

## 3. Navigation

Create a compact and consistent navigation bar containing:

- PaperAloud logo
- Discover
- My Library
- About
- Search icon
- Upload icon with an understated "Upload Paper" label

Uploading a paper should remain easily accessible but should not dominate the navigation or landing page.

## 4. Landing page

Make research discovery the primary experience.

Create a compact introductory section featuring:

**PaperAloud**

*Knowledge beyond the written word.*

"Discover, listen to, and explore the latest scientific research."

Avoid oversized hero sections, prominent upload boxes, unnecessary promotional content, and lengthy explanations. Users should immediately see the latest research publications without needing to scroll.

## 5. Latest research publications

Make **Latest in Exoplanet Research** the central feature of the landing page.

Automatically retrieve recent publications from arXiv's Earth and Planetary Astrophysics category (`astro-ph.EP`), prioritizing exoplanet-related research.

Use the official arXiv API or RSS feed. Display genuine, current publications rather than hardcoded examples.

Present the publications in a clean, journal-inspired list rather than a collection of oversized cards.

Each publication should include:

- Paper title
- Author names
- Publication or submission date
- arXiv identifier
- Expandable abstract
- Research topic
- Link to the original publication
- Bookmark icon to save to My Library
- Listening action once speech synthesis becomes available

Make paper titles clickable and provide a dedicated publication details page.

Group publications by announcement date and display the newest papers first.

Provide subtle research filters, including:

- All Papers
- Exoplanet Atmospheres
- Detection and Characterization
- Planet Formation
- Stellar Astrophysics
- Habitability

Include search functionality and pagination or a Load More option.

Cache publication metadata, respect arXiv API usage policies, and gracefully handle network failures. Display when the publication feed was last updated.

## 6. Paper upload

Retain manual PDF upload as a secondary feature.

- Provide access through the navigation bar.
- Open a dedicated upload dialog or page.
- Support drag-and-drop and conventional file selection.
- Validate PDF file type and size.
- Keep uploaded documents local to the user's browser.
- Do not require users to create an account.

Do not automatically upload documents to external services.

## 7. Additional pages

Establish the following pages:

- **Discover:** Browse recent scientific publications.
- **Publication Details:** View paper metadata, abstract, and original publication link.
- **Listening Workspace:** Establish the interface for future narration and playback functionality.
- **My Library:** Save, organize, and revisit publications locally.
- **About:** Explain PaperAloud's purpose and vision.
- **Privacy Policy:** Clearly explain document handling and local data storage.

Do not display nonfunctional controls as if they were operational.

## 8. Modular architecture

Establish independent modules for:

- Research discovery
- arXiv integration
- Document ingestion
- PDF processing
- Scientific text normalization
- Speech synthesis
- Audio playback
- Local persistence
- Shared UI components

Make academic categories configurable so PaperAloud can eventually expand into physics, chemistry, mathematics, computer science, medicine, and other disciplines without requiring architectural changes.

Exoplanet research is the initial focus, not a permanent limitation.

## 9. Development constraints

- Do not require authentication.
- Do not provision or migrate a database.
- Do not introduce paid APIs.
- Do not implement speech synthesis yet.
- Do not download every research PDF automatically.
- Do not fabricate publications, abstracts, or metadata.
- Do not introduce unnecessary tracking or analytics.
- Maintain compatibility with Vercel Hobby for non-commercial development.

Focus exclusively on establishing a polished, stable, and functional website foundation.

## 10. Acceptance benchmarks

Target the following:

| Metric | Target |
|---|---|
| Lighthouse performance | ≥95 |
| Lighthouse accessibility | ≥95 |
| Lighthouse SEO | ≥95 |
| Largest contentful paint | ≤2.5 seconds |
| Initial publication feed | 20–50 recent papers |
| Metadata cache duration | 1 hour |
| Responsive screen widths | 320–2560 px |
| TypeScript errors | 0 |
| Production build errors | 0 |
| Broken navigation links | 0 |
| Fabricated publications | 0 |
| Required paid services | 0 |
| Target monthly operating cost | $0 |

Run linting, type checking, automated tests, and a production build before completing this stage.

Provide a concise implementation report documenting completed functionality, benchmark results, architectural decisions, and known limitations.

Do not proceed to advanced PDF extraction, scientific text normalization, or speech synthesis until this foundational stage is complete.