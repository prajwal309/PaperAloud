import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const root = resolve(import.meta.dirname, "..");
const work = await mkdtemp(join(tmpdir(), "paperaloud-production-"));
const cache = join(work, ".next/cache/fetch-cache");
const callsPath = join(work, "calls");
const statePath = join(work, "state");
const recent = "2612.00001";
const historical = "2611.22222";
const xml = (title) => `<rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
  <pubDate>Wed, 2 Dec 2026 00:00:00 -0500</pubDate>
  <item><title>${title}</title><guid>oai:arXiv.org:${recent}v1</guid>
  <description>Recent abstract.</description><dc:creator>Recent Author</dc:creator></item>
</channel></rss>`;

let server;
try {
  for (const name of [".next", "next.config.ts", "package.json", "tsconfig.json"]) {
    // Keep a private disk cache so expiration tests never touch the project's cache.
    await cp(join(root, name), join(work, name), {
      recursive: true, filter: (file) => !file.startsWith(join(root, ".next/cache")),
    });
  }
  await symlink(join(root, "node_modules"), join(work, "node_modules"), "junction");
  await writeFile(callsPath, "");
  await writeFile(statePath, JSON.stringify({ body: xml("Recent cache fixture"), status: 200 }));
  const preload = join(work, "upstream.cjs");
  await writeFile(preload, `
    const { readFileSync, appendFileSync } = require("node:fs");
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, options) => {
      const url = typeof input === "string" ? input : input.url;
      const host = new URL(url).host;
      const responses = {
        "arxiv.org": ${JSON.stringify(`<dl id="articles"><h3>Fri, 27 Nov 2026</h3>
          <dt><a href="/abs/${historical}">arXiv:${historical}</a></dt></dl>`)},
        "export.arxiv.org": ${JSON.stringify(`<feed xmlns="http://www.w3.org/2005/Atom"><entry>
          <id>https://arxiv.org/abs/${historical}v2</id><title>Historical cache fixture</title>
          <summary>Historical abstract.</summary><published>2026-10-25T22:00:00Z</published>
          <author><name>Historical Author</name></author></entry></feed>`)},
      };
      if (host === "rss.arxiv.org" || host in responses) {
        appendFileSync(${JSON.stringify(callsPath)}, host + "\\n");
        await new Promise(resolve => setTimeout(resolve, 100));
        if (host !== "rss.arxiv.org") return new Response(responses[host]);
        const { body, status } = JSON.parse(readFileSync(${JSON.stringify(statePath)}, "utf8"));
        return new Response(body, { status });
      }
      return originalFetch(input, options);
    };
  `);

  async function start() {
    const env = { ...process.env };
    for (const key of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "CRON_SECRET"]) delete env[key];
    server = spawn(process.execPath, [
      "--require", preload, join(root, "node_modules/next/dist/bin/next"), "start",
      "--hostname", "127.0.0.1", "--port", "0",
    ], { cwd: work, env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    server.stdout.on("data", (chunk) => { output += chunk; });
    server.stderr.on("data", (chunk) => { output += chunk; });
    for (let i = 0; i < 200; i++) {
      const url = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url && output.includes("Ready")) return url;
      if (server.exitCode !== null) break;
      await sleep(50);
    }
    throw new Error(`Production server did not start: ${output}`);
  }

  async function stop() {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const closed = once(server, "exit");
    server.kill();
    await closed;
  }

  async function get(path) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    return response.text();
  }

  function updateTime(html) {
    const timestamp = html.match(/Feed updated <time dateTime="([^"]+)">([^<]+)<\/time>/);
    assert.ok(timestamp, "feed update time is present in server-rendered HTML");
    assert.match(timestamp[1], /^\d{4}-\d{2}-\d{2}T.*Z$/);
    assert.match(timestamp[2], /^\w+ \d{1,2}, \d{4}, at \d{1,2}:\d{2} [AP]M E[DS]T$/);
    return timestamp[1];
  }

  const countRss = async () => (await readFile(callsPath, "utf8")).split("\n").filter((host) => host === "rss.arxiv.org").length;
  async function rssCacheFile() {
    for (const name of await readdir(cache)) {
      const path = join(cache, name);
      const entry = JSON.parse(await readFile(path, "utf8"));
      if (entry.data?.url?.includes("rss.arxiv.org") || entry.data?.body?.includes("Recent cache fixture")) return path;
    }
    throw new Error("RSS Data Cache entry was not written");
  }

  let origin = await start();
  const [home, discover, dates] = await Promise.all([get("/"), get("/discover"), get("/api/listing-dates")]);
  assert.match(home, /Recent cache fixture/);
  const originalUpdate = updateTime(home);
  assert.equal(updateTime(discover), originalUpdate);
  assert.match(discover, /Historical cache fixture/);
  assert.equal(JSON.parse(dates)[historical], "2026-11-27");
  assert.match(await get(`/publication/${historical}`), /Historical Author/);
  assert.equal(await countRss(), 1);
  assert.equal(updateTime(await get("/")), originalUpdate);
  assert.equal(await countRss(), 1);

  // Restart to clear memory and age the on-disk entry past one hour.
  await stop();
  const expired = new Date(Date.now() - 3_601_000);
  const file = await rssCacheFile();
  await utimes(file, expired, expired);
  await writeFile(statePath, JSON.stringify({ status: 429, body: "rate limited" }));
  origin = await start();
  assert.equal(updateTime(await get("/")), originalUpdate);
  for (let i = 0; i < 100 && await countRss() < 2; i++) await sleep(50);
  assert.equal(await countRss(), 2);
  await stop();
  assert.match(await readFile(file, "utf8"), /Recent cache fixture/);

  await writeFile(statePath, JSON.stringify({ status: 200, body: xml("Revalidated cache fixture") }));
  origin = await start();
  assert.match(await get("/"), /Recent cache fixture/);
  let fresh;
  for (let i = 0; i < 100; i++) {
    fresh = await get("/");
    if (fresh.includes("Revalidated cache fixture")) break;
    await sleep(50);
  }
  assert.match(fresh, /Revalidated cache fixture/);
  assert.ok(updateTime(fresh) > originalUpdate);
  assert.equal(await countRss(), 3);
  console.log("Production feed passed: cold concurrency, shared cache, historical routes, expiration, stale-on-error, and recovery.");
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const closed = once(server, "exit");
    server.kill();
    await closed;
  }
  await rm(work, { recursive: true, force: true });
}
