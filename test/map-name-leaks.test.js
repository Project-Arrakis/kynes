// No internal id reaches the player's eyes (#86). Every string the page derives from a resource row, on each map's data, is checked against the internal ids
// that the tables hold (read from the tables, never typed here). The page's own text is placed by panels.js and main.js from these same strings, and a source
// check below keeps those two files from reading an internal field for display.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyStatic, shownName, tokensOf } from "../src/map/web/js/names.js";
import { buildTree, rankResults } from "../src/map/web/js/filters.js";
import { describeMark, stepText, summaryText } from "../src/map/web/js/describe.js";
import { MAP_RESOURCES, NODE_ALIASES, RESOURCE_INFO, RESOURCE_KEYS, cleanMarkerName, displayName, resourceSlug } from "../src/map/web/js/resources.js";
import { MARKER_NAMES } from "../src/map/web/js/markerNames.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// What each map's data holds (the live data of 2026-12-13, read by type and subtype). The Hagga Basin and the Deep Desert rows carry the subtype only; the Polar
// Sink's rows come from the Console with name = the internal subtype and a short subtypeLabel, exactly as served.
const BARE = {
  HaggaBasin: [["ore", "AzuriteOre"], ["ore", "BasaltOre"], ["ore", "BauxiteOre"], ["ore", "DolomiteOre"], ["ore", "ErythriteOre"], ["ore", "JasmiumOre"], ["ore", "MagnetiteOre"], ["ore", "RhyoliteOre"],
    ["scrap", "FuelCellWreckage"], ["scrap", "ScrapElectronics"], ["scrap", "ScrapMetal"], ["flora", "BrittleBush"], ["flora", "PrimroseField"], ["flora", "Saguaro"], ["flour_sand", null, "Flour Sand"]],
  DeepDesert: [["ore", "AzuriteOre"], ["ore", "BasaltOre"], ["ore", "BauxiteOre"], ["ore", "DolomiteOre"], ["ore", "ErythriteOre"], ["ore", "MagnetiteOre"], ["ore", "RhyoliteOre"], ["ore", "StravidiumOre"],
    ["ore", "TitaniumOre"], ["scrap", "FuelCellWreckage"], ["scrap", "ScrapElectronics"], ["scrap", "ScrapMetal"], ["flora", "BrittleBush"], ["flora", "Saguaro"], ["flour_sand", null, "Flour Sand"]]
};
const CONSOLE = [["ore", "AzuriteOre", "Copper"], ["ore", "AzuritePickup", "Copper"], ["ore", "BasaltOre", "Basalt"], ["ore", "ErythriteOre", "Erythrite"], ["ore", "GlacialIce", "Glacial Ice"],
  ["ore", "IrradiatedParts", "Irradiated Parts"], ["ore", "RhyoliteOre", "Granite"], ["ore", "RhyolitePickup", "Granite"], ["ore", "SalvagedPlastic", "Salvaged Plastic"], ["scrap", "FuelCellPart", "FuelCellPart"],
  ["scrap", "FuelCellWreckage", "FuelCellWreckage"], ["scrap", "ScrapMetalPart", "ScrapMetalPart"], ["scrap", "ScrapMetalWreckage", "ScrapMetalWreckage"], ["flora", "BrittleBush", "BrittleBush"],
  ["flora", "PrimroseField", "PrimroseField"]];
const rowsOf = (map) => (map === "PolarCap"
  ? CONSOLE.map(([type, sub, label], i) => ({ id: `p${i}`, type, subtype: sub, name: sub, subtypeLabel: label, x: i * 10, y: 0 }))
  : BARE[map].map(([type, sub, name], i) => ({ id: `b${i}`, type, ...(sub ? { subtype: sub } : {}), ...(name ? { name } : {}), x: i * 10, y: 0 })));
const MAPS = ["HaggaBasin", "DeepDesert", "PolarCap"];

// The internal ids, from the tables: every node type, every resource key, every alias, and the subtype of every row of the data above.
const subtypes = new Set(MAPS.flatMap((m) => rowsOf(m).flatMap((r) => [r.subtype, r.name, r.subtypeLabel])).filter((s) => s && /[a-z][A-Z]/.test(s)).map((s) => s.toLowerCase()));
const INTERNAL = new Set([...Object.keys(MARKER_NAMES).map((k) => k.toLowerCase()), ...RESOURCE_KEYS, ...Object.keys(RESOURCE_INFO), ...Object.keys(NODE_ALIASES), ...subtypes]);
// ...except the words the game's own names are made of ("basalt" is in Basalt Stone, "flour" in Flour Sand, "primrose" in Primrose Field).
const NAME_WORDS = new Set(Object.values(RESOURCE_INFO).flatMap((r) => r.name.toLowerCase().split(/[^a-z0-9]+/)));
const LEAKY = new Set([...INTERNAL].filter((k) => !NAME_WORDS.has(k)));

// A string leaks when one of its words is an internal id, or looks like one (CamelCase, an underscore, a "res-" key).
export function leaks(str) {
  const bad = [];
  if (/[a-z][A-Z]/.test(str)) bad.push("CamelCase");
  if (/_/.test(str)) bad.push("underscore");
  for (const w of String(str).toLowerCase().split(/[^a-z0-9]+/)) if (LEAKY.has(w)) bad.push(w);
  if (/\bres-/.test(str)) bad.push("res- key");
  return bad;
}

// Every string the page builds from an item, a group of items or a list of them.
function strings(map) {
  const out = [];
  const items = rowsOf(map).map(classifyStatic);
  for (const it of items) {
    out.push(["title", it.title], ["kindLabel", it.kindLabel], ["kind", it.kind], ["Name line", shownName(it)]);
    const d = describeMark({ item: it }, "around sector E4");
    out.push(["hover title", d.title], ["hover detail", d.detail], ["screen reader", d.spoken], ["step", stepText(0, 3, { item: it }, "around sector E4")]);
    const g = describeMark({ cluster: true, n: 7, sp: 0, sub: it.sub, label: it.kindLabel }, "around sector E4");
    out.push(["group title", g.title], ["group spoken", g.spoken]);
  }
  const tree = buildTree({ mapKey: map, items });
  for (const grp of tree.groups) {
    out.push(["group", grp.label], ["empty words", grp.emptyWords]);
    for (const r of grp.rows) out.push(["legend row", r.label], ["legend tip", r.tip || ""]);
  }
  out.push(["summary", summaryText({ places: items.length, kinds: tree.groups.length, top: items.slice(0, 3).map((i) => ({ label: i.kindLabel, n: 2 })) })]);
  return { out, items, tree };
}

test("no internal id on the page (86): not in any title, legend row, hover, card line or spoken text, on any of the three maps", () => {
  for (const map of MAPS) {
    const { out } = strings(map);
    assert.ok(out.length > 40, "a real amount of text was built");
    for (const [where, str] of out) assert.deepEqual(leaks(str), [], `${map} ${where}: "${str}" shows an internal id`);
  }
});

test("no internal id on the page (86): the detector catches what it should (the test is not blind)", () => {
  for (const bad of ["AzuriteOre", "azurite", "Saguaro", "saguaroseed", "ScrapMetalWreckage", "res-azurite", "rhyolite_ore", "Fuelcell", "brittlebush"]) assert.ok(leaks(bad).length > 0, bad);
  for (const good of ["Copper Ore", "Agave Seeds", "Granite Stone", "Iron Ore", "Carbon Ore", "Aluminum Ore", "Basalt Stone", "Salvaged Metal", "Fuel Cell", "Brittle Bush", "Flour Sand"]) assert.deepEqual(leaks(good), [], good);
  assert.ok(LEAKY.has("azurite") && LEAKY.has("rhyolite") && LEAKY.has("magnetite") && LEAKY.has("dolomite") && LEAKY.has("bauxite") && LEAKY.has("saguaro"), "the six ore keys and the plant key are on the list, read from the tables");
});

test("display names (86): the one function gives the game's name for a key, a node type, a feed subtype and a placeholder-prefixed marker name", () => {
  const WANT = { azurite: "Copper Ore", rhyolite: "Granite Stone", magnetite: "Iron Ore", dolomite: "Carbon Ore", bauxite: "Aluminum Ore", basalt: "Basalt Stone", saguaro: "Agave Seeds" };
  for (const [key, name] of Object.entries(WANT)) {
    assert.equal(displayName(key), name, key);
    assert.equal(displayName(`res-${key}`), name, `res-${key}`);
    assert.equal(resourceSlug(key), key);
  }
  for (const [type, name] of [["AzuriteOre", "Copper Ore"], ["AzuritePickup", "Copper Ore"], ["RhyoliteOre", "Granite Stone"], ["MagnetiteOre", "Iron Ore"], ["DolomiteOre", "Carbon Ore"], ["DolomiteRock", "Carbon Ore"],
    ["BauxiteOre", "Aluminum Ore"], ["SaguaroSeed", "Agave Seeds"], ["Saguaro", "Agave Seeds"], ["ScrapMetalWreckage", "Salvaged Metal"], ["ScrapElectronicsPart", "Salvaged Metal"], ["ImpureFuel", "Fuel Cell"]]) assert.equal(displayName(type), name, type);
  assert.equal(displayName("Nothing"), "", "not a resource: the caller tidies the name");
  assert.equal(cleanMarkerName("XX_Copper Ore"), "Copper Ore");
  // every resource marker type of the game's table has a display name
  for (const k of Object.keys(MARKER_NAMES)) assert.ok(displayName(k), `${k} has a display name`);
  for (const k of Object.keys(RESOURCE_INFO)) assert.equal(displayName(k), RESOURCE_INFO[k].name);
});

test("display names (86): Agave Seeds and the six ores are the legend rows and the titles for their keys, on every map that has them", () => {
  const WANT = { saguaro: "Agave Seeds", azurite: "Copper Ore", rhyolite: "Granite Stone", magnetite: "Iron Ore", dolomite: "Carbon Ore", bauxite: "Aluminum Ore" };
  for (const map of ["HaggaBasin", "DeepDesert"]) {
    const { items, tree } = strings(map);
    const labels = new Map(tree.groups.find((g) => g.key === "resource").rows.map((r) => [r.key, r.label]));
    for (const [key, name] of Object.entries(WANT)) {
      assert.equal(labels.get(`res-${key}`), name, `${map}: legend row res-${key}`);
      assert.ok(items.some((i) => i.kk === `res-${key}` && i.title === name), `${map}: a ${key} node is titled ${name}`);
    }
  }
  const polar = strings("PolarCap");
  const pl = new Map(polar.tree.groups.find((g) => g.key === "resource").rows.map((r) => [r.key, r.label]));
  assert.equal(pl.get("res-azurite"), "Copper Ore");
  assert.equal(pl.get("res-rhyolite"), "Granite Stone");
});

test("search (86): the display name finds it, so does the internal id, and the result shows the display name either way", () => {
  for (const map of MAPS) {
    const { items } = strings(map);
    const cands = items.map((item, i) => ({ item, x: i, y: 0 }));
    const find = (q) => rankResults({ cands, ref: { x: 0, y: 0 }, tokens: tokensOf(q), off: new Set() }).rows.map((r) => r.item);
    const cases = [["copper", "azurite", "Copper Ore"], ["granite", "rhyolite", "Granite Stone"], ["iron", "magnetite", "Iron Ore"], ["carbon", "dolomite", "Carbon Ore"], ["aluminum", "bauxite", "Aluminum Ore"], ["agave", "saguaro", "Agave Seeds"]];
    for (const [byName, byId, name] of cases) {
      const exists = items.some((i) => i.title.startsWith(name));
      if (!exists) continue; // this map has none of it
      for (const q of [byName, byId]) {
        const hits = find(q);
        assert.ok(hits.length > 0, `${map}: "${q}" finds ${name}`);
        for (const h of hits) assert.deepEqual(leaks(h.title), [], `${map}: "${q}" shows ${h.title}`);
        assert.ok(hits.some((h) => h.title.startsWith(name)), `${map}: "${q}" shows ${name}`);
      }
    }
  }
});

test("display names (86): the pages read only the display fields (title, kind label, shownName) for a resource: never the subtype, the internal name or the raw row", () => {
  for (const f of ["panels.js", "main.js", "describe.js", "filters.js", "cluster.js"]) {
    const src = text(`src/map/web/js/${f}`);
    assert.doesNotMatch(src, /\bitem\.(subtype|raw)\b|\.raw\.(subtype|name)\b/, `${f} reads an internal field of an item`);
  }
  // the card's "Name" line goes through shownName, which hides a resource node's internal name
  assert.match(text("src/map/web/js/panels.js"), /shownName\(item\)/);
  assert.equal(shownName(classifyStatic({ id: "1", type: "ore", subtype: "AzuriteOre", name: "AzuriteOre", x: 0, y: 0 })), "");
});

test("map data (86): every resource of a map's list has a display name, and no hand-typed list of names exists outside resources.js", () => {
  for (const [map, list] of Object.entries(MAP_RESOURCES)) for (const s of list) assert.ok(displayName(s), `${map}: ${s}`);
  for (const f of ["kinds.js", "names.js", "filters.js", "panels.js"]) {
    const src = text(`src/map/web/js/${f}`);
    for (const name of Object.values(RESOURCE_INFO).map((r) => r.name)) assert.ok(!src.includes(`"${name}"`), `${f} types the name "${name}" by hand; read it from resources.js`);
  }
});
