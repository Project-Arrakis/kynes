// Starts the real service (src/map/main.js) as a child process against the fake Console, once with only the
// old MENTAT_MAP_* names and once with only the KYNES_* names, and checks /healthz and /api/map/config.
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { startFakeConsole } from "../scripts/map-fake-console.js";

const MAIN = fileURLToPath(new URL("../src/map/main.js", import.meta.url));
const KEY = "dak_00000000_fake";

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on("error", reject);
  });
}

async function waitFor(url, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch { /* not up yet */ }
    if (Date.now() > end) throw new Error(`${url} did not answer in time`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function runWith(prefix) {
  const fake = await startFakeConsole({ port: 0, key: KEY });
  const dir = mkdtempSync(join(tmpdir(), "kynes-start-"));
  const keyFile = join(dir, "key");
  writeFileSync(keyFile, `${KEY}\n`);
  const port = await freePort();
  const env = { PATH: process.env.PATH, [`${prefix}CONSOLE_URL`]: fake.url, [`${prefix}API_KEY_FILE`]: keyFile, [`${prefix}PORT`]: String(port) };
  const child = spawn(process.execPath, [MAIN], { env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  try {
    const health = await waitFor(`http://127.0.0.1:${port}/healthz`);
    assert.deepEqual(await health.json(), { ok: true });
    const cfg = await (await fetch(`http://127.0.0.1:${port}/api/map/config`)).json();
    assert.ok(cfg && typeof cfg === "object");
    return { out, cfg };
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => { child.on("exit", resolve); setTimeout(resolve, 4000).unref(); });
    await fake.close();
  }
}

test("start: the service runs with only the old MENTAT_MAP_* names and warns once, naming them", async () => {
  const { out } = await runWith("MENTAT_MAP_");
  assert.match(out, /map\.deprecated_settings/);
  assert.match(out, /MENTAT_MAP_CONSOLE_URL/);
  assert.doesNotMatch(out, /dak_00000000_fake/, "the key never reaches the log");
});

test("start: the service runs with only the KYNES_* names and does not warn", async () => {
  const { out } = await runWith("KYNES_");
  assert.doesNotMatch(out, /deprecated_settings/);
  assert.match(out, /map\.listening/);
});

test("start: both spellings serve the same /api/map/config", async () => {
  const a = await runWith("MENTAT_MAP_");
  const b = await runWith("KYNES_");
  assert.deepEqual(a.cfg, b.cfg);
});
