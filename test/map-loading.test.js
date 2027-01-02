// test/map-loading.test.js -- a map switch never presents a half-loaded map (#328): the map says it is loading until its
// places and its live objects are in (or one of them failed, or a time limit passed), a map read before opens at once, and
// the other maps' places are read quietly in the background.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createStore, LOAD_LIMIT_MS, CACHE_MS } from "../src/map/web/js/store.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MAPS = [{ key: "HaggaBasin", label: "Hagga Basin" }, { key: "DeepDesert", label: "The Deep Desert" }, { key: "PolarCap", label: "Polar Sink" }];
const row = (map, i, type = "poi") => ({ type, id: `${map}-${i}`, name: `${map} ${i}`, x: i, y: i });
const ids = (store) => store.s.items.map((i) => i.uid);
const tick = () => new Promise((ok) => setImmediate(ok));

// A store whose server answers only when the test says so.
function rig({ etag = 'W/"a"', instances } = {}) {
  let clock = 1_000_000;
  const asked = [];
  const streams = [];
  const answer = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, headers: { get: (n) => (n === "etag" ? etag : null) } });
  const fetchImpl = (url, { headers } = {}) => {
    if (url.includes("/config")) return Promise.resolve(answer({ maps: MAPS, historyMinutes: 60, ...(instances ? { instances } : {}) }));
    if (url.includes("/history")) return Promise.resolve(answer({ frames: [] }));
    const map = /map=([^&]+)/.exec(url)[1];
    return new Promise((done, fail) => asked.push({ map, headers: headers || {}, ok: (rows) => done(answer({ map, rows })), notModified: () => done({ ok: false, status: 304, headers: { get: () => null } }), fail: () => fail(new Error("down")), status: (code) => done(answer({ error: "no" }, code)) }));
  };
  class Stream {
    constructor(url) { this.url = url; this.on = {}; this.closed = false; streams.push(this); }
    addEventListener(name, fn) { this.on[name] = fn; }
    snap(objects = []) { this.on.snap({ data: JSON.stringify({ objects, serverT: clock }) }); }
    close() { this.closed = true; }
  }
  const store = createStore({ fetchImpl, EventSourceImpl: Stream, now: () => clock });
  const events = [];
  for (const name of ["ready", "static", "bloom"]) store.on(name, (x) => events.push(name === "bloom" ? `bloom:${x.uid}` : name));
  return { store, asked, streams, events, advance: (ms) => { clock += ms; }, places: (map) => asked.filter((a) => a.map === map), snap: () => streams.at(-1).snap() };
}
async function opened(opts) {
  const r = rig(opts);
  await r.store.loadConfig();
  r.store.openMap("HaggaBasin");
  return r;
}

test("loading: a map is ready only when its places and its live objects are both in, in either order", async () => {
  for (const order of ["snap-first", "places-first"]) {
    const r = await opened();
    assert.equal(r.store.s.ready, false, order);
    if (order === "snap-first") r.snap(); else r.asked[0].ok([row("HaggaBasin", 1)]);
    await tick();
    assert.equal(r.store.s.ready, false, `${order}: half of it is not the map`);
    if (order === "snap-first") r.asked[0].ok([row("HaggaBasin", 1)]); else r.snap();
    await tick();
    assert.equal(r.store.s.ready, true, order);
    assert.equal(r.events.filter((e) => e === "ready").length, 1, `${order}: said once`);
    r.snap(); await tick();
    assert.equal(r.events.filter((e) => e === "ready").length, 1, "a later snapshot says nothing new");
  }
});

test("loading: a place list that fails, or a stream that fails, never holds the map back", async () => {
  const noPlaces = await opened();
  noPlaces.snap(); noPlaces.asked[0].fail(); await tick();
  assert.equal(noPlaces.store.s.ready, true, "the live layers are shown without the places");
  assert.equal(noPlaces.store.s.noStatic, true);

  const noStream = await opened();
  noStream.asked[0].ok([row("HaggaBasin", 1)]); await tick();
  noStream.streams.at(-1).onerror();
  assert.equal(noStream.store.s.ready, true, "the places are shown without the live layers");
});

test("loading: nothing is held back for longer than the limit", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = await opened();
  r.snap(); // the places never come
  t.mock.timers.tick(LOAD_LIMIT_MS - 1);
  assert.equal(r.store.s.ready, false);
  t.mock.timers.tick(1);
  assert.equal(r.store.s.ready, true);
  assert.ok(LOAD_LIMIT_MS >= 3000 && LOAD_LIMIT_MS <= 10000, "a few seconds, never an endless wait");
});

test("loading: the limit of a map left behind does not open the next one early", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = await opened();
  t.mock.timers.tick(LOAD_LIMIT_MS - 1000);
  r.store.openMap("DeepDesert");
  t.mock.timers.tick(1000);
  assert.equal(r.store.s.ready, false);
});

test("revisit: a map read before opens at once with its places, then is read again behind with the same tag", async () => {
  const r = await opened();
  r.asked[0].ok([row("HaggaBasin", 1), row("HaggaBasin", 2)]); r.snap(); await tick();
  r.store.openMap("DeepDesert");
  assert.equal(r.store.s.items.length, 0, "another map never shows this one's places");
  r.places("DeepDesert")[0].ok([row("DeepDesert", 1)]); r.snap(); await tick();
  r.store.openMap("HaggaBasin");
  assert.equal(r.store.s.ready, true);
  assert.deepEqual(ids(r.store), ["s:poi:HaggaBasin-1", "s:poi:HaggaBasin-2"]);
  const again = r.places("HaggaBasin")[1];
  assert.equal(again.headers["if-none-match"], 'W/"a"');
  again.notModified(); await tick();
  assert.equal(r.store.s.items.length, 2);
});

test("revisit: places read too long ago are not shown; the map loads as a new one", async () => {
  const r = await opened();
  r.asked[0].ok([row("HaggaBasin", 1)]); r.snap(); await tick();
  r.store.openMap("DeepDesert");
  r.advance(CACHE_MS + 1);
  r.store.openMap("HaggaBasin");
  assert.equal(r.store.s.ready, false);
  assert.equal(r.store.s.items.length, 0);
  assert.equal(r.places("HaggaBasin")[1].headers["if-none-match"], undefined, "no tag for places we no longer hold");
});

test("revisit: a field that became active while the map was closed does not erupt on the way back", async () => {
  const r = await opened();
  r.asked[0].ok([row("HaggaBasin", 1)]); r.snap(); await tick();
  r.store.openMap("DeepDesert"); r.store.openMap("HaggaBasin");
  r.places("HaggaBasin")[1].ok([row("HaggaBasin", 1), row("HaggaBasin", 7, "spice_active")]); await tick();
  assert.deepEqual(r.events.filter((e) => e.startsWith("bloom")), []);
});

test("prefetch: the other maps' places are read once, one at a time, and their first switch is instant", async () => {
  const r = await opened();
  r.asked[0].ok([row("HaggaBasin", 1)]); r.snap(); await tick();
  const done = r.store.prefetch();
  await tick();
  assert.deepEqual(r.asked.slice(1).map((a) => a.map), ["DeepDesert"], "one at a time, and not the open map");
  r.asked[1].ok([row("DeepDesert", 1)]); await tick(); await tick();
  r.asked[2].fail(); await done;
  r.store.openMap("DeepDesert");
  assert.equal(r.store.s.ready, true);
  assert.deepEqual(ids(r.store), ["s:poi:DeepDesert-1"]);
  r.store.openMap("PolarCap");
  assert.equal(r.store.s.ready, false, "a failed background read leaves that map to load as usual");
});

// #330 with #328: the one Map list opens a map that runs two or more copies by its copy (`HaggaBasin-37`), so that is what must be read ahead.
test("prefetch: a map with two copies is read ahead under its default copy, which is what the Map list opens", async () => {
  const instances = { DeepDesert: [{ partition: 8, name: "PvP", default: true }, { partition: 87, name: "PvE" }], PolarCap: [{ partition: 83, name: "Polar Sink 1", default: true }] };
  const r = await opened({ instances });
  r.asked[0].ok([row("HaggaBasin", 1)]); r.snap(); await tick();
  const done = r.store.prefetch();
  await tick();
  assert.equal(r.asked[1].map, "DeepDesert-8");
  r.asked[1].ok([row("DeepDesert", 1)]); await tick(); await tick();
  assert.equal(r.asked[2].map, "PolarCap", "a one-copy map is asked for by its type, as it is opened");
  r.asked[2].ok([row("PolarCap", 1)]); await done;
  r.store.openMap("DeepDesert", 8);
  assert.equal(r.store.s.ready, true);
  assert.deepEqual(ids(r.store), ["s:poi:DeepDesert-1"]);
  r.store.openMap("DeepDesert", 87);
  assert.equal(r.store.s.ready, false, "the other copy has its own places and is read when opened");
});

test("page: the map says it is loading, the chart draws no markers until then, and the places are prefetched only where it is cheap", () => {
  const main = read("src/map/web/js/main.js");
  assert.match(read("src/map/web/index.html"), /id="map-loading" role="status"/);
  assert.match(main, /Loading \$\{[^}]+\}…/);
  assert.match(main, /saveData/);
  assert.match(main, /store\.on\("ready"/);
  assert.match(read("src/map/web/js/panels.js"), /s\.ready === false/);
  assert.match(read("src/map/web/js/render.js"), /store\.s\.ready === false/);
});

// ---- #348 ----------------------------------------------------------------------------------------------------------------
test("a snapshot that makes the page open another view writes nothing into that view", async () => {
  const r = await opened();
  r.asked[0].ok([row("HaggaBasin", 1)]); r.snap(); await tick();
  // the page does this when the copy it looks at has left the list: it opens the default view from inside the announcement
  r.store.on("instances", () => { r.store.openMap("DeepDesert"); });
  r.streams.at(-1).on.snap({ data: JSON.stringify({ objects: [{ i: "old", k: "worm", x: 1, y: 2, z: 0 }], instances: [{ partition: 9, name: "Other", default: true }], stormSpawn: 5, serverT: 1_000_000 }) });
  assert.equal(r.store.s.mapKey, "DeepDesert");
  assert.equal(r.store.s.live.size, 0, "no object of the old view");
  assert.equal(r.store.s.snapSeen, false, "and the new view has not had its own snapshot yet");
  assert.equal(r.store.s.stormSpawn, null);
});

test("prefetch: the first 429 ends the read-ahead", async () => {
  const r = await opened();
  r.asked[0].ok([row("HaggaBasin", 1)]); r.snap(); await tick();
  const done = r.store.prefetch();
  await tick();
  r.asked[1].status(429);
  await done;
  assert.deepEqual(r.asked.slice(1).map((a) => a.map), ["DeepDesert"], "the next map is not asked for");
});

test("page: the [ and ] keys open a map as the Map list does, by its default copy where it has two or more", () => {
  const main = read("src/map/web/js/main.js");
  const keys = main.slice(main.indexOf('case "[": case "]":'), main.indexOf("default: return;", main.indexOf('case "[": case "]":')));
  assert.match(keys, /instancesOf\(store\.s\.config, next\)\.length >= 2 \? defaultPartition\(store\.s\.config, next\) : null/);
  assert.match(keys, /pickMap\(next, /);
});

// #346: a first switch to the other sietch of the map on screen waited for its places; it is read ahead too, before the other maps.
test("prefetch: the other copy of the map on screen is read ahead first, so switching sietch opens at once", async () => {
  const instances = { HaggaBasin: [{ partition: 1, name: "One", default: true }, { partition: 37, name: "Two" }] };
  const r = await opened({ instances });
  r.asked[0].ok([row("HaggaBasin", 1)]); r.snap(); await tick();
  const done = r.store.prefetch();
  await tick();
  assert.equal(r.asked[1].map, "HaggaBasin-37", "the other sietch, not the one on screen");
  r.asked[1].ok([row("HaggaBasin", 37)]); await tick(); await tick();
  assert.equal(r.asked[2].map, "DeepDesert");
  r.asked[2].ok([row("DeepDesert", 1)]); await tick(); await tick();
  r.asked[3].ok([row("PolarCap", 1)]); await done;
  assert.equal(r.asked.length, 4, "one copy more, never the one on screen");
  r.store.openMap("HaggaBasin", 37);
  assert.equal(r.store.s.ready, true);
  assert.deepEqual(ids(r.store), ["s:poi:HaggaBasin-37"]);
});

test("prefetch: at most two other copies of the map on screen are read ahead", async () => {
  const instances = { HaggaBasin: [1, 2, 3, 4, 5].map((n) => ({ partition: n, name: `S${n}`, default: n === 1 })) };
  const r = await opened({ instances });
  r.asked[0].ok([row("HaggaBasin", 1)]); r.snap(); await tick();
  void r.store.prefetch();
  for (let i = 1; i <= 3; i += 1) { await tick(); await tick(); r.asked[i].ok([row("HaggaBasin", i)]); }
  await tick(); await tick();
  assert.deepEqual(r.asked.slice(1, 4).map((a) => a.map), ["HaggaBasin-2", "HaggaBasin-3", "DeepDesert"]);
});

// #345: the Map list says which layout the Deep Desert has; the picture drawn must be that layout's.
test("a config read again gives the open map its new picture and layout", async () => {
  let layout = 5;
  const answer = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } });
  const fetchImpl = async (url) => answer(url.includes("/config")
    ? { maps: [{ key: "DeepDesert", label: "Deep Desert", layout, image: `/assets/deep-desert-0${layout}.webp` }], historyMinutes: 60 }
    : url.includes("/history") ? { frames: [] } : { map: "DeepDesert", rows: [] });
  class Stream { addEventListener() {} close() {} }
  const store = createStore({ fetchImpl, EventSourceImpl: Stream, now: () => 0 });
  await store.loadConfig();
  void store.openMap("DeepDesert");
  layout = 6;
  await store.loadConfig();
  assert.equal(store.s.mapDef.layout, 6);
  assert.equal(store.s.mapDef.image, "/assets/deep-desert-06.webp");
  clearInterval(store.s.poll); clearInterval(store.s.framer);
});

test("page: the treated picture is kept by the picture it was made from, and a list read again redraws the map", () => {
  assert.match(read("src/map/web/js/render.js"), /const src = pictureOf\(def\);\s*const key = `\$\{src\}\|\$\{paintName\}`;/);
  const main = read("src/map/web/js/main.js");
  assert.match(main.slice(main.indexOf("async function reloadChoices"), main.indexOf("function refreshSietch")), /dirty = true/);
});
