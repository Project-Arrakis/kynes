// A spice field the live feed reports and the field row the server holds at the same place are one field: the filter counts, the chart, the search and
// the card show it once, as the live one (#377). The row stays in the store's list, so the sector readout and "nearby" still count it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createStore } from "../src/map/web/js/store.js";
import { buildTree, itemShown } from "../src/map/web/js/filters.js";
import { sectorForWorldPoint } from "../src/map/web/js/place.js";

const MAPS = [{ key: "DeepDesert", label: "Deep Desert" }];
const tick = () => new Promise((ok) => setImmediate(ok));
const spice = (id, x, type = "spice_active", subtype = "Small") => ({ type, id, name: `${subtype} Spice`, subtype, x, y: 0, z: 0, sector: "D6" });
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
    return new Promise((done) => data.push((body) => done(answer(Array.isArray(body) ? { rows: body } : body))));
  };
  class Stream {
    constructor() { this.on = {}; streams.push(this); }
    addEventListener(name, fn) { this.on[name] = fn; }
    close() {}
  }
  const store = createStore({ fetchImpl, EventSourceImpl: Stream, now: () => 1_000_000 });
  store.on("static", () => events.push("static"));
  await store.loadConfig();
  store.openMap("DeepDesert");
  data[0]({ rows });
  await tick(); await tick();
  const snap = (objects) => streams.at(-1).on.snap({ data: JSON.stringify({ objects, serverT: 1_000_000 }) });
  const covered = () => [...store.s.covered].map(([row, live]) => `${row}>${live.uid}`).sort();
  const group = () => buildTree({ items: store.s.items, live: [...store.s.live.values()], off: new Set(), mapKey: "DeepDesert", covered: store.s.covered }).groups.find((g) => g.key === "spice");
  const reread = async (again) => {
    const read = store.refreshStatic();
    await tick();
    data.at(-1)(again);
    await read; await tick();
  };
  return { store, snap, covered, group, events, reread };
}

test("a live field on a listed field is counted once, in the row's size", async () => {
  const r = await rig([spice("a", 100_000), spice("b", 200_000, "spice", "Large"), spice("c", 300_000, "spice")]);
  r.snap([field("f1", 100_000), field("f2", 200_120, "medium", "pre")]);
  assert.deepEqual(r.covered(), ["s:spice:b>l:f2", "s:spice_active:a>l:f1"]);
  assert.equal(r.group().n, 3);
  assert.equal(r.group().rows.find((x) => x.key === "spice-large").n, 1, "the live field says medium: it is counted as the Large field it stands for");
  assert.equal(r.group().rows.find((x) => x.key === "spice-medium")?.n ?? 0, 0);
});

test("the row stays listed, and the live field takes its sector and its size switch", async () => {
  const r = await rig([spice("b", 200_000, "spice", "Large")]);
  r.snap([field("f2", 200_000, "medium")]);
  assert.deepEqual(r.store.s.items.map((i) => i.uid), ["s:spice:b"], "the sector readout and nearby lists still count it");
  const live = r.store.s.live.get("f2");
  assert.equal(live.sector, "D6");
  assert.ok(itemShown(live, new Set(), ["d6"]), "a search by sector finds it");
  assert.ok(!itemShown(live, new Set(["spice-large"]), []), "the Large switch hides it");
});

test("the row counts again when the live field goes or has settled, and nothing is announced while nothing changes", async () => {
  const r = await rig([spice("a", 100_000)]);
  r.snap([field("f1", 100_000)]);
  const before = r.events.length;
  r.snap([field("f1", 100_000)]);
  assert.equal(r.events.length, before);
  r.snap([field("f1", 100_000, "small", "post")]);
  assert.deepEqual(r.covered(), []);
  assert.equal(r.events.length, before + 1, "the places are announced, so counts and search are redone");
  assert.equal(r.group().n, 1);
  r.snap([field("f1", 100_000)]);
  r.snap([]);
  assert.deepEqual(r.covered(), []);
});

test("flour sand and spice do not take each other's place, and a far field takes none", async () => {
  const r = await rig([spice("a", 100_000), sand("s", 200_000)]);
  r.snap([field("f1", 100_000, "flour"), field("f2", 200_000, "small")]);
  assert.deepEqual(r.covered(), []);
  r.snap([field("f1", 200_000, "flour"), field("f2", 101_000, "small")]);
  assert.deepEqual(r.covered(), ["s:flour_sand:s>l:f1"]);
});

test("a selection follows the place through a bloom and back, and the link keeps the place", async () => {
  const r = await rig([spice("a", 100_000)]);
  assert.equal(r.store.shownUid("s:spice_active:a"), "s:spice_active:a");
  r.snap([field("f1", 100_000)]);
  assert.equal(r.store.shownUid("s:spice_active:a"), "l:f1", "the card moves to the live field");
  assert.equal(r.store.rowOf("l:f1"), "s:spice_active:a", "and the link can still name the place");
  r.snap([]);
  assert.equal(r.store.shownUid("s:spice_active:a"), "s:spice_active:a", "the field is gone from the feed: back to the row");
  assert.equal(r.store.rowOf("l:f1"), null);
  assert.equal(r.store.shownUid("s:spice_active:zz"), null);
});

test("whatever finds the row finds the live field, and a row with no size word leaves the live title", async () => {
  const r = await rig([{ type: "spice_active", id: "n", name: "Spice", subtype: "", x: 100_000, y: 0, z: 0, sector: "D6" }, spice("b", 200_000, "spice", "Large")]);
  r.snap([field("f1", 100_000, "medium"), field("f2", 200_000)]);
  assert.equal(r.store.s.live.get("f1").title, "Medium spice field");
  const row = r.store.s.items.find((i) => i.uid === "s:spice:b");
  for (const word of row.hay.split(" ").filter(Boolean)) assert.ok(r.store.s.live.get("f2").hay.includes(word), word);
});

// #382: the id of a field keeps each coordinate short of 2^20, so the server lists a field farther out than that 2^20 away from its true place; the live feed has the true one.
const FAR = 1_150_000;
const SHIFTED = FAR - 2 ** 20;
const flourAt = (i, x, y) => ({ i, k: "field", c: "flour", st: "bloom", x, y, z: 0 });
const flourRow = (id, x, y = 300_000) => ({ type: "flour_sand", id, name: "Flour Sand", x, y, z: 0, sector: sectorForWorldPoint(x, y), confidence: "decoded" });

test("a far field listed at a shifted place is listed once, at its true place", async () => {
  const r = await rig([flourRow("s", SHIFTED)]);
  const wrong = r.store.s.items[0].sector.toLowerCase();
  const right = sectorForWorldPoint(FAR, 300_000).toLowerCase();
  assert.notEqual(wrong, right);
  r.snap([flourAt("f1", FAR, 300_000)]);
  assert.deepEqual(r.covered(), ["s:flour_sand:s>l:f1"]);
  const row = r.store.s.items[0];
  assert.equal(row.x, FAR, "the sector counts and nearby lists use the true place");
  assert.equal(row.sector.toLowerCase(), right);
  assert.ok(row.hay.split(" ").includes(right) && !row.hay.split(" ").includes(wrong));
  assert.equal(r.store.s.live.get("f1").sector.toLowerCase(), right);
  r.snap([]);
  assert.equal(r.store.s.items[0].x, FAR, "once known, the true place is kept when the field settles");
});

test("the true place is kept when the places are read again", async () => {
  const r = await rig([flourRow("s", SHIFTED)]);
  r.snap([flourAt("f1", FAR, 300_000)]);
  r.snap([]);
  await r.reread([flourRow("s", SHIFTED)]);
  assert.equal(r.store.s.items[0].x, FAR);
});

test("the true place outlives a switch of maps and a field going from idle to active", async () => {
  const r = await rig([flourRow("s", SHIFTED), spice("idle", SHIFTED, "spice")]);
  const before = r.store.s.moves;
  r.snap([flourAt("f1", FAR, 300_000), field("f2", FAR)]);
  r.snap([]);
  assert.ok(r.store.s.moves > before, "what is cached by position is redone");
  await r.reread([flourRow("s", SHIFTED), spice("now", SHIFTED)]);
  assert.equal(r.store.s.byUid.get("s:flour_sand:s").x, FAR, "the flour row stays at its true place");
  assert.equal(r.store.s.byUid.get("s:spice_active:now").x, FAR, "and so does the field under its new, active row");
  r.store.openMap("DeepDesert");
  await tick();
  assert.equal(r.store.s.byUid.get("s:flour_sand:s").x, FAR, "and it is still there when the map is opened again");
});

test("a live field at the listed place takes the row back", async () => {
  const r = await rig([flourRow("s", SHIFTED)]);
  r.snap([flourAt("far", FAR, 300_000)]);
  r.snap([flourAt("near", SHIFTED, 300_000)]);
  assert.equal(r.store.s.items[0].x, SHIFTED);
  assert.deepEqual(r.covered(), ["s:flour_sand:s>l:near"]);
});

test("a row where the live field itself stands is preferred, and a near field 2^20 away is another field", async () => {
  const r = await rig([flourRow("shifted", SHIFTED), flourRow("true", FAR)]);
  r.snap([flourAt("f1", FAR, 300_000)]);
  assert.deepEqual(r.covered(), ["s:flour_sand:true>l:f1"]);
  assert.equal(r.store.s.byUid.get("s:flour_sand:shifted").x, SHIFTED);
  const near = await rig([flourRow("n", 500_000 - 2 ** 20)]);
  near.snap([flourAt("f2", 500_000, 300_000)]);
  assert.deepEqual(near.covered(), [], "only a coordinate past the limit is ever shifted");
});

test("the chart, the search and the card use the live field for a covered row (read from the page code)", () => {
  const read = (f) => readFileSync(new URL(`../src/map/web/js/${f}`, import.meta.url), "utf8");
  assert.ok(read("render.js").includes("if (twin && visible(twin)) continue;"));
  assert.ok(read("render.js").includes("|${store.s.coverSig}|${store.s.moves}`"));
  assert.ok(read("main.js").includes("|${store.s.items.length}|${store.s.moves}|"));
  assert.ok(read("render.js").includes("!store.s.covered?.has(view.selectedUid)"));
  assert.ok(read("panels.js").includes("if (!s.covered.has(item.uid)) out.push("));
  assert.equal(read("panels.js").split("covered: s.covered, fiefNote: fiefNote() })").length, 3);
  assert.ok(read("main.js").includes("uid = store.s.covered.get(uid)?.uid ?? uid;"));
  assert.ok(read("main.js").includes("item = store.s.covered.get(item.uid) || item;"));
  assert.ok(read("main.js").includes("view.selectedRow = store.rowOf(view.selectedUid) ?? view.selectedRow;"));
  assert.ok(read("main.js").includes("if (now && now !== view.selectedUid) app.select(view.selectedRow || view.selectedUid);"));
  assert.ok(read("main.js").includes('if (sel && !sel.startsWith("l:") && !sel.startsWith("o:")) p.set("sel", sel);'));
});
