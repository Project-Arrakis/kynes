// KYNES_FEED_SPLIT (the issue "Opt in to the feed's partition tags"), part 1: with the setting on, Kynes opens the feed's stream with ?split=partition so the feed tags its objects with
// the instance (`pt`); with it unset (the default) the request is exactly what it was. A feed that was not switched on answers the split request with an untagged stream, which works as before.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createFeedSource } from "../src/map/feedSource.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS, loadMapConfig, MapConfigError } from "../src/map/config.js";
import { SETTING_NAMES } from "../src/map/env.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const NOW = 1_796_618_507_000;
const idle = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
const frame = (event, data) => Buffer.from(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
const ship = (extra = {}) => ({ i: "s1", k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: 3000, y: 4000, z: 0, st: "landed", ...extra });

function files() {
  const dir = mkdtempSync(join(tmpdir(), "map-split-"));
  const key = join(dir, "key"); writeFileSync(key, "dak_00000000_fake");
  const token = join(dir, "token"); writeFileSync(token, "feed-token-0123456789abcdef");
  return { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: key, KYNES_FEED_URL: "http://127.0.0.1:8099", KYNES_FEED_TOKEN_FILE: token };
}

test("setting: KYNES_FEED_SPLIT is known and off by default; 1 turns it on; a typo stops the service", () => {
  assert.ok(SETTING_NAMES.includes("FEED_SPLIT"));
  for (const v of [undefined, "", "0", "false", "no"]) assert.equal(loadMapConfig({ ...files(), ...(v === undefined ? {} : { KYNES_FEED_SPLIT: v }) }).feed.split, false, String(v));
  for (const v of ["1", "true", "yes"]) assert.equal(loadMapConfig({ ...files(), KYNES_FEED_SPLIT: v }).feed.split, true, v);
  assert.throws(() => loadMapConfig({ ...files(), KYNES_FEED_SPLIT: "partition" }), MapConfigError);
  assert.equal(loadMapConfig({ KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: files().KYNES_API_KEY_FILE, KYNES_FEED_SPLIT: "1" }).feed, null, "no feed, nothing to split");
});

test("the client puts a query on a stream request only when it is given one", async () => {
  const seen = [];
  const fetchImpl = async (url) => { seen.push(String(url)); return { ok: true, body: (async function* b() {})() }; };
  const client = createConsoleClient({ baseUrl: "http://127.0.0.1:8099", apiKey: "feed-token-0123456789abcdef", fetchImpl });
  await client.openStream("/feed/v1/stream", {});
  await client.openStream("/feed/v1/stream", { query: { split: "partition" } });
  await client.openStream("/feed/v1/stream", { query: { split: "" } });
  assert.deepEqual(seen, ["http://127.0.0.1:8099/feed/v1/stream", "http://127.0.0.1:8099/feed/v1/stream?split=partition", "http://127.0.0.1:8099/feed/v1/stream"]);
});

async function runSource({ split, frames }) {
  const opened = [];
  const ingested = [];
  const hub = { setFeedConnected() {}, ingestFeed: (b) => ingested.push(b), ingestBreach() {}, ingestStormSpawn() {}, ingestRoam() {} };
  const client = { openStream: async (path, opts) => { opened.push({ path, query: opts.query }); return { body: (async function* body() { for (const f of frames) yield f; await new Promise(() => {}); })() }; } };
  const source = createFeedSource({ client, hub, split, now: () => NOW, timers: idle });
  source.start();
  for (let i = 0; i < 50 && ingested.length < frames.length; i += 1) await new Promise((r) => setImmediate(r));
  source.stop();
  return { opened, ingested };
}

test("unset (the default): the stream is opened exactly as before, with no query", async () => {
  for (const split of [undefined, false]) {
    const { opened } = await runSource({ split, frames: [frame("snap", { objects: [] })] });
    assert.deepEqual(opened, [{ path: "/feed/v1/stream", query: undefined }], String(split));
  }
});

test("set: the stream is opened with split=partition, and snapshots with tagged objects reach the hub as sent", async () => {
  const body = { objects: [ship({ pt: 1 }), ship({ i: "s2", pt: 37 })] };
  const { opened, ingested } = await runSource({ split: true, frames: [frame("snap", body)] });
  assert.deepEqual(opened, [{ path: "/feed/v1/stream", query: { split: "partition" } }]);
  assert.deepEqual(ingested, [body]);
});

test("set, but the feed was not switched on: its stream is untagged, and the map works as today (objects on the default sietch, no error, connected)", async () => {
  const logs = [];
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: [...FEED_KINDS], now: () => NOW, log: (...a) => logs.push(a), timers: idle });
  const client = { openStream: async () => ({ body: (async function* body() { yield frame("snap", { objects: [ship(), ship({ i: "s2", x: 3100 })] }); await new Promise(() => {}); })() }) };
  const source = createFeedSource({ client, hub, split: true, now: () => NOW, timers: idle });
  source.start();
  for (let i = 0; i < 50 && hub.status().objects < 2; i += 1) await new Promise((r) => setImmediate(r));
  source.stop();
  assert.equal(hub.status().objects, 2, "both untagged objects are kept");
  assert.equal(hub.status().feed.connected, true);
  assert.deepEqual(logs.filter(([n]) => /pt_malformed|object_unreadable|snapshot_refused/.test(n)), [], "nothing is logged as wrong");
});

test("main.js passes the setting to the source; docs, example file and changelog say what it does", () => {
  assert.match(text("src/map/main.js"), /createFeedSource\(\{[^}]*split: config\.feed\.split/);
  assert.match(text("docs/map.md"), /`KYNES_FEED_SPLIT`/);
  assert.match(text(".env.example"), /^# KYNES_FEED_SPLIT=/m);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /KYNES_FEED_SPLIT/);
});
