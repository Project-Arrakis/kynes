// The next ordinary sandstorm (#72): the feed's `storm-spawn` event says when the game last asked for a sandstorm on a map; the page shows
// the window the game's own gaps allow ("about 45 to 55 min"), as an estimate, in the Prescience card beside the Coriolis storm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createFeedSource } from "../src/map/feedSource.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS } from "../src/map/config.js";
import { STORM_SPAWN_KEYS, STORM_GAP, validateStormSpawn, stormWindow, stormWindowText } from "../src/map/web/js/stormSpawn.js";
import { prescienceRows, leftText } from "../src/map/web/js/prescience.js";

const NOW = 1_796_618_507_000; // ms; an invented clock
const sec = NOW / 1000;
const MIN = 60_000;
const spawn = (over = {}) => ({ map: "DeepDesert", at: sec - 600, ...over });
const MAPKEYS = ["HaggaBasin", "DeepDesert", "PolarCap"];

function hubWith(opts = {}) {
  let t = NOW;
  const logs = [];
  const hub = createRealtimeHub({
    client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["storm-spawn"], now: () => t, log: (...a) => logs.push(a),
    timers: { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} }, ...opts
  });
  const sent = [];
  hub.subscribe({ map: "DeepDesert", send: (event, payload) => sent.push([event, payload]) });
  const lastSnap = () => sent.filter(([e]) => e === "snap").at(-1)[1];
  return { hub, sent, logs, lastSnap, advance: (ms) => { t += ms; } };
}

// ---- the validator ----------------------------------------------------------------------------
test("storm-spawn validator: exactly the keys map and at, a known map, whole unix seconds", () => {
  assert.deepEqual([...STORM_SPAWN_KEYS].sort(), ["at", "map"]);
  assert.deepEqual(validateStormSpawn(spawn(), MAPKEYS), { map: "DeepDesert", at: sec - 600 });
  for (const extra of ["next", "eta", "in", "e", "left", "id", "x", "y", "state", "target", "note"]) assert.equal(validateStormSpawn({ ...spawn(), [extra]: 1 }, MAPKEYS), null, extra);
  for (const key of STORM_SPAWN_KEYS) { const o = spawn(); delete o[key]; assert.equal(validateStormSpawn(o, MAPKEYS), null, `without ${key}`); }
  for (const map of ["", "Nowhere", "deepdesert", null, 7, ["DeepDesert"]]) assert.equal(validateStormSpawn(spawn({ map }), MAPKEYS), null, String(map));
  for (const at of [0, -1, 1.5, "1796618507", NaN, 9e9, null]) assert.equal(validateStormSpawn(spawn({ at }), MAPKEYS), null, `at ${at}`);
  for (const junk of [null, undefined, 3, "x", [], [spawn()]]) assert.equal(validateStormSpawn(junk, MAPKEYS), null);
  const sneaky = Object.create({ eta: 1 });
  Object.assign(sneaky, spawn());
  assert.deepEqual(Object.keys(validateStormSpawn(sneaky, MAPKEYS)).sort(), ["at", "map"]);
});

// ---- the window and its words -------------------------------------------------------------------
test("storm window: the game's own gap (55 to 65 minutes, observed) counted from the last spawn; none once it is long past", () => {
  assert.deepEqual({ ...STORM_GAP }, { minMs: 3300_000, maxMs: 3900_000 });
  const at = NOW - 10 * MIN;
  assert.deepEqual(stormWindow(at, NOW), { minMs: 45 * MIN, maxMs: 55 * MIN });
  assert.deepEqual(stormWindow(at, NOW + 46 * MIN), { minMs: 0, maxMs: 9 * MIN }, "the early end has passed: the least time left is zero");
  assert.deepEqual(stormWindow(at, NOW + 56 * MIN + 30_000), { minMs: 0, maxMs: 0 }, "a little past the late end: due");
  assert.equal(stormWindow(at, NOW + 62 * MIN), null, "five minutes past the late end: no claim any more");
  assert.equal(stormWindow(null, NOW), null);
  assert.equal(stormWindow(NOW + 5 * MIN, NOW), null, "a spawn in the future is not believed");
});

test("storm window text: a range, then 'within', then 'due now'; always said to be about", () => {
  assert.equal(stormWindowText({ minMs: 45 * MIN, maxMs: 55 * MIN }), "about 45 to 55 min");
  assert.equal(stormWindowText({ minMs: 0, maxMs: 9 * MIN }), "within 9 min");
  assert.equal(stormWindowText({ minMs: 0, maxMs: 0 }), "due now");
  assert.equal(stormWindowText({ minMs: 50 * MIN, maxMs: 60 * MIN }), "about 50 min to 1 h 0 min");
});

// ---- the Prescience row -------------------------------------------------------------------------------
const base = { nextCycleAt: null, items: [], now: NOW };
test("rows: a Sandstorm row beside the Coriolis storm, sorted soonest first, only while the feed is live and the claim holds", () => {
  const rows = prescienceRows({ ...base, nextCycleAt: new Date(NOW + 90 * MIN).toISOString(), stormSpawnAt: NOW - 10 * MIN, feedLive: true });
  assert.deepEqual(rows.map((r) => r.kind), ["storm", "coriolis"]);
  const storm = rows[0];
  assert.equal(storm.name, "Sandstorm");
  assert.equal(storm.text, "about 45 to 55 min");
  assert.equal(storm.left, 45 * MIN);
  assert.equal(storm.x, undefined, "no place, no click");
  assert.match(storm.title, /estimate/i);
  assert.deepEqual(prescienceRows({ ...base, stormSpawnAt: NOW - 10 * MIN, feedLive: false }), [], "a feed that is down: no row");
  assert.deepEqual(prescienceRows({ ...base, stormSpawnAt: null, feedLive: true }), []);
  assert.deepEqual(prescienceRows({ ...base, stormSpawnAt: NOW - 120 * MIN, feedLive: true }), [], "long past: no row");
  assert.deepEqual(prescienceRows({ ...base, feedLive: true }), [], "no spawn known: no row, as before");
  assert.equal(prescienceRows({ ...base, stormSpawnAt: NOW - 50 * MIN, feedLive: true })[0].text, "within 15 min");
  assert.equal(leftText(storm.left), "45 min", "the plain left text stays for the sort and the old rows");
});

// ---- the hub ----------------------------------------------------------------------------------------
test("config: storm-spawn is a feed kind", () => {
  assert.ok(FEED_KINDS.includes("storm-spawn"));
});

test("hub: a storm-spawn event is kept (newest only) and sent in the snapshot of its map, in milliseconds", () => {
  const { hub, lastSnap, sent } = hubWith();
  hub.ingestStormSpawn(spawn());
  hub.tick();
  assert.equal(lastSnap().stormSpawn, (sec - 600) * 1000);
  hub.ingestStormSpawn(spawn({ at: sec - 3000 }));
  hub.tick();
  assert.equal(lastSnap().stormSpawn, (sec - 600) * 1000, "an older spawn does not replace a newer one");
  hub.ingestStormSpawn(spawn({ at: sec - 100 }));
  hub.tick();
  assert.equal(lastSnap().stormSpawn, (sec - 100) * 1000);
  const hagga = [];
  hub.subscribe({ map: "HaggaBasin", send: (e, p) => hagga.push([e, p]) });
  assert.equal(hagga.find(([e]) => e === "snap")[1].stormSpawn, null, "the Hagga Basin has no spawn: null, not the Deep Desert's");
  assert.ok(sent.length > 0);
});

test("hub: a storm-spawn event with an extra key, a future time, or while the kind is off changes nothing", () => {
  const { hub, lastSnap, logs } = hubWith();
  hub.ingestStormSpawn({ ...spawn(), eta: 5 });
  hub.ingestStormSpawn(spawn({ at: sec + 3600 }));
  hub.ingestStormSpawn(spawn({ map: "Nowhere" }));
  hub.tick();
  assert.equal(lastSnap().stormSpawn, null);
  assert.ok(logs.some(([e]) => e === "map.feed.rejected"));
  const off = hubWith({ feedKinds: ["worm"] });
  off.hub.ingestStormSpawn(spawn());
  off.hub.tick();
  assert.equal(off.lastSnap().stormSpawn, null, "the kind is not on: nothing is kept");
});

test("feed source: a storm-spawn frame reaches the hub; an event kind it does not know is ignored", async () => {
  const { hub, lastSnap } = hubWith();
  const frames = [`event: storm-spawn\ndata: ${JSON.stringify(spawn())}\n\n`, `event: from-the-future\ndata: {"a":1}\n\n`, ": ping\n\n"];
  const client = { openStream: async (_p, { signal }) => ({ body: (async function* body() {
    for (const f of frames) yield Buffer.from(f);
    await new Promise((resolve) => { if (signal?.aborted) resolve(); else signal?.addEventListener("abort", resolve); });
  })() }) };
  const source = createFeedSource({ client, hub, now: () => NOW, timers: { setInterval: () => 0, clearInterval() {}, setTimeout() {} } });
  source.start();
  for (let i = 0; i < 50 && hub.status().feed.connected !== true; i += 1) await new Promise((r) => setImmediate(r));
  for (let i = 0; i < 50; i += 1) await new Promise((r) => setImmediate(r));
  hub.tick();
  assert.equal(lastSnap().stormSpawn, (sec - 600) * 1000);
  source.stop();
});

// ---- the page --------------------------------------------------------------------------------------
test("page: the store keeps the spawn of the snapshot and the card passes it with the feed's state; the row prints its own text", () => {
  const read = (p) => readFileSync(new URL(`../src/map/web/js/${p}`, import.meta.url), "utf8");
  assert.match(read("store.js"), /s\.stormSpawn = Number\.isFinite\(p\.stormSpawn\) \? p\.stormSpawn : null;/);
  assert.match(read("panels.js"), /stormSpawnAt: s\.stormSpawn, feedLive: s\.feedLive/);
  assert.match(read("panels.js"), /row\.text \?\? leftText\(row\.left\)/);
});
