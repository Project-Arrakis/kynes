// A map-type view shows the server's default copy, and with two copies running that default can move: the name list arrives after a restart, a sietch
// is renamed, one with an earlier name starts (#344, review of PR 325). Nothing read for the old copy may stay under the new one's name: not the
// places or their resource state, not an eruption seen "happening" because two copies differ, not a trail that joins two worms sharing an id.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createStore } from "../src/map/web/js/store.js";
import * as sietch from "../src/map/web/js/sietch.js";

const MAPS = [{ key: "HaggaBasin", label: "Hagga Basin" }, { key: "DeepDesert", label: "Deep Desert" }];
const INSTANCES = { HaggaBasin: [{ partition: 1, name: "Sietch Tabr", default: true }, { partition: 37, name: "Sietch Zahir", default: false }] };
const row = (i, type = "poi") => ({ type, id: `p${i}`, name: `p${i}`, x: i, y: i });
const tick = () => new Promise((ok) => setImmediate(ok));
const worm = (x) => ({ i: 7, k: "worm", c: "BP_Crea_SandwormArrakis_C", x, y: 0, z: 0 });

function rig({ instances = INSTANCES } = {}) {
  let clock = 1_000_000;
  const data = [];
  const history = [];
  const streams = [];
  const events = [];
  const answer = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, headers: { get: (n) => (n === "etag" ? 'W/"same"' : null) } });
  const fetchImpl = (url, { headers } = {}) => {
    if (url.includes("/config")) return Promise.resolve(answer({ maps: MAPS, historyMinutes: 60, instances }));
    const map = /map=([^&]+)/.exec(url)[1];
    const list = url.includes("/history") ? history : data;
    return new Promise((done) => list.push({ map, headers: headers || {}, ok: (body) => done(answer(body)) }));
  };
  class Stream {
    constructor(url) { this.url = url; this.on = {}; this.closed = false; streams.push(this); }
    addEventListener(name, fn) { this.on[name] = fn; }
    close() { this.closed = true; }
  }
  const store = createStore({ fetchImpl, EventSourceImpl: Stream, now: () => clock });
  for (const name of ["moved", "bloom", "static"]) store.on(name, (x) => events.push(name === "bloom" ? `bloom:${x.uid}` : name));
  const snap = (instance, objects = []) => streams.at(-1).on.snap({ data: JSON.stringify({ objects, serverT: clock, instance, instances: instances.HaggaBasin, multi: true, untaggedHere: false }) });
  return { store, data, history, streams, events, snap, advance: (ms) => { clock += ms; } };
}
const ids = (r) => r.store.s.items.map((i) => i.uid);

async function onHagga(r = rig()) {
  await r.store.loadConfig();
  r.store.openMap("HaggaBasin");
  r.data[0].ok({ rows: [row(1)], instance: 1 });
  r.history[0].ok({ frames: [{ t: 999_000, o: [[7, "worm", 100, 0]] }] });
  r.snap(1, [worm(100)]);
  await tick(); await tick();
  // the first snapshot says two copies with nothing untagged, so the places are read once more
  r.data[1]?.ok({ rows: [row(1)], instance: 1 });
  await tick();
  return r;
}

test("default moved: the old copy's places, objects, history and followed path are dropped and read again", async () => {
  const r = await onHagga();
  r.store.followTrail(7, true);
  assert.equal(ids(r).length, 1);
  assert.ok(r.store.trail(7).length > 0);
  const dataAsked = r.data.length, historyAsked = r.history.length, streams = r.streams.length;
  r.snap(37, [worm(900_000)]);
  assert.equal(r.store.s.shown, 37);
  assert.deepEqual(ids(r), [], "no place of the other sietch stays");
  assert.equal(r.store.s.etag, null, "and its tag is not offered back");
  assert.deepEqual(r.store.trail(7), [], "no path joins the two sietches' worms");
  assert.equal(r.store.s.live.get(7).x, 900_000);
  assert.ok(r.events.includes("moved"));
  assert.equal(r.streams.length, streams, "the stream already follows the server's default: it stays open");
  assert.equal(r.data.length, dataAsked + 1, "the places are read again at once");
  assert.equal(r.data.at(-1).headers["if-none-match"], undefined);
  assert.equal(r.history.length, historyAsked + 1, "and so is the history");
});

test("default moved: what differs between the two sietches is not an eruption seen happening", async () => {
  const r = await onHagga();
  r.snap(37);
  r.data.at(-1).ok({ rows: [row(1), row(9, "spice_active")], instance: 37 });
  await tick();
  assert.equal(ids(r).length, 2);
  assert.deepEqual(r.events.filter((e) => e.startsWith("bloom")), []);
});

test("default moved: a history or places answer of the old copy that arrives late is not used", async () => {
  const r = rig();
  await r.store.loadConfig();
  r.store.openMap("HaggaBasin");
  r.snap(1); // the places and history of copy 1 are still on their way
  r.snap(37);
  r.data[0].ok({ rows: [row(1)], instance: 1 });
  r.history[0].ok({ frames: [{ t: 999_000, o: [[7, "worm", 100, 0]] }] });
  await tick(); await tick();
  assert.deepEqual(ids(r), []);
  assert.deepEqual(r.store.s.frames, []);
});

test("default moved: places read before the first snapshot, or kept from an earlier visit, are dropped when the stream shows another copy", async () => {
  const r = rig();
  await r.store.loadConfig();
  r.store.openMap("HaggaBasin");
  r.data[0].ok({ rows: [row(1)], instance: 1 }); // read before the names reached the service
  await tick();
  r.snap(37);
  assert.deepEqual(ids(r), []);
  // kept from that visit: not shown again when the config says the default is another copy
  r.data.at(-1).ok({ rows: [row(2)], instance: 37 }); await tick();
  r.store.openMap("DeepDesert");
  INSTANCES.HaggaBasin[0].default = false; INSTANCES.HaggaBasin[1].default = true;
  try {
    await r.store.loadConfig();
    r.store.openMap("HaggaBasin");
    assert.equal(ids(r).length, 1, "the kept places are the default copy's");
    r.store.openMap("DeepDesert");
    INSTANCES.HaggaBasin[0].default = true; INSTANCES.HaggaBasin[1].default = false;
    await r.store.loadConfig();
    r.store.openMap("HaggaBasin");
    assert.deepEqual(ids(r), [], "kept places of a copy that is no longer the default are not shown");
  } finally { INSTANCES.HaggaBasin[0].default = true; INSTANCES.HaggaBasin[1].default = false; }
});

test("default moved: a view pinned to a copy, and a default that stays, lose nothing", async () => {
  const r = await onHagga();
  const asked = r.data.length;
  r.snap(1, [worm(200)]);
  assert.equal(ids(r).length, 1);
  assert.equal(r.data.length, asked);
  assert.ok(!r.events.includes("moved"));
  r.store.openMap("HaggaBasin", 37);
  r.snap(37); r.snap(37);
  assert.ok(!r.events.includes("moved"));
});

test("switching fast leaves one poll and one frame timer, not one per map passed through (#328)", async () => {
  const live = new Set();
  const real = { set: globalThis.setInterval, clear: globalThis.clearInterval };
  globalThis.setInterval = (fn, ms) => { const t = real.set(fn, ms); t.unref?.(); live.add(t); return t; };
  globalThis.clearInterval = (t) => { live.delete(t); real.clear(t); };
  try {
    const r = rig();
    await r.store.loadConfig();
    r.store.openMap("HaggaBasin"); r.store.openMap("DeepDesert"); r.store.openMap("HaggaBasin");
    for (const a of r.data) a.ok({ rows: [] });
    for (const a of r.history) a.ok({ frames: [] });
    await tick(); await tick(); await tick();
    assert.equal(live.size, 2);
    for (const t of live) real.clear(t);
  } finally { globalThis.setInterval = real.set; globalThis.clearInterval = real.clear; }
});

test("the status line names the sietch and map picked only while that is still what is shown", () => {
  const picked = { key: "HaggaBasin", partition: 1, name: "Sietch Tabr", label: "Hagga Basin" };
  assert.equal(sietch.shownWords(picked, { mapKey: "HaggaBasin", instance: 1 }), "Showing Sietch Tabr, Hagga Basin");
  assert.equal(sietch.shownWords(picked, { mapKey: "DeepDesert", instance: null }), "", "a later switch has taken over");
  assert.equal(sietch.shownWords(picked, { mapKey: "HaggaBasin", instance: 37 }), "");
  assert.equal(sietch.shownWords({ ...picked, name: "" }, { mapKey: "HaggaBasin", instance: 1 }), "");
  const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8");
  assert.match(main, /shownWords\(/);
  assert.match(main, /store\.on\("moved"/);
});
