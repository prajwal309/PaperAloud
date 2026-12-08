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

Deploy with the Next.js preset, Node.js 22.x, `npm ci`, and `npm run build`. The research feed does not require `CRON_SECRET`. Listening points use PostgreSQL when configured. The only feed settings are optional `PAPERALOUD_SITE_URL` and `PAPERALOUD_ARXIV_CONTACT`, used for the arXiv User-Agent. After deployment, open Home, Discover, and `/api/listing-dates`. Check that older papers can be opened and that announcement dates and submission dates are shown separately. Upstream 403, 429, and 5xx responses appear in function logs as `arxiv.upstream.http_error`.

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

#### Deployment and cutover

Set `DATABASE_URL_POOLED` to the Prisma integration's pooled PostgreSQL URL and `PAPERALOUD_LISTENING_SECRET` to a stable secret of at least 32 characters on Vercel. Keep the previous secret during a migration so existing 24-hour deduplication records still match. Use the direct `DATABASE_URL` with `npm run db:migrate` before enabling the new runtime. The migration command reads environment variables from its process. To load an ignored local environment file explicitly, use `node --env-file=.env.local db/migrate.mjs`. Builds do not run migrations or contact the listening database. The pooled runtime uses a lazy shared `pg` pool with at most two connections per process. [Prisma integration guidance](https://www.prisma.io/docs/guides/postgres/vercel)

If Redis contains data, pause legacy vote writes before the import. For example, with the old deployment, temporarily remove its listening secret and redeploy so the old endpoint refuses credit. Retain the secret securely for the new deployment. Apply the PostgreSQL migrations, then run `npm run db:import-listening` with the direct `DATABASE_URL` and legacy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the import process only. The script copies aggregate totals and remaining live deduplication records in batches. It reads Redis without modifying it. Reruns preserve any points already earned in PostgreSQL. Confirm totals against Redis before enabling PostgreSQL vote writes, then retain the Redis snapshot until the cutover is verified. Old in-progress playback tokens expire during the move. Avoid pointing the legacy and new writers at live traffic simultaneously. If the legacy store is unavailable, retain its credentials or an export so a later import can recover its counts.

Local development needs the pooled connection, the secret, and `PAPERALOUD_LISTENING_LOCAL=1` to use a fixed loopback identity. Production still relies on Vercel-supplied request metadata. Listening uses no cookies, accounts, persistent identifier storage on the client, or raw IP storage.

#### Retention, cost, and failure handling

Sessions idle out after 60 seconds, active playback leases after 20 seconds, signed tokens after 15 minutes, credit receipts after 90 seconds, and deduplication records after 24 hours. Starts trigger indexed cleanup in bounded batches, at most once per minute across the database, with expired rows ineligible even before physical cleanup. Run `SELECT paperaloud_listening.cleanup();` on a direct connection if cleanup is needed without playback traffic. Cleanup never deletes aggregate scores.

A qualifying regular playback uses about 3 SQL statements for Abstract or Conclusion, and up to 10 for Full Paper. The first heartbeat is sent around 3 seconds, later progress roughly every 8 seconds, and qualifying credit is sent as soon as the threshold is reached. Each request uses one SQL function call, including any transactional writes and opportunistic cleanup. A short clip can need only 2 statements. These estimates exclude feed/page reads, retries and cancellations.

| Qualifying sessions per day | Abstract/Conclusion only | Even mix of all modes | Full Paper only |
| ---: | ---: | ---: | ---: |
| 100 | 300 | ~530 | up to 1,000 |
| 1,000 | 3,000 | ~5,330 | up to 10,000 |
| 10,000 | 30,000 | ~53,330 | up to 100,000 |

Home and Discover each read their complete collection in one batched query. Prisma's published Free allowance is 200,000 operations per month. An even mix at 1,000 sessions per day uses roughly 160,000 per 30 days before reads and retries. At 10,000 sessions per day the allowance would be exceeded. [Prisma Postgres billing](https://www.prisma.io/docs/postgres/faq)

When the database is unavailable, counters without a known value show an unavailable state and popularity falls back to available scores and recency. Audio and browsing remain available. Vercel function logs use `listening.rejected` with sanitized reasons such as `database_not_configured`, `database_migration_required`, `database_connectivity`, `database_transaction_failed`, `secret_missing_or_short`, `trusted_ip_unavailable`, `elapsed_time`, or `already_credited`. Browser synchronization issues use `listening.sync`. No address, token, database URL, password, or hashed visitor ID is emitted. Shared IPs can share credit eligibility, and browser-generated playback estimates cannot prove a human was listening.

#### Verification

Set `PAPERALOUD_TEST_POSTGRES_BIN` to the directory containing `initdb` and `pg_ctl` and run `npm test`. Tests start their own Unix-socket database and apply the versioned migration. For the real browser playback regression, run `npm run build` and then `npm run test:listening:e2e` with `PAPERALOUD_TEST_CHROME` set to a Chrome executable and the PostgreSQL test variable above. These tests do not use a provisioned or production database.
