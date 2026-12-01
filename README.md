# PaperAloud

**Listen to research.**

PaperAloud helps readers discover academic papers and listen to them. It extracts paper text in the browser, prepares scientific narration, and generates speech locally—without sending documents to a speech-generation service.

## What it does

- **Discover research:** Browse and search papers, then open a structured reading workspace.
- **Read documents:** Extract papers from supported sources or upload a PDF. Original document text remains available alongside narration-ready text.
- **Prepare scientific narration:** Clean common PDF artifacts, handle citations and section headings, and convert recognized equations, symbols, units, and formulas into spoken language. Uncertain expressions are flagged rather than guessed.
- **Listen with one click:**
  - **Full Paper** narrates the complete accessible paper.
  - **Abstract** narrates the original arXiv abstract, or the identified abstract section of an uploaded PDF.
  - **Conclusion** narrates the authors' conclusion section without generating or paraphrasing text. If no reliable conclusion can be identified, it reports “Conclusion unavailable.”
- **Listen and navigate:** Select a male or female voice, adjust playback speed and volume, pause/resume, seek, and navigate by section. Speech is generated incrementally and played through an AudioWorklet.
- **Paper introduction:** Full Paper starts with the first author and, when identifiable, the institution from that author's first affiliation. Multiple-author papers also mention colleagues. Abstract and Conclusion start directly with their content.
- **Chapters:** Navigation groups subsections under their top-level section. Subsection headings and content remain in the narration, and chapter estimates include their full content.
- **Keep a local library:** Documents and generated audio are stored in browser storage. The library route remains available even though it is not in the primary navigation.
- **Measure speech performance:** Use `/benchmark` to run device-specific TTS tests and export results.

## Speech and conclusion narration

### Text-to-speech

Speech uses [`phonon-tts`](https://www.npmjs.com/package/phonon-tts), a browser runtime for the Phonon English model family, which is based on Pocket TTS. The application streams native PCM frames from a persistent worker to an AudioWorklet. The model and predefined voices are cached in the browser; generated audio is cached separately in IndexedDB. No voice cloning is used.

Scientific preprocessing converts supported TeX, HTML MathML, symbols and units to spoken text. Expressions it cannot safely interpret are announced as “the equation” and flagged for review; complex PDF layout and unsupported notation may still need manual comparison with the source.

On opening the site, the shared speech engine loads asynchronously and runs a silent warm-up using the saved voice. It reuses cached model files and retries temporary initialization failures; playback also retries on demand. Automatic preparation is skipped when browser data saving is enabled, on 2G connections, or when the `auditoria-tts-prefetch` local-storage preference is `off`. Listening still loads the model on demand in those cases.

The benchmark is intended for measurements on the device being evaluated. **Performance targets are goals, not verified claims**; latency, memory use, interruptions, and speech quality vary by browser and hardware.

### Conclusion narration

Conclusion playback selects text from the extracted paper sections using common heading variants, including numbered headings, “Summary and Conclusions,” “Discussion and Conclusions,” and “Concluding Remarks.” It stops at appendices, acknowledgments, references, supplements, availability statements, and other back matter. The selected author-written text is scientifically normalized for speech and sent directly to the existing streaming TTS engine; no generative model or summarization API is used. If no reliable conclusion is found, playback reports “Conclusion unavailable.”

Abstract playback uses arXiv metadata directly when available, without downloading the paper; uploaded PDFs use their extracted Abstract section. If no abstract is identifiable, playback reports that it is unavailable. Full Paper and Conclusion durations are estimated when their text is retrieved, without downloading papers just to show durations. Prepared narration and generated audio use browser storage; duration estimates are kept for the current browser session. Audio cache keys separate Abstract, Conclusion and Full Paper playback while retaining the existing voice, model, document-version, and text identifiers.

## Run locally

**Requirements:** Node.js 22.x and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Verify changes

```bash
npm run lint
npm test
npx tsc --noEmit
npm run build
```

The production build uses Next.js Webpack mode for reliable worker and WASM asset bundling. Build and test results do not replace device-specific speech benchmarking or a human review of scientific pronunciation and extracted paper text.

## Deployment and privacy

PaperAloud is a Next.js, TypeScript, and React application intended for standard Vercel deployment. Speech inference runs in the user's browser; Vercel does not run inference or serve model endpoints. Speech model files are fetched directly by the browser during automatic preparation or when needed.

Paper dates come from arXiv's Earth and Planetary Astrophysics recent daily listings, rather than Atom's original submission timestamp. The original submission and latest revision timestamps remain in the metadata; an exact public announcement timestamp is not inferred. Listing dates are calendar dates, not timestamps: arXiv's published listings account for the Eastern-time announcement schedule, holidays and deferred mailings. Papers outside the recent listing, including older saved items, show "Listing date unavailable" unless a listing date was previously saved. Saved papers are refreshed from the recent listing when the library opens. arXiv responses are revalidated approximately every five minutes; upstream caches and revalidation can cause additional delay.

Paper extraction, conclusion selection, scientific text normalization, and speech generation are client-side. Cached documents, playback state, and audio remain in browser storage. Conclusion narration uses original source wording and does not download a summarization model or call an AI text-generation service. No paid inference API, Python inference server, GPU server, or additional database is required.

Some scanned PDFs may not contain extractable text. PDF extraction may also lose multi-column reading order or table structure; review extraction warnings and compare important content with the original paper.

## Main routes

- `/discover` — paper discovery
- `/reading/[id]` — paper reading and narration workspace
- `/reading/upload/[id]` — uploaded PDF workspace
- `/library` — locally saved papers
- `/benchmark` — TTS performance benchmark
- `/developer` — developer information
- `/support` — voluntary project support

## Further reading

- [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) and [Phonon browser runtime](https://github.com/gradium-ai/xn-ptts/tree/main/ptts-wasm/js).
