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
  - **Conclusion** narrates the last substantive top-level section and its subsections using the authors’ original wording. It skips back matter. When no substantive section can be identified, it reports “Conclusion unavailable.”
- **Listen and navigate:** Select a male or female voice, adjust playback speed and volume, pause/resume, seek, and navigate by section. Speech is generated incrementally and played through an AudioWorklet.
- **Paper introduction:** Full Paper starts with the first author and, when identifiable, the institution from that author's first affiliation. Multiple-author papers also mention colleagues. Abstract and Conclusion start directly with their content.
- **Chapters:** Navigation groups subsections under their top-level section. Subsection headings and content remain in the narration, and chapter estimates include their full content.
- **Reuse local files:** Documents and generated audio are cached in browser storage.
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
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The research feed requires no environment variables, database, or scheduled job. In development, Next.js tooling can bypass its cache on hard refresh. Use the production server to verify caching.

## Verify changes

```bash
npm ci
npm run lint
npm test
npx tsc --noEmit
npm run build
npm run test:production
npm run start
```

The production integration test starts an isolated copy of the build with fixture upstream responses. It checks shared caching, expiration, stale responses, and recovery without credentials.

The production build uses Next.js Webpack mode for reliable worker and WASM asset bundling. Build and test results do not replace device-specific speech benchmarking or a human review of scientific pronunciation and extracted paper text.

## Deployment and privacy

PaperAloud is a Next.js, TypeScript, and React application intended for standard Vercel deployment. Speech inference runs in the user's browser; Vercel does not run inference or serve model endpoints. Speech model files are fetched directly by the browser during automatic preparation or when needed.

Recent announcements come from the official Earth and Planetary Astrophysics RSS feed. Discover also includes up to 250 recent submissions from the official arXiv Atom API, with public announcement dates from RSS and the arXiv recent listing when available. These sources cover different time windows. Older entries without an authoritative announcement date display their submission date, and older direct PaperAloud links use a cached lookup by arXiv ID.

Next.js Data Cache shares validated responses across Home, Discover, listing dates, and publication and reading pages. The 3,600-second interval is request-driven. After it elapses, the next request can serve the previous valid response while Next.js revalidates in the background. If a source fails, another source can still populate the feed, and failed responses never replace valid cached data. A cold deployment or region with no cache and no reachable arXiv source displays the existing feed-unavailable state. The Data Cache is evictable. Each server instance coalesces identical requests and spaces arXiv requests by at least three seconds. Independently cold Vercel instances can still overlap cache fills.

Deploy with the Next.js preset, Node.js 22.x, `npm ci`, and `npm run build`. The research feed no longer uses `CRON_SECRET` or Redis. Listening points use the existing Redis connection when configured. The only feed settings are optional `PAPERALOUD_SITE_URL` and `PAPERALOUD_ARXIV_CONTACT`, used for the arXiv User-Agent. After deployment, open Home, Discover, and `/api/listing-dates`. Check that older papers can be opened and that announcement dates and submission dates are shown separately. Upstream 403, 429, and 5xx responses appear in function logs as `arxiv.upstream.http_error`.

Paper extraction, conclusion selection, scientific text normalization, and speech generation are client-side. Cached documents, playback state, and audio remain in browser storage. Conclusion narration uses original source wording and does not download a summarization model or call an AI text-generation service. No paid inference API, Python inference server, GPU server, or additional database is required.

Some scanned PDFs may not contain extractable text. PDF extraction may also lose multi-column reading order or table structure; review extraction warnings and compare important content with the original paper.

## Main routes

- `/discover` — paper discovery
- `/reading/[id]` — paper reading and narration workspace
- `/reading/upload/[id]` — uploaded PDF workspace
- `/benchmark` — TTS performance benchmark
- `/developer` — developer information
- `/support` — voluntary project support

## Further reading

- [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) and [Phonon browser runtime](https://github.com/gradium-ai/xn-ptts/tree/main/ptts-wasm/js).

### Listening points

PaperAloud awards 1 point for Abstract, 1 for Conclusion, and 3 for Full Paper. The server requires 10 seconds of active playback for Abstract and Conclusion or 60 for Full Paper. For shorter generated audio, 80% of the source duration is required. Only public arXiv papers count. Paper versions share a total and share the rolling 24-hour limit per network address and category.

Set these environment variables on Vercel to enable counting:

- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for the existing Upstash Redis database formerly used by the research feed. Use a single, writable Redis primary that supports Lua `EVAL`, with persistence enabled and eviction disabled. Keep that database when deploying or rolling back the app. No schema migration or cleanup job is needed.
- `PAPERALOUD_LISTENING_SECRET`, a stable, private random value of at least 32 characters. Generate one with `openssl rand -hex 32`. Rotating it clears the effective deduplication history and invalidates outstanding tokens. Permanent totals survive a secret rotation.

The browser meters rendered audio separately from playback controls. Counting uses no cookies, LocalStorage, registration, or fingerprinting. Existing player preferences are stored separately. Vercel supplies the request IP, which the application canonicalizes and HMACs in memory. Keep Vercel as the direct ingress. A reverse proxy can cause everyone behind it to share one address. For local development only, setting `PAPERALOUD_LISTENING_LOCAL=1` uses a fixed loopback identity and still requires Redis and the secret.

Redis keeps vote deduplication records for 24 hours, recent vote history for one hour, rate counters for 10 or 60 seconds, and redeemed challenge markers for two minutes. Active-playback leases expire after 20 seconds, paused or idle sessions after 60 seconds, and signed tokens after 15 minutes. Credit receipts expire after 90 seconds and allow the same final heartbeat to be retried without adding points again. Aggregate count keys have no TTL and contain no visitor identifier. The database and hosting provider may apply their own backup and log retention. An unavailable store, rate limit, or skipped CAPTCHA affects credit only. Audio playback proceeds independently.

A shared office, household, or VPN exit can share the same allowance. Incognito, refreshes, and tabs on the same address also share it. An address change during playback invalidates its outstanding token. A different VPN exit or rotating IPv6 address can obtain a separate allowance. The server checks signatures, sequence, plausible playback progress and elapsed time. The browser still supplies rendered progress and generated duration, so a scripted client can imitate correctly timed heartbeats or misstate the short-content duration. The first-party visual CAPTCHA is shown only after suspicious activity. It raises the cost of simple scripted voting, and OCR or a determined distributed bot can still bypass it. These points are an abuse-limited engagement estimate.

To run the integration tests against disposable Redis, point `PAPERALOUD_TEST_REDIS_BIN` to a directory containing `redis-server` and `redis-cli`, then run `npm test`. The suite covers shared or changed addresses, repeated starts, simultaneous tabs, versions, expired and fabricated tokens, concurrent votes, rate limits and CAPTCHA replay. For a live Vercel smoke test, play one category from two tabs and an incognito window on the same network, refresh and repeat, then try another category. Check a VPN address change during playback. Test a short clip, and verify that audio continues when the count endpoint is unavailable or a CAPTCHA is skipped.

For playback troubleshooting, check Vercel function logs for `listening.rejected`. The log reports a reason such as `secret_missing_or_short`, `redis_not_configured`, `trusted_ip_unavailable`, `redis_request_failed`, `elapsed_time`, or `already_credited`. It omits addresses, anonymous identifiers, tokens, and Redis credentials. Redis TLS URL and token settings are also required for listing scores. A failed listing read leaves the feed usable, so visible zeroes alone do not confirm a healthy Redis connection.

For the browser playback regression, run `npm run build` and then `npm run test:listening:e2e` with `PAPERALOUD_TEST_CHROME` set to a Chrome or Chromium executable and `PAPERALOUD_TEST_REDIS_BIN` set as above. The test uses a disposable Redis instance and cached PCM, measures rendered audio in Chrome, and checks server credit and live score updates through the production application.
