import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { classifyLive, classifyStatic } from "../src/map/web/js/names.js";
import { BETA_HIDDEN, CANONICAL, DEFAULT_OFF, EMPTY_WORDS, GROUPS, KIND_KEY, LIVE_LAYERS, staticKind } from "../src/map/web/js/kinds.js";
import {
  OPT_DEFAULTS, allKinds, buildTree, decodeFilters, defaultState, encodeFilters, hideAll, itemShown, loadRemembered, loadSets, openingState,
  copySetToMaps, rankResults, saveRemembered, saveSets, shownText, shownTitle, showAll, stateOfSet, switchState, toggleKeys, withSet, withoutSet
} from "../src/map/web/js/filters.js";

const text = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

const row = (type, subtype, id, x = 0, y = 0) => ({ id, type, subtype, name: subtype, x, y, z: 0, map: "HaggaBasin" });
const stat = (...a) => classifyStatic(row(...a));
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), dump: m }; };

// ---- kinds and groups ----------------------------------------------------------------------------------------------
test("kinds: places land in the reference map's groups, ores by material, spice by state", () => {
  const cases = [
    [stat("ore", "AzuriteOre", 1), "res-azurite", "resource", "Copper Ore"],
    [stat("ore", "AzuritePickup", 2), "res-azurite", "resource", "Copper Ore"],
    [stat("ore", "DolomiteRock", 3), "res-dolomite", "resource", "Carbon Ore"],
    [stat("scrap", "ScrapMetalWreckage", 4), "res-scrapmetal", "resource", "Salvaged Metal"],
    [stat("scrap", "FuelCellWreckage", 5), "res-fuelcell", "resource", "Fuel Cell"],
    [stat("flora", "SaguaroSeed", 6), "res-saguaro", "resource", "Agave Seeds"],
    [stat("flour_sand", "FlourSand", 7), "res-flour", "resource", "Flour Sand"],
    [stat("spice", "Large", 8), "spice-idle", "spice", "Idle spice fields"],
    [stat("spice_active", "Large", 9), "spice-active", "spice", "Active blows"],
    [stat("poi", "Cave", 10), "poi-cave", "poi", null],
    [stat("trainer", "TrainerMentat", 11), "trainer-trainermentat", "trainer", null],
    [stat("house_representative", "HouseRepresentativeWayku", 12), "rep-houserepresentativewayku", "rep", null],
    [stat("fortress", "AtreidesFortress", 13), "enemy-atreidesfortress", "enemy", null],
    [stat("enemy", "EnemyCamp", 14), "enemy-enemycamp", "enemy", null],
    [stat("hazard", "Hazard_Quicksand", 15), "hazard-hazardquicksand", "hazard", null],
    [stat("poi", "TradingPost", 16), "trade-tradingpost", "trade", null],
    [stat("poi", "ExplorationPointOfInterest", 17), "obj-explorationpointofinterest", "objective", null]
  ];
  for (const [item, kk, group, label] of cases) {
    assert.equal(item.kk, kk, item.title);
    assert.equal(item.group, group, item.title);
    if (label) assert.equal(item.kindLabel, label);
    assert.match(item.kk, KIND_KEY, "a kind key may travel in a link");
  }
});

test("kinds: live objects map to the beta's rows only; people and vehicles have none", () => {
  const live = (k, c = "") => classifyLive({ i: `x:${k}`, k, c, x: 0, y: 0, z: 0 });
  assert.equal(live("worm").kk, "live-worm");
  assert.equal(live("breach").kk, "live-worm");
  assert.equal(live("storm").kk, "live-storm");
  assert.equal(live("coriolis").kk, "live-storm");
  assert.equal(live("field", "large").kk, "spice-live");
  for (const k of ["npc", "civilian", "vehicle", "player"]) { assert.ok(BETA_HIDDEN.has(k)); assert.equal(live(k).kk, null); }
  assert.equal(live("ship", "smallshipwreck").kk, "live-ship");
  assert.deepEqual(LIVE_LAYERS.map((l) => l.label), ["Creatures", "Weather", "Ships"]);
  assert.deepEqual(LIVE_LAYERS.flatMap((l) => l.rows.map((r) => r.label)), ["Sandworms", "Sandstorms", "Fallen ship"]);
  const all = JSON.stringify(LIVE_LAYERS) + JSON.stringify(GROUPS);
  assert.ok(!/vehicle|treasure|player base/i.test(all), "nothing outside the beta is offered");
});

test("kinds: idle spice fields are off to start with; active blows and live fields are on", () => {
  assert.deepEqual([...DEFAULT_OFF], ["spice-idle"]);
  assert.deepEqual(CANONICAL.spice.map((r) => r[1]), ["Spice field (large)", "Spice field (medium)", "Spice field (small)", "Inactive fields"]);
  const s = defaultState();
  assert.ok(s.off.has("spice-idle") && !s.off.has("spice-active") && !s.off.has("spice-live"));
  const idle = stat("spice", "Large", 1); const active = stat("spice_active", "Large", 2);
  assert.equal(itemShown(idle, s.off, []), false);
  assert.equal(itemShown(active, s.off, []), true);
  const field = Object.assign(classifyLive({ i: "f:1", k: "field", c: "large", x: 0, y: 0, z: 0 }), { st: "pre" });
  assert.equal(itemShown(field, s.off, []), true);
});

// ---- the tree and its counts ------------------------------------------------------------------------------------------------
test("tree: Resources lists every material with nothing discovered, and says so instead of reading as zero", () => {
  const tree = buildTree({ items: [stat("poi", "Cave", 1), stat("poi", "Cave", 2)], live: [], off: new Set(DEFAULT_OFF) });
  const res = tree.groups.find((g) => g.key === "resource");
  assert.ok(res, "the group is there with no resources at all");
  assert.ok(res.rows.length >= 16);
  assert.ok(res.rows.every((r) => r.n === 0));
  assert.equal(res.emptyWords, "none discovered this cycle");
  assert.equal(EMPTY_WORDS.resource, "none discovered this cycle");
  for (const r of res.rows) assert.equal(shownText(r.v, r.n, res.emptyWords), "none discovered this cycle");
  const labels = res.rows.map((r) => r.label);
  assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })), "rows are alphabetical");
  const poi = tree.groups.find((g) => g.key === "poi");
  assert.equal(poi.n, 2);
});

test("tree: a count never reads 0 / 0; a partial count says what the second number is", () => {
  assert.equal(shownText(0, 0), "none");
  assert.equal(shownText(0, 0, "none discovered this cycle"), "none discovered this cycle");
  assert.equal(shownText(5, 5), "5");
  assert.equal(shownText(2, 5), "2 of 5 shown");
  assert.equal(shownText(0, 5), "0 of 5 shown");
  assert.match(shownTitle(2, 5), /2 of 5 shown/);
  assert.ok(!/0 \/ 0/.test(shownText(0, 0)));
  const src = text("src/map/web/js/panels.js");
  assert.ok(!/\$\{[^}]*\}\s*\/\s*\$\{/.test(src), "the panel never writes a bare a / b count");
});

test("tree: counts follow the switches, groups sum their rows, live rows count what the server reports", () => {
  const items = [stat("ore", "AzuriteOre", 1), stat("ore", "AzuritePickup", 2), stat("ore", "BasaltOre", 3), stat("spice", "Large", 4), stat("spice_active", "Large", 5)];
  const live = [classifyLive({ i: "w:1", k: "worm", x: 0, y: 0, z: 0 }), classifyLive({ i: "w:2", k: "worm", x: 0, y: 0, z: 0 }), classifyLive({ i: "s:1", k: "storm", x: 0, y: 0, z: 0 }),
    Object.assign(classifyLive({ i: "f:1", k: "field", c: "large", x: 0, y: 0, z: 0 }), { st: "pre" }), Object.assign(classifyLive({ i: "f:2", k: "field", c: "large", x: 0, y: 0, z: 0 }), { st: "post" })];
  const off = new Set([...DEFAULT_OFF, "res-basalt"]);
  const tree = buildTree({ items, live, off });
  const res = tree.groups.find((g) => g.key === "resource");
  assert.equal(res.n, 3); assert.equal(res.v, 2);
  assert.equal(shownText(res.v, res.n), "2 of 3 shown");
  const azurite = res.rows.find((r) => r.key === "res-azurite");
  assert.equal(azurite.n, 2);
  const spice = tree.groups.find((g) => g.key === "spice");
  assert.equal(spice.rows.find((r) => r.key === "spice-idle").v, 0, "idle fields are off");
  const large = spice.rows.find((r) => r.key === "spice-large");
  assert.equal(large.n, 3, "an idle field, an active one and the bubbling one; a settled field is not counted");
  assert.equal(large.v, 2, "the idle one waits for Inactive fields");
  assert.equal(tree.live[0].rows[0].n, 2);
  assert.equal(tree.live[1].rows[0].n, 1);
});

test("switches: a group switch is half on when some kinds are off, and a click on it turns them all on", () => {
  const keys = ["a", "b", "c"];
  assert.equal(switchState(keys, new Set()), "on");
  assert.equal(switchState(keys, new Set(["b"])), "mixed");
  assert.equal(switchState(keys, new Set(keys)), "off");
  assert.deepEqual([...toggleKeys(keys, new Set(["b"]))], []);
  assert.deepEqual([...toggleKeys(keys, new Set(keys))], []);
  assert.deepEqual([...toggleKeys(keys, new Set())].sort(), keys);
});

test("Show all and Hide all cover every listed kind and leave the rest alone", () => {
  const tree = buildTree({ items: [stat("poi", "Cave", 1)], live: [], off: new Set() });
  const kinds = allKinds(tree);
  assert.ok(kinds.includes("live-worm") && kinds.includes("live-storm") && kinds.includes("spice-idle") && kinds.includes("poi-cave"));
  const hidden = hideAll(new Set(["legacy-kind"]), tree);
  assert.ok(kinds.every((k) => hidden.has(k)) && hidden.has("legacy-kind"));
  const shown = showAll(hidden, tree);
  assert.ok(kinds.every((k) => !shown.has(k)) && shown.has("legacy-kind"));
});

// ---- the search --------------------------------------------------------------------------------------------------------------------
test("search: nearest first, switched-off kinds last, capped with the rest counted", () => {
  const items = [];
  for (let i = 0; i < 50; i += 1) items.push({ ...stat("poi", "Cave", i, i * 1000, 0), x: i * 1000, y: 0 });
  const far = { ...stat("poi", "Cave", 99, 900000, 0), x: 900000, y: 0 };
  const off = { ...stat("poi", "Sietch", 100, 10, 0), x: 10, y: 0, hay: `${stat("poi", "Sietch", 1).hay} cave` };
  const cands = [...items, far, off].map((item) => ({ item, x: item.x, y: item.y }));
  const r = rankResults({ cands, ref: { x: 0, y: 0 }, tokens: ["cave"], off: new Set(["poi-sietch"]), cap: 40 });
  assert.equal(r.rows.length, 40);
  assert.equal(r.total, 52);
  assert.equal(r.more, 12);
  assert.equal(r.offCount, 1);
  assert.equal(r.rows[0].d, 0);
  assert.ok(r.rows.every((x, i, a) => i === 0 || a[i - 1].on === false || x.on === true));
  assert.ok(r.rows.slice(0, 39).every((x) => x.on), "the switched-off one is after every shown one");
  const all = rankResults({ cands, ref: { x: 0, y: 0 }, tokens: ["cave"], off: new Set(["poi-sietch"]), cap: 100 });
  assert.equal(all.rows.at(-1).on, false);
  assert.equal(all.rows.at(-1).item.kk, "poi-sietch");
});

test("search: every word must match, and what is typed also decides what the map draws", () => {
  const cave = stat("poi", "Cave", 1);
  assert.equal(itemShown(cave, new Set(), ["cave"]), true);
  assert.equal(itemShown(cave, new Set(), ["sietch"]), false);
  assert.equal(itemShown(cave, new Set(["poi-cave"]), ["cave"]), false, "a switched-off kind stays off until it is switched on");
  const none = rankResults({ cands: [{ item: cave, x: 0, y: 0 }], ref: { x: 0, y: 0 }, tokens: ["nothingmatches"], off: new Set() });
  assert.equal(none.total, 0);
});

// ---- the page link -------------------------------------------------------------------------------------------------------------------
const paramsOf = (obj) => new URLSearchParams(obj);
test("link: the default view is `f=d`; a changed view carries only what differs", () => {
  assert.deepEqual(encodeFilters(defaultState()), { f: "d" });
  const s = defaultState();
  s.off.add("res-basalt"); s.off.add("live-storm"); s.off.delete("spice-idle");
  s.opts.grid = false; s.opts.hover = true;
  const enc = encodeFilters(s);
  assert.equal(enc.f, "c");
  assert.equal(enc.hide, "live-storm,res-basalt");
  assert.equal(enc.show, "spice-idle");
  assert.equal(enc.opt, "nogrid,hover");
  const back = decodeFilters((k) => paramsOf(enc).get(k));
  assert.deepEqual([...back.off].sort(), [...s.off].sort());
  assert.deepEqual(back.opts, s.opts);
});

test("link: no filter parameters means no state; junk is dropped; nothing but kinds and display options travels", () => {
  assert.equal(decodeFilters(() => null), null);
  assert.equal(decodeFilters((k) => (k === "hide" ? "res-basalt" : null)), null, "needs f=c or f=d");
  const junk = decodeFilters((k) => ({ f: "c", hide: "ok-kind,<script>,../x,UPPER,ok_2,", show: "nope,spice-idle", opt: "nogrid,bogus,nohover,hover" })[k] ?? null);
  assert.deepEqual([...junk.off].sort(), ["ok-kind", "ok_2"]);
  assert.equal(junk.opts.grid, false);
  assert.equal(junk.opts.hover, true);
  const many = decodeFilters((k) => (k === "f" ? "c" : k === "hide" ? Array.from({ length: 1000 }, (_, i) => `k${i}`).join(",") : null));
  assert.ok(many.off.size <= 205);
  const s = defaultState(); s.off.add("res-basalt");
  assert.ok(Object.keys(encodeFilters(s)).every((k) => ["f", "hide", "show", "opt"].includes(k)));
  const page = text("src/map/web/js/main.js");
  assert.match(page, /encodeFilters\(\{ off: view\.off, opts: view\.layers \}, view\.pendingOnly \|\| !store\.s\.loadedStaticOnce \? null : view\.allKinds\)/);
  assert.ok(!/p\.set\("(steam|name|owner|player)/i.test(page));
});

test("link: the page link wins over a default saved filter, which wins over what the browser remembered", () => {
  const link = { off: new Set(["a"]), opts: { ...OPT_DEFAULTS } };
  const remembered = { off: new Set(["b"]), opts: { ...OPT_DEFAULTS }, open: null };
  const sets = { list: [{ name: "Mine", off: ["c"], opts: { ...OPT_DEFAULTS, trails: false } }], def: "Mine" };
  assert.equal(openingState({ link, sets, remembered }).from, "link");
  const d = openingState({ link: null, sets, remembered });
  assert.equal(d.from, "default");
  assert.deepEqual([...d.state.off], ["c"]);
  assert.equal(d.state.opts.trails, false);
  const r = openingState({ link: null, sets: { list: [], def: null }, remembered });
  assert.equal(r.from, "remembered");
  assert.deepEqual([...r.state.off], ["b"]);
  const none = openingState({ link: null, sets: { list: [], def: null }, remembered: null });
  assert.deepEqual([...none.state.off], DEFAULT_OFF);
});

// ---- what the browser remembers, per map --------------------------------------------------------------------------------------------------
test("memory: filters and saved sets are kept per map, and bad stored values are ignored", () => {
  const st = memoryStorage();
  const state = { off: new Set(["res-basalt"]), opts: { ...OPT_DEFAULTS, grid: false } };
  saveRemembered(st, "HaggaBasin", state, new Set(["live", "bogus"]));
  const back = loadRemembered(st, "HaggaBasin");
  assert.deepEqual([...back.off], ["res-basalt"]);
  assert.equal(back.opts.grid, false);
  assert.deepEqual(back.open, ["live"]);
  assert.equal(loadRemembered(st, "DeepDesert"), null, "another map has its own");
  assert.equal(loadRemembered(st, "../x"), null);
  st.setItem("kynes.filter.v1.PolarCap_1", "{not json");
  assert.equal(loadRemembered(st, "PolarCap_1"), null);
  st.setItem("kynes.filter.v1.PolarCap_1", JSON.stringify({ off: ["<b>", "ok"], opts: { grid: "yes", trails: false } }));
  const clean = loadRemembered(st, "PolarCap_1");
  assert.deepEqual([...clean.off], ["ok"]);
  assert.equal(clean.opts.grid, true);
  assert.equal(clean.opts.trails, false);

  let sets = loadSets(st, "HaggaBasin");
  assert.deepEqual(sets, { list: [], def: null });
  sets = withSet(sets, "Spice only", state);
  sets = withSet(sets, "  ", state);
  assert.equal(sets.list.length, 1);
  saveSets(st, "HaggaBasin", { ...sets, def: "Spice only" });
  assert.equal(loadSets(st, "HaggaBasin").def, "Spice only");
  assert.deepEqual(loadSets(st, "DeepDesert"), { list: [], def: null });
  assert.deepEqual([...stateOfSet(loadSets(st, "HaggaBasin").list[0]).off], ["res-basalt"]);
  assert.deepEqual(withoutSet({ list: sets.list, def: "Spice only" }, "Spice only"), { list: [], def: null });
  for (let i = 0; i < 20; i += 1) sets = withSet(sets, `s${i}`, state);
  assert.equal(sets.list.length, 12);
});

// The icon registry, its files and its paint are tested in map-icons.test.js.

// ---- the page ---------------------------------------------------------------------------------------------------------------------------
test("page: the left panel has the reference map's structure and wording", () => {
  const html = text("src/map/web/index.html");
  assert.match(html, /placeholder="Find a known place…"/);
  for (const id of ["show-all", "hide-all", "layers", "display-fold", "sets-fold", "atlas-tab", "search-note", "fcount"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /Show all/); assert.match(html, /Hide all/);
  assert.match(html, />Map display</); assert.match(html, />Saved filters</);
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /Live layers/);
  assert.match(panels, /Show storm area/);
  assert.match(panels, /\(off\)/);
  assert.match(panels, /\+\$\{r\.more\} more/);
  assert.ok(!/Fallen ships?/i.test(panels), "the fallen-ship row is the Ships layer's one row in kinds.js, not a row of its own in the panel");
  assert.equal((text("src/map/web/js/kinds.js").match(/Fallen ship/g) || []).length, 1, "one Fallen ship row: the feed carries ships now (falling or landed)");
  assert.equal(GROUPS[0].label, "Points of interest");
  assert.deepEqual(GROUPS.map((g) => g.label).filter((l) => ["Spice", "Resources", "Enemy bases", "Representatives", "Trainers", "Trade & travel", "Hazards", "Other"].includes(l)), ["Spice", "Resources", "Enemy bases", "Representatives", "Trainers", "Trade & travel", "Hazards", "Other"]);
});

test("page: storms are a cloud over the server's radius, behind one switch under Weather", () => {
  const render = text("src/map/web/js/render.js");
  assert.match(render, /stormRadiusUu/);
  assert.match(render, /view\.layers\.stormArea === false/);
  assert.match(render, /createStormCloud/);
  assert.equal(OPT_DEFAULTS.stormArea, true);
});

test("page: the filter panel is a module of its own with no DOM and no network", () => {
  for (const f of ["filters.js", "kinds.js"]) {
    const src = text(`src/map/web/js/${f}`);
    assert.ok(!/document\.|window\.|fetch\(|localStorage\./.test(src), `${f} touches the page`);
  }
  assert.ok(staticKind("ore", "azurite", "x").key.startsWith("res-"));
});

// ---- copy a saved filter to other maps (#302) -----------------------------------------------------------------------------------
test("copySetToMaps: the named filter lands under the same name on each chosen map, the source and other filters are untouched", () => {
  const st = new Map();
  const store = { getItem: (k) => (st.has(k) ? st.get(k) : null), setItem: (k, v) => st.set(k, String(v)), removeItem: (k) => st.delete(k) };
  const state = { off: new Set(["res-basalt", "poi-cave"]), opts: { ...OPT_DEFAULTS, grid: false, labels: true } };
  saveSets(store, "HaggaBasin", { list: withSet({ list: [], def: null }, "Mine", state).list, def: "Mine" });
  saveSets(store, "DeepDesert", { list: withSet({ list: [], def: null }, "Other", defaultState()).list, def: "Other" });
  const done = copySetToMaps(store, "HaggaBasin", "Mine", ["DeepDesert", "PolarCap", "HaggaBasin", "../x", "DeepDesert"]);
  assert.deepEqual(done, ["DeepDesert", "PolarCap"], "the source map, a bad key and a repeat are not written");
  const dd = loadSets(store, "DeepDesert");
  assert.deepEqual(dd.list.map((x) => x.name), ["Other", "Mine"], "the target's own filter stays");
  assert.equal(dd.def, "Other", "a target's default stays as it was");
  const copy = dd.list.find((x) => x.name === "Mine");
  assert.deepEqual([...copy.off].sort(), ["poi-cave", "res-basalt"]);
  assert.equal(copy.opts.grid, false); assert.equal(copy.opts.labels, true);
  assert.equal(loadSets(store, "PolarCap").list[0].name, "Mine");
  assert.equal(loadSets(store, "HaggaBasin").list.length, 1, "the source is not changed");
  assert.equal(loadSets(store, "HaggaBasin").def, "Mine");
});

test("copySetToMaps: a filter of that name on the target is replaced, the newest twelve are kept, an unknown name writes nothing", () => {
  const st = new Map();
  const store = { getItem: (k) => (st.has(k) ? st.get(k) : null), setItem: (k, v) => st.set(k, String(v)), removeItem: (k) => st.delete(k) };
  const a = { off: new Set(["a-1"]), opts: { ...OPT_DEFAULTS } }; const b = { off: new Set(["b-2"]), opts: { ...OPT_DEFAULTS } };
  saveSets(store, "HaggaBasin", withSet({ list: [], def: null }, "Mine", a));
  let target = { list: [], def: null };
  for (let i = 0; i < 12; i += 1) target = withSet(target, `t${i}`, b);
  target = withSet(target, "Mine", b);
  saveSets(store, "DeepDesert", target);
  copySetToMaps(store, "HaggaBasin", "Mine", ["DeepDesert"]);
  const dd = loadSets(store, "DeepDesert");
  assert.equal(dd.list.length, 12, "never more than twelve");
  assert.equal(dd.list.filter((x) => x.name === "Mine").length, 1, "replaced, not doubled");
  assert.deepEqual([...stateOfSet(dd.list.find((x) => x.name === "Mine")).off], ["a-1"], "the copy carries the source's kinds");
  const before = st.get("kynes.sets.v1.PolarCap");
  assert.deepEqual(copySetToMaps(store, "HaggaBasin", "No such", ["PolarCap"]), []);
  assert.deepEqual(copySetToMaps(null, "HaggaBasin", "Mine", ["PolarCap"]), []);
  assert.equal(st.get("kynes.sets.v1.PolarCap"), before, "nothing written");
});
