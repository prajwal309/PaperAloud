import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Pool } from "pg";
import { disposablePostgres } from "./postgres-test.mjs";
import { MODEL_DTYPE, MODEL_ID, MODEL_REVISION, NORMALIZATION_VERSION, SPEECH_PIPELINE_VERSION, VOICES } from "../src/lib/speech/types.ts";

const chrome = process.env.PAPERALOUD_TEST_CHROME;
const postgresBin = process.env.PAPERALOUD_TEST_POSTGRES_BIN;
if (!chrome || !postgresBin) throw new Error("Set PAPERALOUD_TEST_CHROME and PAPERALOUD_TEST_POSTGRES_BIN");
const root = resolve(import.meta.dirname, "..");
const dir = await mkdtemp(join(tmpdir(), "paperaloud-play-"));
const failFile = join(dir, "database-unavailable");
const trace = join(dir, "trace.jsonl");
const processes = [];
const connections = [];
const paper = "2612.99998";
const other = "2611.99999";
const abstract = "The observations support a clear signal.";
let database;
let admin;
const total = async () => (await admin.query("SELECT points FROM paperaloud_listening.scores WHERE paper=$1", [paper])).rows[0]?.points ?? "";
const fixture = `<rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><pubDate>Wed, 2 Dec 2026 00:00:00 -0500</pubDate>
  <item><title>Newest observations</title><guid>oai:arXiv.org:${paper}v1</guid><description>${abstract}</description><dc:creator>A. Author</dc:creator></item>
  <item><title>Earlier observations</title><guid>oai:arXiv.org:${other}v1</guid><description>Earlier abstract.</description><dc:creator>B. Author</dc:creator></item>
</channel></rss>`;

function launch(command, args, options) {
  const child = spawn(command, args, options);
  child.on("error", (error) => console.error(error.message));
  processes.push(child);
  return child;
}

async function waitFor(label, check, timeout = 20_000) {
  const until = Date.now() + timeout;
  let lastError;
  while (Date.now() < until) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) { lastError = error; }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`, { cause: lastError });
}

async function browserTab(port, url, setup = "") {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  connections.push(ws);
  await Promise.race([
    once(ws, "open"),
    sleep(5000, undefined, { ref: false }).then(() => { throw new Error("Chrome websocket did not open"); }),
  ]);
  let id = 0;
  const calls = new Map();
  ws.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const finish = calls.get(message.id);
    if (finish) {
      calls.delete(message.id);
      finish(message);
    }
  });
  async function send(method, params = {}) {
    const request = ++id;
    const reply = new Promise((resolve) => calls.set(request, resolve));
    ws.send(JSON.stringify({ id: request, method, params }));
    const message = await reply;
    if (message.error) throw new Error(message.error.message);
    return message.result;
  }
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Network.setExtraHTTPHeaders", { headers: { "x-vercel-forwarded-for": "192.0.2.1", "Save-Data": "on" } });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    Object.defineProperty(navigator, "connection", { value: { saveData: true } });
    window.testErrors = [];
    window.addEventListener("error", event => window.testErrors.push(event.message ?? event.target?.src), true);
    window.addEventListener("unhandledrejection", event => window.testErrors.push(String(event.reason)));
    ${setup}
  ` });
  await send("Page.navigate", { url });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
    return result.value;
  };
  evaluate.front = () => send("Page.bringToFront");
  evaluate.click = async (expression) => {
    await send("Page.bringToFront");
    const point = await evaluate(`(() => {
      const element = ${expression};
      if (!element) return null;
      element.scrollIntoView({ block: "center" });
      const rect = element.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    if (!point) return;
    await send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  };
  return evaluate;
}

try {
  database = await disposablePostgres(postgresBin);
  admin = new Pool({ connectionString: database.url });
  await admin.query("INSERT INTO paperaloud_listening.scores (paper, points) VALUES ($1, 1)", [other]);
  await writeFile(trace, "");
  const preload = join(dir, "fixture.cjs");
  await writeFile(preload, `
    const { appendFileSync, existsSync } = require("node:fs");
    const { Pool } = require(${JSON.stringify(join(root, "node_modules/pg"))});
    const sleep = require("node:timers/promises").setTimeout;
    const original = globalThis.fetch;
    const query = Pool.prototype.query;
    let droppedStart = false;
    let droppedCredit = false;
    globalThis.fetch = async (input, options) => {
      const url = new URL(typeof input === "string" ? input : input.url);
      if (url.host === "rss.arxiv.org") return new Response(${JSON.stringify(fixture)});
      if (url.host === "arxiv.org") return new Response('<dl id="articles"><h3>Wed, 2 Dec 2026</h3><dt><a href="/abs/${paper}">paper</a></dt></dl>');
      if (url.host === "export.arxiv.org") return new Response('<feed xmlns="http://www.w3.org/2005/Atom"></feed>');
      return original(input, options);
    };
    Pool.prototype.query = async function(sql, args) {
      if (typeof sql === "string" && sql.includes("paperaloud_listening") && existsSync(${JSON.stringify(failFile)})) {
        throw Object.assign(new Error("simulated database outage"), { code: "08006" });
      }
      const result = await query.apply(this, arguments);
      if (typeof sql === "string" && sql.includes("paperaloud_listening.transact")) {
        const action = args[0];
        const status = result.rows[0].outcome;
        appendFileSync(${JSON.stringify(trace)}, JSON.stringify({ action, status }) + "\\n");
        if (action === "start" && status === "started") {
          if (!droppedStart) { droppedStart = true; throw new Error("simulated connection loss after start"); }
          await sleep(1600);
        }
        if (action === "heartbeat" && status === "counted" && !droppedCredit) {
          droppedCredit = true;
          throw new Error("simulated connection loss after credit");
        }
      }
      return result;
    };
  `);
  await cp(join(root, ".next"), join(dir, ".next"), {
    recursive: true, filter: (file) => !file.startsWith(join(root, ".next/cache")),
  });
  for (const name of ["node_modules", "next.config.ts", "package.json", "tsconfig.json", "public"]) {
    await symlink(join(root, name), join(dir, name));
  }
  const server = launch(process.execPath, ["--require", preload, join(root, "node_modules/next/dist/bin/next"),
    "start", "--hostname", "127.0.0.1", "--port", "0"], {
    cwd: dir,
    env: { ...process.env, VERCEL: "1", DATABASE_URL_POOLED: database.url,
      PAPERALOUD_LISTENING_SECRET: "listening-playback-disposable-test-secret" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverOutput = "";
  server.stdout.on("data", (data) => serverOutput += data);
  server.stderr.on("data", (data) => serverOutput += data);
  const origin = await waitFor("Next.js", () => serverOutput.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);

  const profile = join(dir, "chrome");
  launch(chrome, ["--headless", "--disable-gpu", "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding", "--no-first-run", "--autoplay-policy=no-user-gesture-required",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  const port = await waitFor("Chrome", async () => (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]);
  const source = `
    const digest = SubtleCrypto.prototype.digest;
    SubtleCrypto.prototype.digest = function(algorithm, input) {
      const text = new TextDecoder().decode(input);
      if (text.includes("gradium/phonon")) window.testAudioCacheInput = text;
      return digest.call(this, algorithm, input);
    };
    const createGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function() {
      const gain = createGain.call(this);
      const analyser = this.createAnalyser();
      gain.connect(analyser);
      window.testAudioPeak = () => {
        const pcm = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(pcm);
        return Math.max(...pcm.map(Math.abs));
      };
      return gain;
    };
  `;
  const home = await browserTab(port, origin, source);
  const discover = await browserTab(port, origin + "/discover");
  const publication = await browserTab(port, origin + "/publication/" + paper);
  const firstTitle = 'document.querySelector(".paper-row h3")?.textContent';
  for (const tab of [home, discover]) {
    await waitFor("initial popularity order", async () => await tab(firstTitle) === "Earlier observations");
  }
  await waitFor("zero publication total", () => publication('document.body.innerText.includes("0 listening points")'));
  for (const [name, tab] of [["Discover", discover], ["publication", publication], ["Home", home]]) {
    await tab.front();
    await waitFor(`${name} hydration`, () => tab(`[...document.querySelectorAll('span[aria-live="polite"]')]
      .some(span => Object.keys(span).some(key => key.startsWith("__reactProps")))`));
  }

  // Insert deterministic audible PCM through the same IndexedDB read path as
  // an already-generated narration. The player and AudioWorklet are unmocked.
  const key = createHash("sha256").update(JSON.stringify([
    paper, "v1:abstract", "abstract", `${paper}-abstract-1`, `Abstract. ${abstract}`,
    NORMALIZATION_VERSION, MODEL_ID, MODEL_REVISION, MODEL_DTYPE, SPEECH_PIPELINE_VERSION, VOICES.female, 1,
  ])).digest("hex");
  await home(`new Promise((resolve, reject) => {
    const request = indexedDB.open("auditoria-audio", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("segments", { keyPath: "key" });
    request.onsuccess = () => {
      const tx = request.result.transaction("segments", "readwrite");
      const samples = Float32Array.from({ length: 24000 * 16 }, (_, i) => 0.2 * Math.sin(i * 2 * Math.PI * 330 / 24000));
      tx.objectStore("segments").put({ key: ${JSON.stringify(key)}, samples, sampleRate: 24000, bytes: samples.byteLength, lastUsed: Date.now() });
      tx.oncomplete = () => { request.result.close(); resolve(true); };
      tx.onerror = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  })`);
  const listen = `[...document.querySelector('a[href="/publication/${paper}"]').closest('article')
    .querySelectorAll('[aria-label="Listening mode"] button')].find(button => button.textContent.startsWith("Listen to Abstract"))`;
  try {
    await waitFor("Abstract playback starts rendering audible samples", async () => {
      if (await home("window.testAudioPeak?.() > 0.01")) return true;
      if (!(await home('Boolean(document.querySelector(".audio-player-dock"))'))) await home.click(listen);
      return false;
    }, 7000);
  } catch (error) {
    const state = await home(`({ cacheInput: window.testAudioCacheInput, peak: window.testAudioPeak?.(),
      errors: window.testErrors, scripts: [...document.scripts].map(script => script.src).filter(Boolean), state: document.readyState, hydrated: Object.keys(${listen} ?? {}).some(key => key.startsWith("__reactProps")), card: ${listen}?.textContent, player: document.querySelector(".audio-player-dock")?.innerText })`);
    throw new Error(`Playback fixture state: ${JSON.stringify(state)}`, { cause: error });
  }
  const progress = `Number(document.querySelector('[aria-label="Seek through paper"]')?.value)`;
  await waitFor("audible playback advances the player", async () => await home(progress) >= 4);
  assert.equal(await total(), "");
  const beforePause = await home(progress);
  await home('document.querySelector("button.audio-play[aria-label=Pause]").click()');
  await waitFor("paused output is silent", () => home("window.testAudioPeak() < 0.001"));
  await sleep(1200);
  assert.equal(await total(), "");
  await home(`(() => {
    const speed = document.querySelector('[aria-label="Playback speed"]');
    speed.value = "1.25";
    speed.dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector("button.audio-play[aria-label=Play]").click();
  })()`);
  await waitFor("resumed output contains PCM", () => home("window.testAudioPeak() > 0.01"));
  assert((await home(progress)) >= beforePause - 0.2, "resuming the final chapter preserves its position");
  await waitFor("one committed point", async () => await total() === "1");
  for (const [name, tab] of [["Home", home], ["Discover", discover]]) {
    await waitFor(`updated ${name} count and rank`, async () => await tab(firstTitle) === "Newest observations");
  }
  await waitFor("updated publication count", () => publication('document.body.innerText.includes("1 listening points")'));

  const readTrace = async () => (await readFile(trace, "utf8")).trim().split("\n").map(JSON.parse);
  await waitFor("original playback ends", () => home('Boolean(document.querySelector("button.audio-play[aria-label=Play]"))'));
  const replay = await browserTab(port, origin, source);
  await waitFor("replay listing is ready", async () => await replay(firstTitle) === "Newest observations");
  await waitFor("a duplicate play still renders audio", async () => {
    if (await replay("window.testAudioPeak?.() > 0.01")) return true;
    if (!(await replay('Boolean(document.querySelector(".audio-player-dock"))'))) await replay.click(listen);
    return false;
  });
  await waitFor("the duplicate start is rejected", async () => (await readTrace()).some(({ status }) => status === "duplicate"));
  const operations = await readTrace();
  assert.equal(operations.filter(({ action, status }) => action === "start" && status === "started").length, 2);
  assert.equal(operations.filter(({ action, status }) => action === "heartbeat" && status === "counted").length, 2);
  assert.equal(await total(), "1");
  await writeFile(failFile, "");
  const outage = await browserTab(port, origin, source);
  const unknownCount = `document.querySelector('a[href="/publication/${other}"]')?.closest("article").querySelector(".paper-listening-count")`;
  await waitFor("unavailable totals on a fresh feed", () => outage(`${unknownCount}?.textContent.includes("Listening count unavailable")`));
  assert.equal(await outage(`${unknownCount}.querySelector("span").textContent`), "—");
  await waitFor("audio during database outage", async () => {
    if (await outage("window.testAudioPeak?.() > 0.01")) return true;
    if (!(await outage('Boolean(document.querySelector(".audio-player-dock"))'))) await outage.click(listen);
    return false;
  });
  await waitFor("continued playback while the API fails", async () => await outage(progress) >= 4);
  assert.equal(await total(), "1");
  console.log("Chrome playback passed: real rendered audio, idempotent retry, persistent score and ranking, cross-tab updates, and audio during a PostgreSQL outage.");
} finally {
  connections.forEach((ws) => ws.close());
  await Promise.all(processes.map(async (child) => {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
    const exit = once(child, "exit");
    child.kill();
    await exit;
  }));
  await admin?.end();
  await database?.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
