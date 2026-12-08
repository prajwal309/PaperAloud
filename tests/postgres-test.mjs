import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const exec = promisify(execFile);

export async function disposablePostgres(bin) {
  const dir = await mkdtemp("/tmp/paperaloud-pg-");
  const data = join(dir, "data");
  const log = join(dir, "postgres.log");
  const port = 55432;
  async function close() {
    await exec(join(bin, "pg_ctl"), ["-D", data, "-m", "immediate", "stop"]).catch(() => undefined);
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
  try {
    await exec(join(bin, "initdb"), ["-D", data, "--username=paperaloud_test", "--auth=trust", "--no-locale"]);
    await exec(join(bin, "pg_ctl"), ["-D", data, "-l", log, "-w", "-o", `-h '' -k ${dir} -p ${port}`, "start"]);
    const url = `postgresql://paperaloud_test@localhost:${port}/postgres?host=${encodeURIComponent(dir)}`;
    await exec(process.execPath, [fileURLToPath(new URL("../db/migrate.mjs", import.meta.url))], {
      env: { ...process.env, DATABASE_URL: url },
    });
    return { url, close };
  } catch (error) {
    await close();
    throw error;
  }
}
