# PaperAloud Pocket TTS performance report

## Summary

PaperAloud retains its paper discovery, upload/extraction, scientific narration preparation, local library, chapters, and player interface. Kokoro has been removed. The browser now uses `phonon-tts` 0.8.0, a community WASM/WebGPU browser implementation of the Phonon model family, which is built on Pocket TTS.

This is not a measured performance claim: no target browser/device audio run was available while implementing the app. Use `/benchmark` to collect device-specific results before comparing against the targets below. The benchmark exports repeated-trial JSON/CSV and reports median, population standard deviation, and p95.

## Architecture changes

- The previous Kokoro.js whole-waveform inference path has been replaced with `PhononTTS.stream()`, which yields genuine model-generated 80 ms PCM frames from its persistent worker. The app does not split completed waveforms to imitate streaming.
- The model and voice embeddings initialize in the reading workspace alongside document extraction. The runtime downloads on demand and uses the browser Cache API; generated section PCM is written asynchronously to the existing bounded IndexedDB audio cache.
- PCM is sent to a dedicated AudioWorklet. Its fixed-capacity mono ring buffer applies playback-rate resampling, waits for an adaptive initial fill, and reports playback progress, underruns, and segment boundaries. Generation is back-pressured when the bounded ring fills.
- Stop, seek, chapter changes, and voice changes abort stale streams. Pause/resume toggles the worklet without throwing away generated audio.
- Narration groups paragraphs into bounded section chunks. The runtime then performs its own sentence-aligned streaming; it is not asked to synthesize many tiny sentence fragments.

## Model, runtime, size, and licensing

| Item | Selection |
| --- | --- |
| Production checkpoint | `gradium/phonon-31m-en`, pinned to `8f7a37c94a4c58b04c8287300c53f11d2e208eae` |
| Production weights | q8 GGUF; model card reports 64.5 MB |
| Runtime | `phonon-tts` 0.8.0; MIT OR Apache-2.0 package/runtime |
| Model license | Apache-2.0 |
| Predefined voices | Zoey (female) and Easton (male), pinned from `gradium/phonon-voices`; catalog license Apache-2.0 |
| Output | Mono 24 kHz PCM |

Model and voice files are fetched directly by the client and are not redistributed in this repository. The chosen voices are precomputed catalog embeddings, not voice clones. The package's WASM dependency notices are included in its npm package.

The smaller English Pocket-TTS variants advertised by Kyutai (18.2M, 6.9M, and 1.9M parameters) were not selected: their model repository is gated and the linked community browser runtime does not document these checkpoints as public browser-ready assets. The publicly documented browser-ready choice is Phonon 31M, a Pocket-TTS-derived model. Phonon 40M English (74.6 MB q8) is also Hugging Face-gated and licensed CC BY-NC 4.0, so it is excluded from production and cannot be loaded by this unauthenticated browser app. The benchmark compares q8 versus f32 quantization of the same 31M checkpoint; this is not a parameter-count model comparison.

## Performance measurements

**Implementation-time measurements: none.** Numerical values for cold/warm initialization, model transfer, time to first PCM, listen-click-to-playback, generation duration, real-time factor, interruptions, or peak memory are intentionally not asserted here. The expected user-specific measurements are available from `/benchmark`.

The benchmark records:

- runtime-reported file sizes and whether each download was cached;
- first initialization and repeated cache-warm initialization;
- first streamed PCM, request-to-audible-playback, and run-click-to-first-playback;
- worker-reported generation duration and real-time factor;
- interruption counts and durations from the AudioWorklet;
- browser-reported JavaScript heap high-water mark, when available;
- listener-entered pronunciation and naturalness ratings for both voices.

Memory reporting is incomplete by design: browser APIs do not expose all WASM linear-memory or WebGPU allocations. The model weights alone are not a peak-memory measurement. Performance targets (warm first PCM <300 ms, audible playback <500 ms, RTF <0.3) remain goals, not verified outcomes.

## Speech quality and remaining bottlenecks

- Phonon supports English normalization for numbers, symbols, and abbreviations. The existing scientific text normalization remains in place, but equation and specialist-term pronunciations still need human review.
- The benchmark presents technical notation, numerical values, units, and abbreviations and asks listeners to rate pronunciation and naturalness. Those ratings are subjective; there is no automated pronunciation transcription score.
- The runtime uses its supported sentence-aligned text chunking, so prosody may reset at long-text chunk boundaries. Chapter navigation and seeking into uncached narration may require generating and discarding preceding PCM in the current segment.
- WebGPU may be slower or unavailable on a given device. `device: "auto"` selects it only when usable and otherwise falls back to WASM/CPU. CPU threading is limited when a deployment is not cross-origin isolated; PaperAloud does not add COOP/COEP headers because they could restrict cross-origin paper/PDF resources.
- Safari/iOS lack WebAssembly Relaxed SIMD in the documented runtime and use its slower SIMD-compatible path. The runtime requires WebAssembly SIMD. AudioWorklet and WebGPU availability varies by browser and device.
- Browser-reported JS heap omits some model and GPU memory. Mobile memory pressure, device thermals, and concurrent tabs can affect latency and interruptions.

## Experimental research-summary mode

- Full Narration remains the default. Research Summary uses the same deterministic scientific preprocessing worker and then runs a local, section-aware map/reduce summarizer over all prepared paper text, including available figure captions and table values; references and acknowledgments are excluded.
- The default summarization checkpoint is `Xenova/flan-t5-small`, pinned to revision `311454e83bc784267fd7eef5940ee854144abbec`, using its q4 ONNX weights through Transformers.js 4.3.2. The selected model, tokenizer, and configuration files total approximately 173.3 MB (165.3 MiB), excluding Transformers.js/ONNX runtime assets. It is fetched from Hugging Face on first use and cached by the browser; it is not copied into the Vercel deployment.
- The model card identifies the checkpoint as Apache-2.0. Inference is performed in a persistent browser worker. WebGPU is attempted when exposed by the browser; initialization failure is reported and falls back to WASM/CPU. Device availability and memory headroom vary, and no minimum-device performance is claimed.
- Summary generation uses the full accessible paper through ordered map/reduce passes. It then writes the six required sections sequentially and sends each finished section to the existing streaming speech player, so narration can start while later summary sections are still being composed. Evidence reading/condensation must finish before the first summary section is produced, so first audio may still be delayed on long papers or slower devices.
- Full Narration and Research Summary have separate in-memory progress checkpoints and mode-specific persistent audio-cache keys. Prepared narration and generated summary text use separate bounded in-memory caches; the model itself is cached by the browser runtime. This adds no server inference, paid API, or change to the existing database schema.
- The compact model can omit context or produce unsupported claims despite evidence-grounded prompts. The summary is explicitly labeled AI-generated, numerical claims and limitations require source verification, and the 3–5 minute duration is an estimate rather than a guarantee. Scientific summary quality, generation latency, and model peak memory have not been experimentally measured in this project.
- To override the default compatible model, set `NEXT_PUBLIC_PAPERALOUND_SUMMARY_MODEL_ID` and `NEXT_PUBLIC_PAPERALOUND_SUMMARY_MODEL_REVISION` at build time. The selected repository must provide Transformers.js-compatible text-to-text q4 ONNX assets and an acceptable license. The summary model is not downloaded until the user selects Research Summary and presses Listen.

## Vercel deployment

1. Use Node.js 22.x, then run `npm ci`, `npm run lint`, `npm test`, and `npm run build`.
2. Deploy as a standard Next.js project. Vercel performs no inference and serves no model endpoint; no Python service, paid inference API, GPU server, or database is introduced.
3. Keep the public `/audio-ring-processor.js` asset available at the site root. Next.js bundles the `phonon-tts` worker and WASM assets from the pinned npm dependency.
4. Model/voice downloads require access to the public Hugging Face assets and are cached locally by the browser. The app does not include credentials for gated models.
5. Research Summary also fetches the pinned public q4 model from the browser on first use (approximately 165 MiB of model assets, plus the runtime). No model weights are served by Vercel. Verify that the deployment's Content Security Policy, if customized, permits the model host and worker/WASM execution.
6. To collect representative numbers, use `/benchmark` on each target browser/device, record whether assets were cached, include q8 and f32 only if the larger f32 download is acceptable, and export the JSON/CSV. Run cold-cache measurements in a separate browser profile rather than clearing a user's existing model cache.

## Source references

- [Kyutai Pocket TTS repository](https://github.com/kyutai-labs/pocket-tts) and its [in-browser implementations](https://github.com/kyutai-labs/pocket-tts#in-browser-implementations).
- [Phonon browser runtime API and streaming contract](https://github.com/gradium-ai/xn-ptts/tree/main/ptts-wasm/js).
- [Phonon 31M model card, size, and license](https://huggingface.co/gradium/phonon-31m-en).
- [Predefined voice catalog and license](https://huggingface.co/gradium/phonon-voices).
- [Transformers.js browser support](https://huggingface.co/docs/transformers.js/en/index) and [Xenova FLAN-T5-small model card](https://huggingface.co/Xenova/flan-t5-small) (Apache-2.0).
