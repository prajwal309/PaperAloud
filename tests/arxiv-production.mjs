import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { disposablePostgres } from "./postgres-test.mjs";

const bin = process.env.PAPERALOUD_TEST_POSTGRES_BIN;
if (!bin) throw new Error("Set PAPERALOUD_TEST_POSTGRES_BIN for the production feed test");
const root = resolve(import.meta.dirname, "..");
const work = await mkdtemp(join(tmpdir(), "paperaloud-production-"));
const db = await disposablePostgres(bin);
const id = "2612.00001";
const secret = "paperaloud-fixture-cron-secret";
const state = join(work, "state");
let server;

try {
  await cp(join(root, ".next"), join(work, ".next"), {
    recursive: true, filter: file => !file.startsWith(join(root, ".next/cache")),
  });
  for (const name of ["node_modules", "next.config.ts", "package.json", "tsconfig.json"]) {
    await symlink(join(root, name), join(work, name));
  }
  const preload = join(work, "upstream.cjs");
  await writeFile(state, "Initial");
  await writeFile(preload, `
    const { readFileSync } = require("node:fs");
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, options) => {
      const url = new URL(typeof input === "string" ? input : input.url);
      if (!url.hostname.endsWith("arxiv.org")) return originalFetch(input, options);
      const title = readFileSync(${JSON.stringify(state)}, "utf8");
      if (title === "offline") return new Response("unavailable", { status: 503 });
      if (url.hostname === "rss.arxiv.org") return new Response(\`<rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
        <pubDate>Tue, 8 Dec 2026 00:00:00 -0500</pubDate>
        <item><title>\${title}</title><guid>oai:arXiv.org:${id}v1</guid><description>Abstract.</description><dc:creator>Author</dc:creator></item>
      </channel></rss>\`);
      return new Response(\`<feed xmlns="http://www.w3.org/2005/Atom"><entry>
        <id>https://arxiv.org/abs/${id}v1</id><title>\${title}</title><summary>Abstract.</summary>
        <published>2026-12-07T14:00:00Z</published><author><name>Author</name></author>
      </entry></feed>\`);
    };
  `);
  server = spawn(process.execPath, ["--require", preload, join(root, "node_modules/next/dist/bin/next"), "start",
    "--hostname", "127.0.0.1", "--port", "0"], {
    cwd: work, env: { ...process.env, DATABASE_URL_POOLED: db.url, CRON_SECRET: secret },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  server.stdout.on("data", (chunk) => output += chunk);
  server.stderr.on("data", (chunk) => output += chunk);
  let origin;
  for (let i = 0; i < 200 && !origin && server.exitCode === null; i++) {
    origin = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (!origin) await sleep(50);
  }
  assert.ok(origin, output);

  const cron = () => fetch(origin + "/api/cron/research", { headers: { Authorization: `Bearer ${secret}` } });
  const html = async (path) => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const time = (markup) => /Feed updated <time dateTime="([^"]+)"/.exec(markup)?.[1];

  assert.equal((await fetch(origin + "/api/cron/research")).status, 401);
  assert.equal((await cron()).status, 200, output);
  const initial = await html("/");
  assert.match(initial, /Initial/);
  assert.ok(time(initial));
  assert.equal(time(await html("/discover")), time(initial));
  assert.match(await html(`/publication/${id}v1`), /Initial/);

  await writeFile(state, "offline");
  assert.equal((await cron()).status, 503);
  assert.equal(time(await html("/")), time(initial));
  assert.match(await html("/discover"), /Initial/);
  assert.deepEqual(await (await fetch(origin + "/api/listing-dates")).json(), { [id]: "2026-12-08" });
  console.log("Production feed passed: authenticated cron, shared snapshot, versioned routes, and retention during an upstream outage.");
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exit = once(server, "exit");
    server.kill();
    await exit;
  }
  await db.close();
  await rm(work, { recursive: true, force: true });
}
