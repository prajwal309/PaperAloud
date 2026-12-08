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

Set `PAPERALOUD_TEST_POSTGRES_BIN` to the directory containing `initdb` and `pg_ctl` before running `npm run test:production`. The test launches a disposable PostgreSQL database and an isolated copy of the build, and verifies cron authorization, atomic feed reads, and continuity during a simulated arXiv outage.

The production build uses Next.js Webpack mode for reliable worker and WASM asset bundling. Build and test results do not replace device-specific speech benchmarking or a human review of scientific pronunciation and extracted paper text.

## Deployment and privacy

PaperAloud is a Next.js, TypeScript, and React application intended for standard Vercel deployment. Speech inference runs in the user's browser; Vercel does not run inference or serve model endpoints. Speech model files are fetched directly by the browser during automatic preparation or when needed.

### Research feed deployment

1. Use the direct Prisma PostgreSQL `DATABASE_URL` to run `npm run db:migrate`. The migration adds the research schema alongside existing listening totals.
2. With that direct URL, run `npm run db:populate-research` before deploying. It seeds a rolling batch of up to 250 Atom records plus current RSS announcements. Run `npm run db:populate-research -- --pages 4` for up to 1,000 Atom records, or `npm run db:populate-research -- --ids 2612.06968v1` to backfill a specific stored version. The commands use their process environment. For an ignored local environment file, use `npm exec -- tsx --env-file=.env.local db/populate-research.ts`. Rerunning the seed is safe.
3. In Vercel Production, set `DATABASE_URL_POOLED` and a random `CRON_SECRET` of at least 16 characters. Keep `PAPERALOUD_LISTENING_SECRET` for the existing counter. Deploy with the Next.js preset, Node.js 22.x, `npm ci`, and `npm run build`. The production runtime uses the pooled URL and the build does not ingest papers.
4. Check the scheduled `/api/cron/research` route in Vercel and open Home, Discover, and `/api/listing-dates`. A manual cron smoke test should send `Authorization: Bearer <CRON_SECRET>` from a private terminal. An unauthorized request receives HTTP 401. Keep secrets out of URLs and logs.

Vercel invokes the job once per day at **03:00 UTC** with the Hobby plan’s hour-wide execution window. This is 10–10:59 p.m. EST or 11–11:59 p.m. EDT on the preceding local date, following arXiv’s usual 8 p.m. Eastern announcement. The job runs every day so a deferred holiday bulletin or a previous failed run can be picked up when arXiv resumes. An unchanged or failed job leaves the displayed update time intact. [arXiv announcement and holiday schedule](https://info.arxiv.org/help/availability.html) · [Vercel cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) · [Vercel cron security](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)

### Research feed architecture report

| | Previous request-driven feed | Persistent PostgreSQL feed |
| --- | --- | --- |
| Freshness | RSS, the recent listing, Atom, and fallback lookups used separate hourly Next.js Data Cache entries. An early request after expiry could render stale or mixed data while revalidation ran. | Each request reads one committed snapshot. The feed timestamp changes only when a batch changes stored papers. |
| Ingestion | Visiting pages could initiate arXiv revalidation and metadata lookups. | Daily cron fetches RSS and a rolling Atom window, with exact-version lookups for announcements outside that window. The manual seed can add authoritative listing dates and page through Atom history. |
| Availability | An empty or evicted cache depended on upstream traffic succeeding. | An arXiv failure leaves the stored feed available. Metadata pages make no upstream fetch. Opening full text still retrieves the selected arXiv version on demand. |
| History | Older records were limited to the current upstream windows, with on-demand lookup for direct links. | Each observed version is stored once and previous versions are retained. Stored older IDs and versions keep their direct URLs. Seed unobserved IDs explicitly. |
| Usage | Feed requests could fan out to multiple upstream sources. | Home and Discover use one PostgreSQL statement including listening totals. A scheduled batch writes in one statement, and unchanged metadata rows are not rewritten. |

Home retains a 50-paper collection. Discover sends the most recent 500 stored papers for client filtering, pagination, and sorting. Popularity remains the default and can intentionally show a highly listened-to paper ahead of a newer one. Choose Chronology to see the latest papers first. Older records remain available by their stored publication or reading URL. An Atom-only record uses the submission date where its announcement day is unknown. The shared pool is capped at two connections per server process. Daily ingestion needs at most 31 write statements in a 31-day month, plus manual backfill and normal page reads. The main usage driver is traffic, not scheduled ingestion.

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

When the database is unavailable, counters without a known value show an unavailable state and popularity falls back to available scores and recency. Audio already loaded in the browser remains available. Browsing requires the shared research database. Vercel function logs use `listening.rejected` with sanitized reasons such as `database_not_configured`, `database_migration_required`, `database_connectivity`, `database_transaction_failed`, `secret_missing_or_short`, `trusted_ip_unavailable`, `elapsed_time`, or `already_credited`. Browser synchronization issues use `listening.sync`. No address, token, database URL, password, or hashed visitor ID is emitted. Shared IPs can share credit eligibility, and browser-generated playback estimates cannot prove a human was listening.

#### Verification

Set `PAPERALOUD_TEST_POSTGRES_BIN` to the directory containing `initdb` and `pg_ctl` and run `npm test`. Tests start their own Unix-socket database and apply the versioned migration. For the real browser playback regression, run `npm run build` and then `npm run test:listening:e2e` with `PAPERALOUD_TEST_CHROME` set to a Chrome executable and the PostgreSQL test variable above. These tests do not use a provisioned or production database.
