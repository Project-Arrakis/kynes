// The Polar Sink's legend (issues 82 and 83): no Spice group on a map without spice, and its ice, Salvaged Plastic and Irradiated Parts have rows of their own.
import test from "node:test";
import assert from "node:assert/strict";
import { buildTree } from "../src/map/web/js/filters.js";
import { classifyStatic } from "../src/map/web/js/names.js";
import { oreSlug, staticKind } from "../src/map/web/js/kinds.js";
import { MAP_RESOURCES, MAP_HAS_SPICE, RESOURCE_INFO } from "../src/map/web/js/resources.js";
import { nodeVerdict } from "../src/map/staticStore.js";
import { MAPS } from "../src/map/catalog.js";
import { PLAIN_KINDS, hasIcon } from "../src/map/web/js/icons.js";

// One sample node per resource: the legend lists what a map's data has, so a test gives it data.
const SAMPLE = { azurite: ["ore", "AzuriteOre"], basalt: ["ore", "BasaltOre"], bauxite: ["ore", "BauxiteOre"], dolomite: ["ore", "DolomiteOre"], erythrite: ["ore", "ErythriteOre"], jasmium: ["ore", "JasmiumOre"], magnetite: ["ore", "MagnetiteOre"], rhyolite: ["ore", "RhyoliteOre"], stravidium: ["ore", "StravidiumOre"], titanium: ["ore", "TitaniumOre"], glacialice: ["ore", "GlacialIce"], scrapmetal: ["scrap", "ScrapMetal"], fuelcell: ["scrap", "FuelCellWreckage"], salvagedplastic: ["scrap", "SalvagedPlastic"], irradiatedparts: ["scrap", "IrradiatedParts"], primrose: ["flora", "PrimroseField"], brittlebush: ["flora", "BrittleBush"], saguaro: ["flora", "Saguaro"], flour: ["flour_sand", null, "Flour Sand"] };
const itemsFor = (list) => list.map((s, i) => classifyStatic({ id: `s${i}`, type: SAMPLE[s][0], ...(SAMPLE[s][1] ? { subtype: SAMPLE[s][1] } : {}), ...(SAMPLE[s][2] ? { name: SAMPLE[s][2] } : {}), x: 0, y: 0 }));
const group = (tree, key) => tree.groups.find((g) => g.key === key);
const ore = (subtype, extra = {}) => classifyStatic({ id: subtype, type: "ore", subtype, x: 0, y: 0, ...extra });

test("legend (82): the Polar Sink has no Spice group; Hagga Basin and the Deep Desert keep theirs; no map named keeps everything", () => {
  assert.equal(group(buildTree({ mapKey: "PolarCap" }), "spice"), undefined);
  for (const key of ["HaggaBasin", "DeepDesert"]) {
    const spice = group(buildTree({ mapKey: key }), "spice");
    assert.deepEqual(spice.rows.map((r) => r.key).sort(), ["spice-idle", "spice-large", "spice-medium", "spice-small"], key);
    assert.equal(spice.emptyWords, "none right now", "the wording for a map where spice is possible but empty");
  }
  assert.ok(group(buildTree({}), "spice"), "no map named: the full list");
  assert.ok(group(buildTree({ mapKey: "SomeNewMap" }), "spice"), "a map the page does not know keeps the Spice group");
  // every served map is decided
  for (const key of Object.keys(MAPS)) assert.equal(typeof MAP_HAS_SPICE[key], "boolean", `${key} has a spice decision`);
  // a spice field that does appear on a map without spice would still be listed (it is data, never hidden)
  const odd = { uid: "s1", kk: "spice-idle", group: "spice", kindLabel: "Idle spice fields", cat: "spice", x: 0, y: 0 };
  assert.equal(group(buildTree({ mapKey: "PolarCap", items: [odd] }), "spice").n, 1);
});

test("legend (83): Glacial Ice, Salvaged Plastic and Irradiated Parts have their own rows on the Polar Sink, named as the game names them", () => {
  const rows = group(buildTree({ mapKey: "PolarCap", items: itemsFor(MAP_RESOURCES.PolarCap) }), "resource").rows;
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r.label]));
  assert.equal(byKey["res-glacialice"], "Glacial Ice");
  assert.equal(byKey["res-salvagedplastic"], "Salvaged Plastic");
  assert.ok(byKey["res-irradiatedparts"], "Irradiated Parts has a row");
  assert.ok(!("res-titanium" in byKey) && !("res-stravidium" in byKey), "and nothing the map lacks");
  assert.equal(byKey["res-jasmium"], "Jasmium Crystal", "#93: the live Polar Sink server has Jasmium nodes");
  for (const slug of ["glacialice", "salvagedplastic", "irradiatedparts"]) assert.ok(MAP_RESOURCES.PolarCap.includes(slug), slug);
});

test("legend (83): nodes the Console files as ore on the Polar Sink have rows of their own", () => {
  for (const [subtype, key, label] of [["GlacialIce", "res-glacialice", "Glacial Ice"], ["SalvagedPlastic", "res-salvagedplastic", "Salvaged Plastic"], ["SalvagedPlasticWreckage", "res-salvagedplastic", "Salvaged Plastic"], ["IrradiatedParts", "res-irradiatedparts", RESOURCE_INFO.irradiatedparts.name]]) {
    const item = ore(subtype);
    assert.equal(item.kk, key, subtype);
    assert.equal(item.kindLabel, label, subtype);
    assert.equal(item.title, label, `${subtype}: the marker says the same name`);
  }
  // the same things filed as scrap (as the feed does) land on the same rows
  assert.equal(classifyStatic({ id: "x", type: "scrap", subtype: "SalvagedPlastic", x: 0, y: 0 }).kk, "res-salvagedplastic");
  // every ore the page names classifies to itself; a subtype nobody has named gets a row of its own, never a catch-all
  for (const [slug, info] of Object.entries(RESOURCE_INFO)) if (info.ore) assert.equal(staticKind("ore", `${slug}Ore`, "").key, `res-${slug}`, slug);
  assert.equal(oreSlug("MysteryOre"), null);
  assert.deepEqual(staticKind("ore", "MysteryOre", "Mystery Ore"), { key: "res-mysteryore", group: "resource", label: "Mystery Ore" }, "no catch-all: an unnamed type has its own row");
  for (const [sub, key, label] of [["CoreFragment", "res-corefragment", "Core Fragments"], ["PoorIce", "res-poorice", "Poor ice"]]) {
    const it = classifyStatic({ id: "x", type: "ore", subtype: sub, x: 0, y: 0 });
    assert.equal(it.kk, key, sub); assert.equal(it.title, label, `${sub}: the game has no name for it (core fragments: the item "Core Fragments"; poor ice: none, so no invented name)`); assert.ok(Object.hasOwn(PLAIN_KINDS, key), `${key} is plain on purpose`);
  }
  assert.ok(!Object.hasOwn(PLAIN_KINDS, "res-ore-other") && !/Other ore/.test(JSON.stringify(buildTree({ mapKey: "PolarCap" }))), "no row is called Other ore");
  // every kind a Polar Sink ore row can have has a picture or a stated reason it has none
  for (const slug of MAP_RESOURCES.PolarCap) assert.ok(hasIcon(`res-${slug}`) || Object.hasOwn(PLAIN_KINDS, `res-${slug}`), `res-${slug} has a picture or a stated reason`);
});

test("per-map filter (83): the ice is kept on the Polar Sink and dropped from the maps that lack it; the other two stay on their own maps", () => {
  const row = (subtype) => ({ type: "ore", subtype, x: 0, y: 0 });
  assert.equal(nodeVerdict("PolarCap", row("GlacialIce")), "ok");
  assert.equal(nodeVerdict("HaggaBasin", row("GlacialIce")), "kind");
  assert.equal(nodeVerdict("DeepDesert", row("GlacialIce")), "kind");
  assert.equal(nodeVerdict("PolarCap", row("SalvagedPlastic")), "ok");
  assert.equal(nodeVerdict("HaggaBasin", row("SalvagedPlastic")), "kind");
});

// ---- the per-map legend (84): each map lists only what its own data has ------------------------------------------------------------------------
// The kinds the three maps' public data held on 2026-12-13 (every ore, scrap and plant row run through the page's own classifier), and Jasmium on the
// Polar Sink, seen in the live list of its game server on 2026-12-28 (#93; the list there had none before). When a map's data
// gains or loses a resource, change this census AND the map's list in resources.js together: a test that fails on a difference is the point.
const CENSUS = {
  HaggaBasin: ["azurite", "basalt", "bauxite", "brittlebush", "dolomite", "erythrite", "flour", "fuelcell", "jasmium", "magnetite", "primrose", "rhyolite", "saguaro", "scrapmetal"],
  DeepDesert: ["azurite", "basalt", "bauxite", "brittlebush", "dolomite", "erythrite", "flour", "fuelcell", "magnetite", "rhyolite", "saguaro", "scrapmetal", "stravidium", "titanium"],
  PolarCap: ["azurite", "basalt", "brittlebush", "erythrite", "fuelcell", "glacialice", "irradiatedparts", "jasmium", "primrose", "rhyolite", "salvagedplastic", "scrapmetal"]
};

test("legend (84): each map's allowed set is exactly what its data has", () => {
  for (const [map, census] of Object.entries(CENSUS)) assert.deepEqual([...MAP_RESOURCES[map]].sort(), [...census].sort(), map);
  assert.deepEqual(Object.keys(MAP_RESOURCES).sort(), Object.keys(CENSUS).sort(), "every served map has a set");
});

test("legend (84): Primrose is never on the Deep Desert, in its legend or its data", () => {
  assert.ok(!MAP_RESOURCES.DeepDesert.includes("primrose"));
  const rows = group(buildTree({ mapKey: "DeepDesert", items: itemsFor(MAP_RESOURCES.DeepDesert) }), "resource").rows.map((r) => r.key);
  assert.ok(!rows.includes("res-primrose"), "no Primrose row");
  assert.equal(nodeVerdict("DeepDesert", { type: "flora", subtype: "PrimroseField", x: 0, y: 0 }), "kind", "a primrose node on the Deep Desert is dropped (and counted)");
  assert.equal(nodeVerdict("HaggaBasin", { type: "flora", subtype: "PrimroseField", x: 0, y: 0 }), "ok");
});

test("legend (84): a map's legend lists what its data has: no data, no resource rows; with the census data, exactly its set", () => {
  for (const key of Object.keys(CENSUS)) {
    assert.equal(group(buildTree({ mapKey: key }), "resource"), undefined, `${key}: no hand-kept rows without data`);
    const tree = buildTree({ mapKey: key, items: itemsFor(CENSUS[key]) });
    const allowed = new Set(CENSUS[key].map((s) => `res-${s}`));
    const resource = group(tree, "resource");
    assert.deepEqual(resource.rows.map((r) => r.key).sort(), [...allowed].sort(), `${key}: the Resources rows are what its data has`);
    for (const r of resource.rows) assert.ok(allowed.has(r.key), `${key} lists ${r.key} outside its set`);
    // with items: a node of a kind the map lacks (a stray) adds a row only if the data really carries it, so the server's per-map filter is what keeps it out
    const spice = group(tree, "spice");
    if (MAP_HAS_SPICE[key]) assert.ok(spice, `${key} lists Spice`); else assert.equal(spice, undefined, `${key} has no Spice group`);
    // no group that is not the page's own
    for (const g of tree.groups) assert.ok(["poi", "spice", "resource", "objective", "intel", "enemy", "rep", "trainer", "trade", "hazard", "other"].includes(g.key), g.key);
  }
});

test("names: a leading XX_ placeholder prefix is never shown (as in the game), and scrap electronics are filed under Salvaged Metal", async () => {
  const { cleanMarkerName, classifyStatic } = await import("../src/map/web/js/names.js");
  assert.equal(cleanMarkerName("XX_Copper Ore"), "Copper Ore");
  assert.equal(cleanMarkerName("XX_Salvaged Mechanisms"), "Salvaged Mechanisms");
  assert.equal(cleanMarkerName("Copper Ore"), "Copper Ore");
  assert.equal(cleanMarkerName("Has XX_ inside"), "Has XX_ inside", "only a leading prefix");
  assert.equal(cleanMarkerName(undefined), undefined);
  const poi = classifyStatic({ id: "p1", type: "poi", subtype: "Cave", name: "XX_Hidden Cave", x: 0, y: 0 });
  assert.ok(!/XX_/.test(poi.name) && !/XX_/.test(poi.title) && !/XX_/.test(poi.hay), "no XX_ in the name, the title or the search text");
  const wreck = classifyStatic({ id: "s1", type: "scrap", subtype: "ScrapElectronicsWreckage", name: "XX_Salvaged Mechanisms", x: 0, y: 0 });
  assert.equal(wreck.title, "Salvaged Metal"); assert.equal(wreck.kk, "res-scrapmetal");
});
