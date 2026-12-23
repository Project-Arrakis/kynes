// Roaming worms (#166): the feed's `roam` event puts a worm on the map at its exact reported point, moving or standing still, and nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createFeedSource } from "../src/map/feedSource.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS } from "../src/map/config.js";
import { ROAM_KEYS, ROAM_MAX_AGE_MS, validateRoam, roamWords } from "../src/map/web/js/roam.js";

const NOW = 1_796_618_507_000; // ms; an invented clock
const sec = NOW / 1000;
const MAPKEYS = ["HaggaBasin", "DeepDesert", "PolarCap"];
const roam = (over = {}) => ({ id: "42", map: "DeepDesert", x: -310000, y: 215000, at: sec - 1, moving: true, ...over });

function hubWith(opts = {}) {
  let t = NOW;
  const logs = [];
  const hub = createRealtimeHub({
    client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["roam"], now: () => t, log: (...a) => logs.push(a),
    timers: { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} }, ...opts
  });
  const sent = [];
  hub.subscribe({ map: "DeepDesert", send: (event, payload) => sent.push([event, payload]) });
  const lastSnap = () => sent.filter(([e]) => e === "snap").at(-1)[1];
  const worms = () => lastSnap().objects.filter((o) => o.k === "worm");
  return { hub, sent, logs, lastSnap, worms, advance: (ms) => { t += ms; } };
}
const consoleWorm = (map = "DeepDesert_1") => ({ event: "snap", data: JSON.stringify({ sources: [{ map, partition: 0, ready: true, n: 1 }], objects: [{ s: 0, i: 900, k: "worm", c: "SandwormArrakis", x: 5, y: 6, z: 0 }] }) });

// ---- the validator ------------------------------------------------------------------------------
test("roam validator: exactly id, map, x, y, at and moving, and nothing else", () => {
  assert.deepEqual([...ROAM_KEYS].sort(), ["at", "id", "map", "moving", "x", "y"]);
  assert.deepEqual(validateRoam(roam(), MAPKEYS), { id: "42", map: "DeepDesert", x: -310000, y: 215000, at: sec - 1, moving: true });
  assert.equal(validateRoam(roam({ moving: false }), MAPKEYS).moving, false);
  for (const extra of ["target", "lure", "chase", "chasing", "enraged", "state", "mode", "why", "z", "h", "heading", "speed", "eta", "vehicle", "player", "e", "f", "k", "c", "i", "st"]) {
    assert.equal(validateRoam({ ...roam(), [extra]: 1 }, MAPKEYS), null, `extra key ${extra}`);
    assert.equal(validateRoam({ ...roam(), [extra]: "x" }, MAPKEYS), null, `extra key ${extra} (text)`);
  }
  for (const key of ROAM_KEYS) { const o = roam(); delete o[key]; assert.equal(validateRoam(o, MAPKEYS), null, `without ${key}`); }
});

test("roam validator: bad values are refused, not repaired", () => {
  for (const moving of [1, 0, "true", "yes", null, undefined, "moving"]) assert.equal(validateRoam(roam({ moving }), MAPKEYS), null, String(moving));
  for (const id of ["", "1".repeat(21), "has space", "a/b", "12a", "-1", "1.5", 7, null, "1\n"]) assert.equal(validateRoam(roam({ id }), MAPKEYS), null, JSON.stringify(id));
  for (const map of ["", "Nowhere", "deepdesert", null, 7, ["DeepDesert"]]) assert.equal(validateRoam(roam({ map }), MAPKEYS), null, String(map));
  for (const bad of [NaN, Infinity, "5", null, undefined, 2e7, 1.5]) {
    assert.equal(validateRoam(roam({ x: bad }), MAPKEYS), null, `x ${bad}`);
    assert.equal(validateRoam(roam({ y: bad }), MAPKEYS), null, `y ${bad}`);
  }
  for (const at of [0, -1, 1.5, "1796618507", NaN, 9e9, null]) assert.equal(validateRoam(roam({ at }), MAPKEYS), null, `at ${at}`);
  for (const junk of [null, undefined, 3, "x", [], [roam()]]) assert.equal(validateRoam(junk, MAPKEYS), null);
  const sneaky = Object.create({ target: "x" });
  Object.assign(sneaky, roam());
  assert.deepEqual(Object.keys(validateRoam(sneaky, MAPKEYS)).sort(), ["at", "id", "map", "moving", "x", "y"]);
});

test("roam words: only moving or standing still, and no word about why a worm acts", () => {
  assert.equal(roamWords("moving"), "Moving");
  assert.equal(roamWords("still"), "Standing still");
  assert.equal(roamWords("anything else"), null);
  const FORBIDDEN = ["target", "lure", "chase", "chasing", "enrage", "hunt", "attack", "predict", "arrive", "vehicle", "player", "thumper", "giant", "angry"];
  for (const file of ["src/map/web/js/roam.js"]) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8").toLowerCase().replace(/\/\/.*$/gm, "");
    for (const w of FORBIDDEN) assert.ok(!text.includes(w), `${file} must not say ${w}`);
  }
});

// ---- the hub ---------------------------------------------------------------------------------------
test("config: roam is a feed kind", () => {
  assert.ok(FEED_KINDS.includes("roam"));
});

test("hub: a roaming worm is drawn at its exact point, with its state and the time of the reading, under the worm kind", () => {
  const { hub, worms } = hubWith();
  hub.ingestRoam(roam());
  hub.tick();
  assert.deepEqual(worms(), [{ i: "r:42", k: "worm", c: "", x: -310000, y: 215000, z: 0, st: "moving", e: (sec - 1) * 1000, f: -1 }]);
  hub.ingestRoam(roam({ id: "43", x: 10, y: 20, moving: false }));
  hub.tick();
  assert.deepEqual(worms().map((o) => [o.i, o.st, o.x, o.y]).sort(), [["r:42", "moving", -310000, 215000], ["r:43", "still", 10, 20]]);
});

test("hub: a worm that only moves is a position delta, one that changes state is a new snapshot, an older reading is ignored", () => {
  const { hub, sent, advance } = hubWith();
  hub.ingestRoam(roam());
  hub.tick();
  sent.length = 0;
  advance(2000);
  hub.ingestRoam(roam({ x: -309000, y: 216000, at: sec + 1 }));
  hub.tick();
  assert.deepEqual(sent, [["pos", { t: NOW + 2000, d: [["r:42", -309000, 216000, 0]] }]]);
  sent.length = 0;
  hub.ingestRoam(roam({ x: -308000, y: 217000, at: sec + 2, moving: false }));
  hub.tick();
  assert.equal(sent.at(-1)[0], "snap");
  assert.equal(sent.at(-1)[1].objects.find((o) => o.i === "r:42").st, "still");
  sent.length = 0;
  hub.ingestRoam(roam({ x: 1, y: 1, at: sec - 30 }));
  hub.tick();
  assert.deepEqual(sent, [], "a reading older than the one held changes nothing");
});

test("hub: a worm not heard of for 60 seconds is gone; a reading that is old or ahead when it arrives is not drawn", () => {
  assert.equal(ROAM_MAX_AGE_MS, 60_000);
  const { hub, worms, advance } = hubWith();
  hub.ingestRoam(roam({ at: sec - 90 }));
  hub.ingestRoam(roam({ id: "7", at: sec + 3600 }));
  hub.tick();
  assert.deepEqual(worms(), []);
  hub.ingestRoam(roam());
  hub.tick();
  assert.equal(worms().length, 1);
  advance(59_000);
  hub.tick();
  assert.equal(worms().length, 1, "still there at 59 s");
  advance(2_000);
  hub.tick();
  assert.equal(worms().length, 0, "gone after 60 s without a word");
  hub.ingestRoam(roam({ at: sec + 61 }));
  advance(0);
  hub.tick();
  assert.equal(worms().length, 1, "and a new reading brings it back");
});

test("hub: an extra key, an unknown map, or the kind being off draws nothing", () => {
  const { hub, worms, logs } = hubWith();
  hub.ingestRoam({ ...roam(), target: "a vehicle" });
  hub.ingestRoam(roam({ map: "Nowhere" }));
  hub.tick();
  assert.deepEqual(worms(), []);
  assert.ok(logs.some(([e]) => e === "map.feed.rejected"));
  const off = hubWith({ feedKinds: ["worm"] });
  off.hub.ingestRoam(roam());
  off.hub.tick();
  assert.deepEqual(off.worms(), []);
});

test("hub: one source per kind: where the Console stream carries worms, the feed's are not drawn twice, and they leave when it starts to", () => {
  const a = hubWith();
  a.hub.ingest(consoleWorm());
  a.hub.ingestRoam(roam());
  a.hub.tick();
  assert.deepEqual(a.worms().map((o) => o.i), [900], "the Console's worm only");
  const b = hubWith();
  b.hub.ingestRoam(roam());
  b.hub.tick();
  assert.deepEqual(b.worms().map((o) => o.i), ["r:42"]);
  b.hub.ingest(consoleWorm());
  b.hub.tick();
  assert.deepEqual(b.worms().map((o) => o.i), [900], "the Console's worm replaces the feed's on that map");
  const c = hubWith();
  c.hub.ingest(consoleWorm("Survival_1"));
  c.hub.ingestRoam(roam());
  c.hub.tick();
  assert.deepEqual(c.worms().map((o) => o.i), ["r:42"], "a Console worm on another map does not matter");
});

test("hub: a feed snapshot leaves roaming worms alone; a feed that goes away takes them with it; there is a cap", () => {
  const { hub, worms } = hubWith({ feedKinds: ["roam", "field"] });
  hub.ingestRoam(roam());
  hub.ingestFeed({ t: NOW, objects: [] });
  hub.tick();
  assert.equal(worms().length, 1);
  hub.setFeedConnected(false, "network");
  hub.tick();
  assert.equal(worms().length, 0);
  for (let n = 0; n < 150; n += 1) hub.ingestRoam(roam({ id: String(1000 + n) }));
  hub.tick();
  assert.equal(worms().length, 100, "at most 100 roaming worms");
});

test("feed source: a roam frame reaches the hub", async () => {
  const { hub, worms } = hubWith();
  const frames = [`event: roam\ndata: ${JSON.stringify(roam())}\n\n`, ": ping\n\n"];
  const client = { openStream: async (_p, { signal }) => ({ body: (async function* body() {
    for (const f of frames) yield Buffer.from(f);
    await new Promise((resolve) => { if (signal?.aborted) resolve(); else signal?.addEventListener("abort", resolve); });
  })() }) };
  const source = createFeedSource({ client, hub, now: () => NOW, timers: { setInterval: () => 0, clearInterval() {}, setTimeout() {} } });
  source.start();
  for (let i = 0; i < 80; i += 1) await new Promise((r) => setImmediate(r));
  hub.tick();
  assert.deepEqual(worms().map((o) => o.i), ["r:42"]);
  source.stop();
});

// ---- the page -----------------------------------------------------------------------------------------
test("page: the dossier of a roaming worm says moving or standing still, from the feed's state", () => {
  const panels = readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");
  assert.match(panels, /import \{ roamWords \} from "\.\/roam\.js";/);
  assert.match(panels, /item\.cat === "worm" && roamWords\(item\.st\)/);
});
