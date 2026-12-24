// The feed's two extra ship signals (kynes#207, operator 2026-12-24: "everything on for now"): a falling ship's fall progress `p`
// (strictly between 0 and 1, two decimals) and the state `waiting` (its fall has run, it has not landed). Both are optional in the
// feed contract: a feed without them must work as before, and a ship state nobody knows must never break the other ships.

import test from "node:test";
import assert from "node:assert/strict";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { DEFAULT_PUBLIC_KINDS, FEED_STATES } from "../src/map/config.js";
import { classifyLive } from "../src/map/web/js/names.js";
import { buildTree, liveCountText } from "../src/map/web/js/filters.js";
import { shipLook } from "../src/map/web/js/shipLook.js";
import { prescienceRows } from "../src/map/web/js/prescience.js";
import { describeMark } from "../src/map/web/js/describe.js";

const NOW = 1_796_618_507_000;
function hubWith() {
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["field", "ship"], now: () => NOW, timers: { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} } });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  const ships = () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1].objects.filter((o) => o.k === "ship"); };
  return { hub, ships };
}
const ship = (i, st, extra = {}) => ({ i, k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: 3000, y: 4000, z: 0, st, ...extra });
const byId = (list) => Object.fromEntries(list.map((o) => [o.i, o]));

// ---- ingest (the service) --------------------------------------------------------------------------------------------------------
test("ingest: a waiting ship is accepted beside falling and landed; an unknown ship state is dropped and the others stay", () => {
  assert.deepEqual([...FEED_STATES.ship], ["falling", "landed", "waiting"]);
  const { hub, ships } = hubWith();
  hub.ingestFeed({ objects: [ship("a", "falling"), ship("b", "landed"), ship("c", "waiting"), ship("d", "hovering"), ship("e", "")] });
  assert.deepEqual(ships().map((o) => o.st).sort(), ["falling", "landed", "waiting"]);
});

test("ingest: p is kept on a falling ship only, strictly between 0 and 1, rounded to two decimals; anything else is no p", () => {
  const { hub, ships } = hubWith();
  hub.ingestFeed({ objects: [
    ship("f1", "falling", { p: 0.42 }), ship("f2", "falling", { p: 0.123456 }), ship("f3", "falling"),
    ship("f4", "falling", { p: 0 }), ship("f5", "falling", { p: 1 }), ship("fa", "falling", { p: 0.004 }), ship("fb", "falling", { p: 0.996 }), ship("f6", "falling", { p: -0.2 }), ship("f7", "falling", { p: 1.5 }), ship("f8", "falling", { p: "0.5" }), ship("f9", "falling", { p: Number.NaN }),
    ship("l1", "landed", { p: 0.5 }), ship("w1", "waiting", { p: 0.5 })
  ] });
  const got = byId(ships());
  assert.equal(got["f:f1"].p, 0.42);
  assert.equal(got["f:f2"].p, 0.12);
  for (const id of ["f3", "f4", "f5", "fa", "fb", "f6", "f7", "f8", "f9", "l1", "w1"]) assert.equal(Object.hasOwn(got[`f:${id}`], "p"), false, `${id} carries no p (a value that rounds to 0 or 1 is none)`);
  assert.equal(Object.keys(got).length, 13, "a bad p never drops the ship itself");
});

test("ingest: a feed without p and without waiting gives exactly what it gave before (no p key on the wire, f and e unchanged)", () => {
  const { hub, ships } = hubWith();
  hub.ingestFeed({ objects: [ship("a", "falling"), ship("b", "landed")] });
  for (const o of ships()) {
    assert.equal(Object.hasOwn(o, "p"), false);
    assert.equal(o.e, 0);
    assert.equal(o.f, -1);
  }
});

test("ingest: a change of p alone reaches the browser (the ring moves)", () => {
  const { hub, ships } = hubWith();
  hub.ingestFeed({ objects: [ship("a", "falling", { p: 0.2 })] });
  assert.equal(ships()[0].p, 0.2);
  hub.ingestFeed({ objects: [ship("a", "falling", { p: 0.6 })] });
  assert.equal(ships()[0].p, 0.6);
});

// ---- the page ------------------------------------------------------------------------------------------------------------------
const item = (st, i, extra = {}) => Object.assign(classifyLive({ i: `f:ship:${i}`, k: "ship", c: "smallshipwreck", x: 0, y: 0, z: 0 }), { st, x: 10 * i, y: 20 * i, uid: `l:f:ship:${i}`, ...extra });

test("look: with p the ring fills from the top by p; without p the sweep is indeterminate", () => {
  const withP = shipLook("falling", { p: 0.25, reduced: false, perf: 1234 });
  assert.ok(withP.ring && withP.arrow);
  assert.equal(withP.arc.start, -Math.PI / 2);
  assert.ok(Math.abs(withP.arc.end - (-Math.PI / 2 + 0.25 * 2 * Math.PI)) < 1e-9);
  assert.deepEqual(shipLook("falling", { p: 0.25, reduced: true, perf: 99 }).arc, withP.arc, "a measured share is drawn under reduced motion too, and does not move with time");
  for (const p of [undefined, null, 0, 1, -1, Number.NaN, "0.3"]) assert.equal(shipLook("falling", { p, reduced: true }).arc, null, `p=${String(p)}: no invented share`);
});

test("look: a waiting ship has a dashed ring at 0.85 alpha and no arrow; landed has none", () => {
  const w = shipLook("waiting", {});
  assert.deepEqual([w.ring, w.dashed, w.arrow, w.arc, w.alpha], [true, true, false, null, 0.85]);
  assert.equal(shipLook("landed", {}).dashed, false);
  assert.equal(shipLook("hovering", {}).ring, false, "an unknown state draws the picture only");
});

test("row: waiting ships are counted in words, and only when there are some", () => {
  const live = [item("landed", 1), item("falling", 2, { p: 0.5 }), item("waiting", 3), item("waiting", 4)];
  const row = buildTree({ mapKey: "HaggaBasin", live }).live.flatMap((l) => l.rows).find((r) => r.key === "live-ship");
  assert.deepEqual([row.n, row.landed, row.falling, row.waiting], [4, 1, 1, 2]);
  assert.equal(liveCountText(row).count, "1 landed · 1 falling · 2 waiting");
  assert.match(liveCountText(row).title, /2 waiting to land/);
  const none = buildTree({ mapKey: "HaggaBasin", live: [item("landed", 1)] }).live.flatMap((l) => l.rows).find((r) => r.key === "live-ship");
  assert.equal(liveCountText(none).count, "1 landed · 0 falling", "no waiting words without a waiting ship");
});

test("row: a ship in a state nobody knows is still a ship on the map, counted in the total, and never breaks the words", () => {
  const live = [item("landed", 1), item("hovering", 2)];
  const row = buildTree({ mapKey: "HaggaBasin", live }).live.flatMap((l) => l.rows).find((r) => r.key === "live-ship");
  assert.equal(row.n, 2);
  assert.equal(liveCountText(row).count, "1 landed · 0 falling");
});

test("prescience: a waiting ship has its row, 'Ship waiting to land', with its place and no time; unknown states have none", () => {
  const rows = prescienceRows({ nextCycleAt: null, now: NOW, items: [item("waiting", 1), item("hovering", 2), item("falling", 3)] });
  const w = rows.find((r) => r.key === "ship-l:f:ship:1");
  assert.ok(w);
  assert.equal(w.name, "Ship waiting to land");
  assert.equal(w.left, null);
  assert.ok(Number.isFinite(w.x) && Number.isFinite(w.y));
  assert.equal(rows.filter((r) => r.kind === "ship").length, 2);
});

test("the fake feed: only with --ship-extras does it send p and a waiting ship, and its p is always strictly between 0 and 1", async () => {
  const { feedSnap, feedSnapShipExtras, polarHeatRows } = await import("../scripts/map-fake-console.js");
  assert.deepEqual(polarHeatRows("HaggaBasin"), [], "the Heat Source rows are the Polar Sink's only");
  assert.ok(polarHeatRows("PolarCap_1").length > 0 && polarHeatRows("PolarCap_1").every((r) => r.type === "poi" && r.subtype === "HeatSource"));
  for (let at = 0; at < 120_000; at += 1000) {
    for (const o of feedSnap(at).objects) { assert.equal(Object.hasOwn(o, "p"), false); assert.notEqual(o.st, "waiting"); }
    const ships = feedSnapShipExtras(at).objects.filter((o) => o.k === "ship");
    assert.ok(ships.some((o) => o.st === "waiting") && ships.some((o) => o.st === "landed") && ships.some((o) => o.st === "falling" && o.p === undefined));
    for (const o of ships) if (o.p !== undefined) { assert.equal(o.st, "falling"); assert.ok(o.p > 0 && o.p < 1, String(o.p)); }
  }
});

test("store: a ship's p is kept from a snapshot and cleared when the next one has none (falling to landed)", async () => {
  const { createStore } = await import("../src/map/web/js/store.js");
  const listeners = new Map();
  class FakeEventSource { addEventListener(name, fn) { listeners.set(name, fn); } close() {} }
  const everything = { maps: [{ key: "HaggaBasin", label: "Hagga Basin", bounds: { minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 } }], pushHz: 2, historyMinutes: 60, rows: [], frames: [], events: [] };
  const store = createStore({ fetchImpl: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => everything }), EventSourceImpl: FakeEventSource, now: () => NOW });
  await store.loadConfig();
  await store.openMap("HaggaBasin");
  clearInterval(store.s.poll); clearInterval(store.s.framer);
  const snap = (objects) => listeners.get("snap")({ data: JSON.stringify({ t: NOW, serverT: NOW, objects, sources: [], live: true, feed: true }) });
  snap([{ i: "f:ship:a", k: "ship", c: "smallshipwreck", x: 1, y: 2, z: 0, st: "falling", e: 0, f: -1, p: 0.4 }]);
  assert.equal(store.s.live.get("f:ship:a").p, 0.4);
  snap([{ i: "f:ship:a", k: "ship", c: "smallshipwreck", x: 1, y: 2, z: 0, st: "landed", e: 0, f: -1 }]);
  assert.equal(Object.hasOwn(store.s.live.get("f:ship:a"), "p"), false, "a landed ship keeps no old progress");
});

test("the Ships row's own tooltip carries the counts, and its static title names all three states", async () => {
  const { readFileSync } = await import("node:fs");
  const panels = readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");
  assert.match(panels, /row\.title \? `\$\{row\.title\}\. \$\{liveWords\.title\}`/, "a live row's label tooltip is its description and then its counts");
  const { LIVE_LAYERS } = await import("../src/map/web/js/kinds.js");
  const row = LIVE_LAYERS.find((l) => l.key === "ships").rows[0];
  assert.match(row.title, /falling/); assert.match(row.title, /waiting/); assert.match(row.title, /landed/);
});

test("the Ships row's long count wraps under itself and leaves the row name room (seen in a browser: one letter a line)", async () => {
  const { readFileSync } = await import("node:fs");
  const panels = readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8");
  assert.match(panels, /class: `n\$\{.*parts.*\}`/s, "a count of several parts is marked");
  assert.match(css, /\.layers \.sub \.n\.parts \{[^}]*white-space: normal[^}]*max-width: 55%/);
  assert.match(css, /\.layers \.sub \.n\.parts \{[^}]*text-align: right/);
});

test("words: the hover says waiting for a waiting ship", () => {
  assert.equal(describeMark({ item: item("waiting", 1) }, "x").detail, "Fallen ships · waiting");
  assert.equal(describeMark({ item: item("hovering", 1) }, "x").detail, "Fallen ships");
});
