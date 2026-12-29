// A spice field the live feed reports and the field row the server holds at the same place are one field: it is listed, counted and drawn once, as
// the live one (#377). A settled live field draws nothing, so it takes no row's place.
import { test } from "node:test";
import assert from "node:assert/strict";

import { createStore } from "../src/map/web/js/store.js";
import { buildTree } from "../src/map/web/js/filters.js";

const MAPS = [{ key: "DeepDesert", label: "Deep Desert" }];
const tick = () => new Promise((ok) => setImmediate(ok));
const spice = (id, x, type = "spice_active", subtype = "Small") => ({ type, id, name: `${subtype} Spice`, subtype, x, y: 0, z: 0 });
const sand = (id, x) => ({ type: "flour_sand", id, name: "Flour Sand", x, y: 0, z: 0 });
const field = (i, x, c = "small", st = "bloom") => ({ i, k: "field", c, st, x, y: 0, z: 0 });

async function rig(rows) {
  const data = [];
  const streams = [];
  const events = [];
  const answer = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } });
  const fetchImpl = (url) => {
    if (url.includes("/config")) return Promise.resolve(answer({ maps: MAPS, historyMinutes: 60 }));
    if (url.includes("/history")) return Promise.resolve(answer({ frames: [] }));
    return new Promise((done) => data.push((body) => done(answer(body))));
  };
  class Stream {
    constructor() { this.on = {}; streams.push(this); }
    addEventListener(name, fn) { this.on[name] = fn; }
    close() {}
  }
  const store = createStore({ fetchImpl, EventSourceImpl: Stream, now: () => 1_000_000 });
  store.on("static", () => events.push("static"));
  store.on("bloom", (item) => events.push(`bloom:${item.uid}`));
  await store.loadConfig();
  store.openMap("DeepDesert");
  data[0]({ rows });
  await tick(); await tick();
  const snap = (objects) => streams.at(-1).on.snap({ data: JSON.stringify({ objects, serverT: 1_000_000 }) });
  const listed = () => store.s.items.map((i) => i.uid).concat([...store.s.live.values()].filter((o) => o.st !== "post").map((o) => o.uid));
  const spiceCount = () => buildTree({ items: store.s.items, live: [...store.s.live.values()], off: new Set(), mapKey: "DeepDesert" }).groups.find((g) => g.key === "spice").n;
  return { store, snap, listed, spiceCount, events };
}

test("a blooming live field on a listed field is listed and counted once, as the live one", async () => {
  const r = await rig([spice("a", 100_000), spice("b", 200_000, "spice"), spice("c", 300_000, "spice")]);
  r.snap([field("f1", 100_000), field("f2", 200_120, "medium", "pre")]);
  assert.deepEqual(r.listed().sort(), ["l:f1", "l:f2", "s:spice:c"]);
  assert.equal(r.spiceCount(), 3);
});

test("the server row comes back when the live field goes, or has settled", async () => {
  const r = await rig([spice("a", 100_000)]);
  r.snap([field("f1", 100_000)]);
  assert.deepEqual(r.listed(), ["l:f1"]);
  const before = r.events.filter((e) => e === "static").length;
  r.snap([field("f1", 100_000)]);
  assert.equal(r.events.filter((e) => e === "static").length, before, "nothing changed: the places are not announced again");
  r.snap([field("f1", 100_000, "small", "post")]);
  assert.deepEqual(r.listed(), ["s:spice_active:a"]);
  r.snap([field("f1", 100_000)]);
  r.snap([]);
  assert.deepEqual(r.listed(), ["s:spice_active:a"]);
});

test("flour sand and spice do not take each other's place, and a far field takes none", async () => {
  const r = await rig([spice("a", 100_000), sand("s", 200_000)]);
  r.snap([field("f1", 100_000, "flour"), field("f2", 200_000, "small")]);
  assert.equal(r.listed().length, 4);
  r.snap([field("f1", 200_000, "flour"), field("f2", 101_000, "small")]);
  assert.deepEqual(r.listed().sort(), ["l:f1", "l:f2", "s:spice_active:a"]);
});

test("a covered row is still found by a link to it", async () => {
  const r = await rig([spice("a", 100_000)]);
  r.snap([field("f1", 100_000)]);
  assert.equal(r.store.s.byUid.get("s:spice_active:a")?.uid, "s:spice_active:a");
  assert.deepEqual(r.listed(), ["l:f1"]);
});
