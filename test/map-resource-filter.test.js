// The per-map resource filter, end to end and for EVERY map (issues 62, 63): what the store serves, what it counts as dropped, and that a map with no
// usable frame is never emptied.
import test from "node:test";
import assert from "node:assert/strict";
import { createStaticStore, nodeVerdict } from "../src/map/staticStore.js";
import { STATIC_TYPES } from "../src/map/config.js";
import { MAPS } from "../src/map/catalog.js";
import { MAP_RESOURCES, insidePlayable, playableArea, resourceAllowed } from "../src/map/web/js/resources.js";

const TYPES = new Set(STATIC_TYPES);
const centre = (a) => ({ x: Math.round((a.minX + a.maxX) / 2), y: Math.round((a.minY + a.maxY) / 2) });
const areaOf = (key) => { const m = MAPS[key]; return playableArea(key, { minX: m.minX, maxX: m.maxX, minY: m.minY, maxY: m.maxY }); };

test("map keys: every map the filter knows is a map the server serves, and every served map has its list", () => {
  assert.ok(Object.keys(MAP_RESOURCES).length > 0);
  assert.ok(Object.keys(MAP_RESOURCES).every((k) => k in MAPS), "a typo in a map key would silently turn its filter off");
  assert.ok(Object.keys(MAPS).every((k) => k in MAP_RESOURCES), "a served map without a list would show every kind");
  for (const key of Object.keys(MAPS)) assert.ok(MAP_RESOURCES[key].length > 0 && new Set(MAP_RESOURCES[key]).size === MAP_RESOURCES[key].length, `${key}: no duplicates`);
});

test("every map: a node of a listed kind at the middle of its area is kept, one outside the area or of a kind the map lacks is dropped", () => {
  for (const key of Object.keys(MAPS)) {
    const area = areaOf(key);
    assert.ok(area && [area.minX, area.maxX, area.minY, area.maxY].every(Number.isFinite) && area.maxX > area.minX && area.maxY > area.minY, `${key} has a usable area`);
    const { x, y } = centre(area);
    assert.equal(insidePlayable(area, x, y), true, key);
    // a kind the map lists (as the Console names it) is kept at the middle
    const slug = MAP_RESOURCES[key].find((s) => ["azurite", "basalt", "magnetite", "scrapmetal"].includes(s));
    const row = (subtype, type, px, py) => ({ type, subtype, x: px, y: py });
    const sub = { azurite: ["ore", "CopperOre"], basalt: ["ore", "BasaltOre"], magnetite: ["ore", "IronOre"], scrapmetal: ["scrap", "ScrapMetalWreckage"] }[slug];
    assert.equal(nodeVerdict(key, row(sub[1], sub[0], x, y)), "ok", `${key} ${slug}`);
    assert.equal(nodeVerdict(key, row(sub[1], sub[0], area.maxX + 20000, y)), "outside", `${key} outside`);
    assert.equal(nodeVerdict(key, { type: "poi", subtype: "Cave", x: area.maxX + 20000, y }), "ok", `${key}: only nodes are judged`);
    // a kind some map has and this one lacks
    const lacking = [...new Set(Object.values(MAP_RESOURCES).flat())].find((s) => !MAP_RESOURCES[key].includes(s) && ["jasmium", "titanium", "stravidium"].includes(s));
    if (lacking) assert.equal(resourceAllowed(key, `res-${lacking}`), false, `${key} lacks ${lacking}`);
  }
});

test("fail safe: a map with no usable frame (missing side, not a number, empty) drops nothing", () => {
  for (const bounds of [undefined, null, {}, { minX: 0, maxX: 10 }, { minX: NaN, maxX: 10, minY: 0, maxY: 10 }, { minX: 10, maxX: 0, minY: 0, maxY: 10 }, { minX: 0, maxX: 10, minY: 5, maxY: 5 }, { minX: "a", maxX: 1, minY: 0, maxY: 1 }]) {
    const area = playableArea("SomeMap", bounds);
    assert.equal(area, null, JSON.stringify(bounds));
    assert.equal(insidePlayable(area, 1e9, -1e9), true, "kept");
  }
  assert.deepEqual(playableArea("HaggaBasin", { minX: -5, maxX: 5, minY: -5, maxY: 5 }), { minX: -5, maxX: 5, minY: -5, maxY: 5 });
  assert.equal(nodeVerdict("NoSuchMap", { type: "ore", subtype: "JasmiumOre", x: 1e12, y: 0 }), "ok", "a map the filter does not know");
});

function storeWith({ consoleRows, places, feed }) {
  const logs = [];
  const client = { async getJson(path) { return path === "/api/map/poi" ? { rows: consoleRows } : { rows: [] }; } };
  const resources = feed ? { due: () => false, ensure: async () => {}, peek: () => ({ state: "live", copy: { rows: feed, omitted: 0 } }) } : null;
  const store = createStaticStore({
    client, publicTypes: TYPES, places: () => places || {}, layout: () => null, resources,
    log: (event, fields) => logs.push({ event, ...fields })
  });
  return { store, logs };
}

test("store: nodes outside the map or of the wrong kind never reach the page, places files are held to the same rule, and the drops are counted per map and source", async () => {
  const dd = areaOf("DeepDesert");
  const c = centre(dd);
  const rows = [
    { id: "a", type: "ore", subtype: "BasaltOre", x: c.x, y: c.y },
    { id: "b", type: "ore", subtype: "BasaltOre", x: dd.maxX + 50000, y: c.y },
    { id: "c", type: "ore", subtype: "JasmiumOre", x: c.x, y: c.y },
    { id: "d", type: "poi", subtype: "Cave", x: dd.maxX + 50000, y: c.y }
  ];
  const places = { DeepDesert: [{ id: "pa", type: "ore", subtype: "BasaltOre", x: dd.minX - 90000, y: c.y }, { id: "pb", type: "poi", subtype: "Cave", x: dd.minX - 90000, y: c.y }] };
  const { store, logs } = storeWith({ consoleRows: rows, places });
  const data = await store.get("DeepDesert");
  assert.deepEqual(data.rows.map((r) => r.id).sort(), ["a", "d", "p-pb"]);
  const d = store.dropped();
  assert.deepEqual(d.DeepDesert.console, { outside: 1, kind: 1, kinds: { "res-basalt": 1, "res-jasmium": 1 } });
  assert.deepEqual(d.DeepDesert.places, { outside: 1, kind: 0, kinds: { "res-basalt": 1 } });
  assert.ok(logs.some((l) => l.event === "map.resources.dropped" && l.map === "DeepDesert" && l.source === "console" && l.outside === 1 && l.kind === 1));
  assert.ok(!JSON.stringify(logs).match(/"id"/), "no row or player data in the log");
  assert.equal(d.HaggaBasin, undefined, "a map nothing was dropped on has no entry");
});

test("store: the feed's list is held to the same rule and counted", async () => {
  const dd = areaOf("DeepDesert");
  const c = centre(dd);
  const feed = [
    { i: 1, t: "ore", s: "BasaltOre", x: c.x, y: c.y, z: 0, sp: 0 },
    { i: 2, t: "ore", s: "JasmiumOre", x: c.x, y: c.y, z: 0, sp: 0 },
    { i: 3, t: "ore", s: "TitaniumOre", x: dd.minX - 1, y: c.y, z: 0, sp: 0 }
  ];
  const { store } = storeWith({ consoleRows: [], feed });
  const data = await store.get("DeepDesert");
  assert.deepEqual(data.rows.map((r) => r.id).sort(), ["r1"]);
  assert.deepEqual(store.dropped().DeepDesert.feed, { outside: 1, kind: 1, kinds: { "res-jasmium": 1, "res-titanium": 1 } });
});

// #453: with the newer Hagga Basin picture drawn, its rectangle is the one nodes and plants are judged by. The strip between the two is at most 66 m wide.
const WIDE = { minX: -469392, maxX: 367792, minY: -469392, maxY: 367792 };

test("#453 a node and a plant in the strip the newer picture adds are shown when that picture is drawn, and not with the older one", async () => {
  const feed = [
    { i: 1, t: "ore", s: "BasaltOre", x: 360000, y: 0, z: 0, sp: 0 },
    { i: 2, t: "flora", s: "Primrose", x: 0, y: -460000, z: 0 }
  ];
  let frame = null;
  const store = createStaticStore({
    client: { async getJson() { return { rows: [] }; } }, publicTypes: TYPES, layout: () => null, frame: () => frame,
    resources: { due: () => false, ensure: async () => {}, peek: () => ({ state: "live", copy: { rows: feed, omitted: 0 } }) }
  });
  const old = await store.get("HaggaBasin");
  assert.deepEqual(old.rows.map((r) => r.id), [], "the older picture: as before");
  frame = WIDE;
  const wide = await store.get("HaggaBasin", { plants: "area" });
  assert.deepEqual(wide.rows.map((r) => r.id), ["r1"], "the same feed copy is judged again when the drawn picture changes");
  assert.equal(wide.plantsByArea.count, 1, "the plant in the strip is counted");
  assert.deepEqual(wide.plantsByArea.frame, WIDE, "the plants' cells are laid over the same rectangle");
  assert.equal(nodeVerdict("HaggaBasin", { type: "ore", subtype: "BasaltOre", x: 360000, y: 0 }), "outside");
  assert.equal(nodeVerdict("HaggaBasin", { type: "ore", subtype: "BasaltOre", x: 360000, y: 0 }, WIDE), "ok");
});

test("#533 the Console's rows are judged again when the drawn picture changes, without waiting for their next read", async () => {
  let frame = null; let reads = 0;
  const strip = { id: "c1", type: "ore", subtype: "BasaltOre", name: "BasaltOre", x: 360000, y: 0, z: 0 };
  const store = createStaticStore({ client: { async getJson(route) { reads += 1; return { rows: route === "/api/map/poi" ? [strip] : [] }; } }, publicTypes: TYPES, layout: () => null, frame: () => frame });
  assert.deepEqual((await store.get("HaggaBasin")).rows.map((r) => r.id), []);
  const asked = reads;
  frame = WIDE;
  assert.deepEqual((await store.get("HaggaBasin")).rows.map((r) => r.id), ["c1"]);
  frame = null;
  assert.deepEqual((await store.get("HaggaBasin")).rows.map((r) => r.id), []);
  assert.equal(reads, asked, "no read of the Console for it");
});
