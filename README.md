# PaperAloud

**Knowledge beyond the written word.**

PaperAloud helps readers discover academic papers and listen to them. It extracts paper text in the browser, prepares scientific narration, and generates speech locally—without sending documents to a speech-generation service.

## What it does

- **Discover research:** Browse and search papers, then open a structured reading workspace.
- **Read documents:** Extract papers from supported sources or upload a PDF. Original document text remains available alongside narration-ready text.
- **Prepare scientific narration:** Clean common PDF artifacts, handle citations and section headings, and convert recognized equations, symbols, units, and formulas into spoken language. Uncertain expressions are flagged rather than guessed.
- **Choose a narration mode:**
  - **Full Narration** (default) prepares the complete accessible paper, with references and acknowledgments skipped by default.
  - **Research Summary** produces an AI-generated, six-part overview: research question, background, methodology, key findings, limitations, and implications. It analyzes the accessible paper text, including extracted figure captions and table values, before writing the summary. Review its claims and numbers against the source.
- **Listen and navigate:** Select a male or female voice, adjust playback speed and volume, pause/resume, seek, and navigate by section. Speech is generated incrementally and played through an AudioWorklet.
- **Keep a local library:** Documents and generated audio are stored in browser storage. The library route remains available even though it is not in the primary navigation.
- **Measure speech performance:** Use `/benchmark` to run device-specific TTS tests and export results. See [PERFORMANCE_REPORT.md](./PERFORMANCE_REPORT.md) for model details and known limitations.

## Speech and summary models

### Text-to-speech

Speech uses [`phonon-tts`](https://www.npmjs.com/package/phonon-tts), a browser runtime for the Phonon English model family, which is based on Pocket TTS. The application streams native PCM frames from a persistent worker to an AudioWorklet. The model and predefined voices are cached in the browser; generated audio is cached separately in IndexedDB. No voice cloning is used.

The benchmark is intended for measurements on the device being evaluated. **Performance targets are goals, not verified claims**; latency, memory use, interruptions, and speech quality vary by browser and hardware.

### Research summaries

Summaries run locally in a browser worker using Transformers.js and the q4 ONNX version of [`Xenova/flan-t5-small`](https://huggingface.co/Xenova/flan-t5-small) (Apache-2.0, pinned revision). The first summary request downloads about **165 MiB of model assets**, plus runtime files; the browser caches the model for later use. WebGPU is attempted when available, with a WASM/CPU fallback. The model is loaded only when Research Summary is requested.

The summary pipeline processes the full accessible paper text in ordered chunks, condenses the evidence, and then sends each completed summary section to the speech player as it is written. Speech can begin before all six sections are finished, though the initial paper-analysis pass must complete first. The model is compact and can omit context or produce unsupported claims. Summary quality, generation latency, and peak model memory have not been experimentally measured.

To select a compatible Transformers.js text-to-text model and revision at build time, set:

```bash
NEXT_PUBLIC_PAPERALOUND_SUMMARY_MODEL_ID=Xenova/flan-t5-small
NEXT_PUBLIC_PAPERALOUND_SUMMARY_MODEL_REVISION=311454e83bc784267fd7eef5940ee854144abbec
```

Changing the model may change its license, required assets, performance, and quality. Confirm its license and browser compatibility before deploying.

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

The production build uses Next.js Webpack mode for reliable worker and WASM asset bundling. Build and test results do not replace device-specific speech benchmarking or a human review of scientific pronunciation and generated summaries.

## Deployment and privacy

PaperAloud is a Next.js, TypeScript, and React application intended for standard Vercel deployment. Speech and summary inference run in the user's browser; Vercel does not run inference or serve model endpoints. Model files are fetched directly by the browser from their public model repositories when needed.

Paper extraction, preprocessing, summarization, and speech generation are client-side. Cached documents, playback state, and audio remain in browser storage. Research summaries are marked AI-generated and cached separately from narration text and audio. No paid inference API, Python inference server, GPU server, or additional database is required.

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

- [Performance report](./PERFORMANCE_REPORT.md) — architecture, model sizes and licensing, compatibility, measurement status, and deployment notes.
- [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) and [Phonon browser runtime](https://github.com/gradium-ai/xn-ptts/tree/main/ptts-wasm/js).
- [Transformers.js documentation](https://huggingface.co/docs/transformers.js).
