// A short page link (issue 69): the long list of hidden kinds is written as the few kinds that are shown, and every older link still reads.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { carryIntoOnly, decodeFilters, defaultState, encodeFilters, offFromOnly } from "../src/map/web/js/filters.js";
import { classifyStatic } from "../src/map/web/js/names.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const universe = [
  ...["cave", "sietch", "outpost", "camp", "ruin", "lab", "shipwreck", "tower", "village", "bridge", "pit", "arena", "shrine", "depot", "trader", "bunker", "mine", "dock"].map((k) => `poi-${k}`),
  ...["azurite", "basalt", "bauxite", "dolomite", "erythrite", "jasmium", "magnetite", "rhyolite", "stravidium", "titanium", "primrose", "brittlebush", "saguaro", "flour", "scrapmetal", "fuelcell"].map((k) => `res-${k}`),
  "spice-active", "spice-live", "spice-idle", "live-worm", "live-storm", "enemy-enemycamp", "intel-intel"
];
const params = (o) => (k) => o[k] ?? null;
const stateWith = (onKinds, opts = {}) => { const s = defaultState(); s.off = new Set(universe.filter((k) => !onKinds.includes(k))); Object.assign(s.opts, opts); return s; };

test("link: the default view is still f=d, and a few hidden kinds keep the readable hide= form", () => {
  assert.deepEqual(encodeFilters(defaultState(), universe), { f: "d" });
  const few = defaultState(); few.off.add("live-storm"); few.off.add("res-titanium");
  assert.deepEqual(encodeFilters(few, universe), { f: "c", hide: "live-storm,res-titanium" });
  assert.deepEqual(encodeFilters(few), { f: "c", hide: "live-storm,res-titanium" }, "no kinds known: the old form");
});

test("link: hiding most of a map is written as the few kinds shown (only=), far shorter, and reads back to the same off set", () => {
  const state = stateWith(["res-titanium", "live-worm", "poi-cave"], { labels: true });
  const long = new URLSearchParams(encodeFilters(state)).toString();
  const short = encodeFilters(state, universe);
  assert.ok(short.only && !short.hide && !short.show, JSON.stringify(short));
  assert.equal(short.only, "live-worm,poi-cave,res-titanium");
  assert.equal(short.opt, "labels");
  const shortText = new URLSearchParams(short).toString();
  assert.ok(shortText.length < long.length / 2, `${shortText.length} against ${long.length}`);
  const back = decodeFilters(params(short));
  assert.deepEqual([...back.only].sort(), ["live-worm", "poi-cave", "res-titanium"]);
  assert.equal(back.opts.labels, true);
  assert.deepEqual([...offFromOnly(back.only, universe)].sort(), [...state.off].sort());
});

test("link: nothing shown is only=-, and everything but the default off is the default link", () => {
  const none = stateWith([]);
  const e = encodeFilters(none, universe);
  assert.equal(e.only, "-");
  assert.equal(decodeFilters(params(e)).only.size, 0);
  assert.deepEqual([...offFromOnly(decodeFilters(params(e)).only, universe)].sort(), [...universe].sort());
});

test("link: a hidden kind the page does not list keeps the long form (nothing is lost), and spice-idle shown is kept", () => {
  const state = stateWith(["res-titanium"]);
  state.off.add("poi-something-unlisted");
  const e = encodeFilters(state, universe);
  assert.ok(e.hide && !e.only, "unknown hidden kind: literal form");
  const withIdle = stateWith(["res-titanium", "spice-idle"]);
  const s = encodeFilters(withIdle, universe);
  assert.ok(s.only.split(",").includes("spice-idle"));
  assert.ok(!offFromOnly(decodeFilters(params(s)).only, universe).has("spice-idle"));
});

test("link: every older form still reads exactly as before", () => {
  const old = decodeFilters(params({ f: "c", hide: "intel-intel,live-storm,res-titanium", show: "spice-idle", opt: "labels,nogrid" }));
  assert.deepEqual([...old.off].sort(), ["intel-intel", "live-storm", "res-titanium"]);
  assert.equal(old.opts.labels, true); assert.equal(old.opts.grid, false);
  assert.equal(old.only, undefined);
  assert.deepEqual([...decodeFilters(params({ f: "d" })).off], ["spice-idle"]);
  assert.equal(decodeFilters(params({})), null);
});

test("link: the page asks for the short form once its kinds are known, resolves it when the map has loaded, and writes it back unchanged while it waits", () => {
  assert.match(text("src/map/web/js/main.js"), /encodeFilters\(\{ off: view\.off, opts: view\.layers \}, view\.pendingOnly \|\| !store\.s\.loadedStaticOnce \? null : view\.allKinds\)/);
  assert.match(text("src/map/web/js/main.js"), /enc\.only = view\.pendingOnly\.size/);
  assert.match(text("src/map/web/js/panels.js"), /view\.pendingOnly && s\.loadedStaticOnce/);
  assert.match(text("src/map/web/js/panels.js"), /view\.allKinds = allKinds\(tree\)/);
});

test("link (review): the short form is not written before the map's kinds are all known, and an unresolved link never overwrites what the browser remembered", () => {
  const main = text("src/map/web/js/main.js");
  assert.match(main, /view\.pendingOnly \|\| !store\.s\.loadedStaticOnce \? null : view\.allKinds/, "no universe (long form) until the data has loaded");
  // the page's early universe is only the live and canonical kinds: writing only= from it would hide every other kind for the reader
  const early = ["live-worm", "live-storm", "spice-active", "spice-live", "spice-idle", "res-titanium", "res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite"];
  const s = defaultState(); s.off = new Set(["spice-idle", "res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite"]);
  assert.ok(encodeFilters(s, early).only, "with that early universe the short form would be chosen (the reason the page must not pass it)");
  assert.ok(!encodeFilters(s, null).only, "no universe: the long form");
  assert.match(text("src/map/web/js/panels.js"), /opening\.from === "link" && !view\.pendingOnly\) saveRemembered/);
});

test("link (review): an only= with no valid kind is ignored, only '-' means none", () => {
  assert.equal(decodeFilters(params({ f: "c", only: "Foo" })).only, undefined);
  assert.equal(decodeFilters(params({ f: "c", only: ",,,%" })).only, undefined);
  assert.equal(decodeFilters(params({ f: "c", only: "-" })).only.size, 0);
  assert.deepEqual([...decodeFilters(params({ f: "c", only: "live-worm,Foo" })).only], ["live-worm"]);
});

test("Trial of Aql (review): the caves and Sietch Ta'lab file under the one Trial of Aql row, a plain Sietch does not", () => {
  const kk = (subtype) => classifyStatic({ type: "poi", id: 1, subtype, x: 0, y: 0 }).kk;
  assert.equal(kk("AqlTrialCave"), "poi-aql");
  assert.equal(kk("AqlSietchTalab"), "poi-aql");
  assert.equal(kk("AqlAltar"), "poi-aql", "the prefix, so the other Aql places share it");
  assert.notEqual(kk("Sietch"), "poi-aql");
  assert.equal(classifyStatic({ type: "poi", id: 1, subtype: "AqlTrialCave", x: 0, y: 0 }).kindLabel, "Trial of Aql");
  assert.equal(classifyStatic({ type: "poi", id: 2, subtype: "AqlSietchTalab", x: 0, y: 0 }).kindLabel, "Trial of Aql");
});

test("link (review): a kind the reader's map has and the link does not name is off; a shown default-off kind survives; an unnamed one stays off", () => {
  const mapKinds = ["poi-cave", "poi-newkind", "res-titanium", "spice-idle", "spice-active", "live-worm"]; // "poi-newkind" is not in the sharer's list
  const named = new Set(["poi-cave", "spice-idle", "live-worm"]);
  const off = offFromOnly(named, mapKinds);
  assert.deepEqual([...off].sort(), ["poi-newkind", "res-titanium", "spice-active"], "unnamed kinds are off, including one the sharer never saw");
  assert.ok(!off.has("spice-idle"), "a default-off kind that the link shows is on");
  assert.ok(offFromOnly(new Set(["poi-cave"]), mapKinds).has("spice-idle"), "a default-off kind the link does not name stays off");
  // and the sharer's own side: a shown default-off kind is written, so it survives the trip
  const sharer = defaultState(); sharer.off = new Set(universe.filter((k) => !["poi-cave", "spice-idle", "live-worm"].includes(k)));
  assert.ok(encodeFilters(sharer, universe).only.split(",").includes("spice-idle"));
});

test("link (review): a switch flipped while the short link waits is kept when the map's kinds arrive", () => {
  const only = new Set(["poi-cave", "live-worm"]);
  const base = new Set(["spice-idle"]);                       // what the waiting page showed: the default
  const afterTurnOffCave = carryIntoOnly(only, base, new Set(["spice-idle", "poi-cave"]));
  assert.deepEqual([...afterTurnOffCave].sort(), ["live-worm"]);
  const afterTurnOnIdle = carryIntoOnly(only, base, new Set());
  assert.deepEqual([...afterTurnOnIdle].sort(), ["live-worm", "poi-cave", "spice-idle"]);
  const mapKinds = ["poi-cave", "live-worm", "res-titanium", "spice-idle"];
  assert.ok(offFromOnly(afterTurnOffCave, mapKinds).has("poi-cave"), "the turned-off kind is still off after resolving");
  assert.ok(!offFromOnly(afterTurnOnIdle, mapKinds).has("spice-idle"), "the turned-on kind is still on");
  assert.deepEqual([...carryIntoOnly(only, base, base)].sort(), ["live-worm", "poi-cave"], "no change, no difference");
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /if \(view\.pendingOnly\) carryIntoPending\(\);/);
  assert.match(panels, /view\.allKinds = null; \/\/ the previous map's kinds/);
  assert.match(panels, /view\.pendingOnly = null; \/\/ a saved set the visitor picks replaces the link's list/);
});
