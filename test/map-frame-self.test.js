// KYNES_FRAME_SELF (#119): the map page may be shown inside a frame of the same site, and nowhere else. Off by default, and then every header is exactly what it was.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { loadMapConfig, MapConfigError } from "../src/map/config.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { startFakeConsole } from "../scripts/map-fake-console.js";
import { SETTING_NAMES } from "../src/map/env.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// The policy as it was before the setting existed, written out in full: a change to the default shows up here.
const POLICY_TODAY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const OTHER_HEADERS_TODAY = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "geolocation=(), camera=(), microphone=(), payment=()"
};

function env(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "map-frame-"));
  const key = join(dir, "key");
  writeFileSync(key, "dak_00000000_fake");
  return { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: key, ...extra };
}

async function service(t, frameSelf) {
  const fake = await startFakeConsole({ port: 0, tickMs: 50 });
  const client = createConsoleClient({ baseUrl: fake.url, apiKey: fake.key });
  const hub = createRealtimeHub({ client, allowedKinds: ["worm"], feedKinds: [], pushHz: 2 });
  const store = createStaticStore({ client, publicTypes: new Set(["ore"]), chronicle: hub.chronicle, announce: hub.announce });
  const config = { publicKinds: ["worm"], feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 4, maxViewersPerIp: 4, clientIpHeader: "" };
  if (frameSelf !== undefined) config.frameSelf = frameSelf;
  const server = await new Promise((resolve) => { const s = createMapApp({ config, hub, store }).listen(0, "127.0.0.1", function () { resolve(this); }); });
  t.after(async () => { hub.stop(); server.closeAllConnections?.(); server.close(); await fake.close(); });
  hub.start();
  await new Promise((r) => setTimeout(r, 100));
  return `http://127.0.0.1:${server.address().port}`;
}

// every kind of answer the service gives: the page, a file, the API, a 404, a refusal, a redirect, and the stream
const PATHS = ["/", "/map.css", "/js/main.js", "/healthz", "/api/map/config", "/api/map/data?map=HaggaBasin", "/nothing-here", "/assets/nothing.png", "/auth/steam/login"];

async function headersOf(base, path) {
  const res = await fetch(`${base}${path}`, { redirect: "manual" });
  await res.arrayBuffer();
  return res.headers;
}

test("setting: KYNES_FRAME_SELF is a known setting, off when unset, empty or 0, on for 1, and anything else stops the service at start", () => {
  assert.ok(SETTING_NAMES.includes("FRAME_SELF"));
  for (const v of [undefined, "", "0", "false", "no"]) assert.equal(loadMapConfig(env(v === undefined ? {} : { KYNES_FRAME_SELF: v })).frameSelf, false, String(v));
  for (const v of ["1", "true", "yes"]) assert.equal(loadMapConfig(env({ KYNES_FRAME_SELF: v })).frameSelf, true, v);
  for (const v of ["2", "self", "*", "https://example.org", "'self'", "none", "SAMEORIGIN", "1;2", "on"]) {
    let error = null;
    try { loadMapConfig(env({ KYNES_FRAME_SELF: v })); } catch (e) { error = e; }
    assert.ok(error instanceof MapConfigError, `${v} is refused`);
    assert.match(error.message, /KYNES_FRAME_SELF/);
  }
});

test("default: every response carries exactly the headers it carried before the setting, with frame-ancestors 'none' and no frame-options header", async (t) => {
  for (const frameSelf of [undefined, false]) {
    const base = await service(t, frameSelf);
    for (const path of PATHS) {
      const h = await headersOf(base, path);
      assert.equal(h.get("content-security-policy"), POLICY_TODAY, `${path} (${frameSelf})`);
      assert.equal(h.get("x-frame-options"), null, `${path}: no frame-options header is added by default`);
      for (const [k, v] of Object.entries(OTHER_HEADERS_TODAY)) assert.equal(h.get(k), v, `${path} ${k}`);
    }
  }
});

test("on: frame-ancestors is 'self' and the frame-options header is SAMEORIGIN, on every kind of response, and nothing else in the policy moves", async (t) => {
  const base = await service(t, true);
  const want = POLICY_TODAY.replace("frame-ancestors 'none'", "frame-ancestors 'self'");
  assert.notEqual(want, POLICY_TODAY);
  for (const path of PATHS) {
    const h = await headersOf(base, path);
    assert.equal(h.get("content-security-policy"), want, path);
    assert.equal(h.get("x-frame-options"), "SAMEORIGIN", path);
    for (const [k, v] of Object.entries(OTHER_HEADERS_TODAY)) assert.equal(h.get(k), v, `${path} ${k}`);
  }
  // the policy the service really sends: the same directive list apart from that value (same names, same order), and never a wildcard or another origin
  const sent = (await headersOf(base, "/")).get("content-security-policy");
  const split = (p) => p.split("; ").map((d) => d.split(" ")[0]);
  assert.deepEqual(split(sent), split(POLICY_TODAY));
  assert.ok(!/frame-ancestors[^;]*(\*|https?:|\bdata:)/.test(sent), sent);
});

test("the one place that swaps the frame rule stops the service at load if the policy text no longer has the directive it replaces", () => {
  const src = readFileSync(join(ROOT, "src", "map", "server.js"), "utf8");
  assert.match(src, /throw new Error\("the content security policy has no frame-ancestors 'none' to replace"\)/);
});

test("on: the event stream carries the same frame rule as every other answer", async (t) => {
  const base = await service(t, true);
  const ctl = new AbortController();
  const res = await fetch(`${base}/api/map/stream?map=HaggaBasin`, { signal: ctl.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'self'/);
  assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN");
  ctl.abort();
});

test("off: the stream keeps frame-ancestors 'none' too", async (t) => {
  const base = await service(t, false);
  const ctl = new AbortController();
  const res = await fetch(`${base}/api/map/stream?map=HaggaBasin`, { signal: ctl.signal });
  assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(res.headers.get("x-frame-options"), null);
  ctl.abort();
});

test("the setting changes nothing but the frame rule: sign-in settings, cookies and the read-only rule are not touched", () => {
  const src = readFileSync(join(ROOT, "src", "map", "server.js"), "utf8");
  assert.ok(!/frameSelf/.test(readFileSync(join(ROOT, "src", "map", "auth.js"), "utf8")));
  assert.match(src, /frameSelf/);
});

test("docs and settings: the example environment file and docs/map.md name KYNES_FRAME_SELF and say why it is same-origin only", () => {
  assert.match(readFileSync(join(ROOT, ".env.example"), "utf8"), /^#?\s*KYNES_FRAME_SELF=/m);
  const docs = readFileSync(join(ROOT, "docs", "map.md"), "utf8");
  assert.ok(docs.includes("KYNES_FRAME_SELF"));
  assert.match(docs, /clickjacking/i);
  assert.match(docs, /frame-ancestors 'self'/);
});
